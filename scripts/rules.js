// Every rule returns findings: { id, level, title, expected, found, fix }.
// level: "fail" blocks launch, "confirm" needs a person, "pass" is fine, "untested" could not be checked.

// EU and EEA countries plus the UK, where this tool expects opt-in consent for ad tracking.
const OPT_IN = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB'.split(' '));

const needsOptIn = (brief) => (brief.consent?.rule ? brief.consent.rule === 'opt_in' : OPT_IN.has((brief.country || '').toUpperCase()));
const describe = (e) => `${e.tracker} "${e.event}" at ${(e.ms / 1000).toFixed(1)}s`;
const listEvents = (events) => [...new Set(events.map(describe))].join(', ');

function consentRules(brief, runs) {
  const out = [];
  const optIn = needsOptIn(brief);
  const add = (id, bad, ok, title, expected, fix) => {
    const real = bad.filter((e) => !e.consentDenied);
    const pings = bad.filter((e) => e.consentDenied);
    if (real.length) out.push({ id, level: 'fail', title, expected, found: listEvents(real), fix });
    else if (pings.length) out.push({ id, level: 'confirm', title: 'Google sent cookieless consent pings', expected: 'Compliance is comfortable with Consent Mode pings.', found: listEvents(pings), fix: 'Ask compliance to confirm this setup.' });
    else out.push({ id, level: 'pass', title: ok });
  };
  const early = runs.flatMap((r) => r.events.filter((e) => e.phase === 'before_choice'));
  if (optIn) {
    add('tracking-before-consent', early, 'No tracking before the visitor chose', 'Tracking starts before the visitor chooses',
      'No ad or analytics events until the visitor accepts.', 'Load these tags only after consent is granted.');
  } else {
    out.push({ id: 'tracking-before-consent', level: 'confirm', title: 'Consent rule for this country is not built in', expected: `Compliance confirms the rule for ${brief.country || 'this country'}.`, found: early.length ? 'Before a choice: ' + listEvents(early) : 'No tracking before a choice.', fix: 'Set consent.rule to "opt_in" or "opt_out" once confirmed.' });
  }
  const rejected = runs.find((r) => r.choice === 'reject');
  add('tracking-after-reject', rejected.events.filter((e) => e.phase !== 'before_choice'), 'Tracking stayed off after Reject',
    'Tracking continues after the visitor rejects', 'No ad or analytics events after Reject, including at signup.', 'Check the stored consent choice before every tracking call, including on the signup step.');
  const hosts = [...new Set(runs.flatMap((r) => r.otherHosts))];
  if (hosts.length) out.push({ id: 'unknown-hosts', level: 'confirm', title: 'Other outside services load before the visitor chooses', expected: 'Each one is essential, or waits for consent.', found: hosts.join(', '), fix: 'Have the site owner say what each one is for.' });
  return out;
}

function linkRules(brief, run) {
  const sent = new URL(brief.ad_url).searchParams;
  const landed = new URL(run.landingUrl).searchParams;
  const names = [...new Set([...(brief.required_params || ['utm_source', 'utm_medium', 'utm_campaign'])])];
  const absent = names.filter((n) => !sent.get(n));
  const lost = names.filter((n) => sent.get(n) && landed.get(n) !== sent.get(n));
  const out = [];
  if (absent.length) out.push({ id: 'ad-link-tags', level: 'fail', title: 'The ad link is missing campaign tags', expected: names.join(', '), found: 'Missing: ' + absent.join(', '), fix: 'Add the missing tags to the ad link.' });
  if (lost.length) out.push({ id: 'tags-lost', level: 'fail', title: 'Campaign tags are lost on the way to the page', expected: lost.map((n) => `${n}=${sent.get(n)}`).join(', '), found: `Landed on ${run.landingUrl}`, fix: 'Pass the query string through every redirect.' });
  if (!absent.length && !lost.length) out.push({ id: 'tags-lost', level: 'pass', title: 'Campaign tags reached the landing page' });
  return out;
}

function eventRules(brief, run) {
  const out = [];
  if (!run.signupDone) {
    return [{ id: 'signup-events', level: 'untested', title: 'Signup tracking was not tested', expected: 'A completed test signup.', found: 'signup.allowed_hosts is empty in the brief.', fix: 'Get permission for a test signup, ideally on staging.' }];
  }
  for (const want of brief.expected_events || []) {
    const label = `${want.tracker} "${want.event}"`;
    const mine = run.events.filter((e) => e.tracker === want.tracker && !e.consentDenied);
    const hits = mine.filter((e) => e.event === want.event);
    // Two accounts can each receive the event once. That is not a duplicate.
    const repeats = Object.values(Object.groupBy(hits, (e) => e.account)).filter((g) => g.length > 1);
    const id = `event-${want.tracker}-${want.event}`;
    if (!hits.length) {
      const atSignup = mine.filter((e) => e.phase === 'signup');
      out.push({ id, level: 'fail', title: `${label} never fired`, expected: `${label} once per signup.`, found: atSignup.length ? `At signup, ${want.tracker} sent: ${[...new Set(atSignup.map((e) => `"${e.event}"`))].join(', ')}` : `${want.tracker} sent nothing at signup.`, fix: atSignup.length ? 'Check for a renamed or misspelled event.' : 'Check that the tag is installed on the signup step.' });
      continue;
    }
    if (repeats.length) {
      const most = Math.max(...repeats.map((g) => g.length));
      out.push({ id, level: 'fail', title: `${label} fired ${most} times for one signup`, expected: 'Exactly once per signup.', found: repeats.flat().map((e) => describe(e) + (e.account ? ` (account ${e.account})` : '')).join(', '), fix: 'Fire it from one place only, such as the confirmed signup response.' });
    } else out.push({ id, level: 'pass', title: `${label} fired once` });
    if (want.needs_event_id && hits.some((e) => !e.eventId)) {
      out.push({ id: id + '-dedupe', level: 'fail', title: `${label} has no event ID`, expected: 'An event ID that matches the server-side copy.', found: 'No ID in the browser event.', fix: 'Send the same event ID from the browser and the server so the platform can match them.' });
    }
    const missing = (want.must_include || []).filter((v) => !hits.some((e) => e.payload.includes(v)));
    if (missing.length) out.push({ id: id + '-data', level: 'fail', title: `${label} is missing data`, expected: missing.join(', '), found: 'Not in the event that was sent.', fix: 'Store the campaign value on landing and attach it to this event.' });
  }
  return out;
}

function pageRules(brief, run) {
  const flat = (s) => s.replace(/\s+/g, ' ').toLowerCase();
  return (brief.required_text || []).map((t) => (flat(run.landingText).includes(flat(t))
    ? { id: 'required-text', level: 'pass', title: 'Required wording is on the page' }
    : { id: 'required-text', level: 'fail', title: 'Required wording is missing from the page', expected: t, found: 'Not found in the visible text.', fix: 'Add the approved wording before launch.' }));
}

function planRules(brief) {
  const out = [];
  const { goal = {}, budget = {}, stop_rule: stop = {} } = brief;
  if (!goal.event) out.push({ id: 'goal', level: 'fail', title: 'No success metric is set', expected: 'One event that decides the test.', found: 'goal.event is empty.', fix: 'Pick the business outcome, such as a funded account.' });
  else if (goal.is_business_outcome !== true) out.push({ id: 'goal', level: 'fail', title: `"${goal.event}" is an early step, not the outcome`, expected: 'A goal such as a funded account.', found: `The plan judges the test on ${goal.event}.`, fix: 'Judge the test on the outcome, and keep this as an early signal.' });
  else out.push({ id: 'goal', level: 'pass', title: `The test is judged on "${goal.event}"` });

  if (!(budget.amount > 0) || !(goal.expected_cost > 0)) {
    out.push({ id: 'test-size', level: 'fail', title: 'Test size cannot be worked out', expected: 'A budget and an expected cost per result.', found: 'One or both are missing.', fix: 'Add budget.amount and goal.expected_cost.' });
  } else {
    const n = Math.floor(budget.amount / goal.expected_cost);
    const min = goal.minimum_results || 50;
    const margin = n ? Math.round(196 / Math.sqrt(n)) : null;
    const found = `About ${n} results${n ? `, so the true rate could be roughly ${margin}% higher or lower` : ''}.`;
    out.push(n < min
      ? { id: 'test-size', level: 'fail', title: 'The budget is too small to learn from', expected: `At least ${min} results.`, found, fix: `Raise the budget to about ${(min * goal.expected_cost).toLocaleString('en-US')} ${budget.currency || ''}`.trim() + ', or agree on a lower minimum.' }
      : { id: 'test-size', level: 'pass', title: `The budget should buy about ${n} results (minimum ${min})` });
  }

  const gaps = ['stop_above_cost', 'scale_below_cost', 'decide_on'].filter((k) => !stop[k]);
  if (gaps.length) out.push({ id: 'stop-rule', level: 'fail', title: 'The stop rule is incomplete', expected: 'A cost that stops it, a cost that scales it, and a decision date.', found: 'Missing: ' + gaps.join(', '), fix: 'Agree on these before spending.' });
  else if (stop.scale_below_cost > stop.stop_above_cost) out.push({ id: 'stop-rule', level: 'fail', title: 'The stop and scale costs overlap', expected: 'The scale cost is below the stop cost.', found: `Scale below ${stop.scale_below_cost}, stop above ${stop.stop_above_cost}.`, fix: 'Swap or correct the two numbers.' });
  else out.push({ id: 'stop-rule', level: 'pass', title: `Stop above ${stop.stop_above_cost}, scale below ${stop.scale_below_cost}, decide on ${stop.decide_on}` });

  if (!brief.compliance_signoff) out.push({ id: 'compliance', level: 'confirm', title: 'No compliance sign-off is recorded', expected: 'A name and date.', found: 'compliance_signoff is empty.', fix: 'Get sign-off for this ad, page and country.' });
  return out;
}

function limits(brief) {
  const out = [
    'Server-side events, such as Meta Conversions API calls, are invisible to a browser. Check those in the ad platform.',
    'Mobile app installs and app events are not covered.',
  ];
  if (brief.goal?.event && !(brief.expected_events || []).some((e) => e.event === brief.goal.event)) out.push(`"${brief.goal.event}" happens after signup, so this run did not see it fire.`);
  if (brief.channel_type === 'ai_assistant') out.push('Only tagged clicks from an AI assistant can be counted. Someone who reads an answer and visits later will look like direct or organic traffic.');
  return out;
}

function judge(brief, runs) {
  const broken = runs.filter((r) => r.errors.length);
  const plan = planRules(brief);
  let findings;
  if (broken.length) {
    findings = broken.map((r) => ({ id: `run-${r.choice}`, level: 'untested', title: `The ${r.choice} visit did not finish`, expected: 'Landing, consent choice and signup all complete.', found: r.errors.join('; '), fix: 'Check the selectors in the brief against the page.' })).concat(plan);
  } else {
    const accepted = runs.find((r) => r.choice === 'accept');
    findings = [...linkRules(brief, accepted), ...consentRules(brief, runs), ...eventRules(brief, accepted), ...pageRules(brief, accepted), ...plan];
  }
  const has = (l) => findings.some((f) => f.level === l);
  const verdict = has('fail') ? 'NO-GO' : has('untested') ? 'NOT TESTED' : 'GO';
  return { verdict, findings, limits: limits(brief) };
}

module.exports = { judge, planRules };
