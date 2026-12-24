const { describe, test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { run } = require('../scripts/check');
const { planRules } = require('../scripts/rules');
const { buildTrackers, parseRequest } = require('../scripts/trackers');
const { start, BUGS } = require('../demo/site');

const clean = JSON.parse(fs.readFileSync(path.join(__dirname, '../examples/clean.json'), 'utf8'));
let site;
before(async () => { site = await start(); });
after(() => site.server.close());

const check = (bugs, change = {}) => {
  const brief = { ...structuredClone(clean), ...change };
  brief.ad_url = clean.ad_url.replace('4321', site.port).replace('/clean/', `/${bugs}/`);
  return run(brief, fs.mkdtempSync(path.join(os.tmpdir(), 'launch-')));
};
const failed = (r) => r.findings.filter((f) => f.level === 'fail').map((f) => f.id).sort();

// Every visit has its own browser, so four can run at once.
describe('tracking checker', { concurrency: 4 }, () => {
test('clean page is GO, with no false alarms', async () => {
  const r = await check('clean');
  assert.deepEqual(failed(r), []);
  assert.equal(r.verdict, 'GO');
  // The page fires tracking on the press itself, which must count as after the choice.
  assert.ok(r.runs[0].events.some((e) => e.event === 'PageView' && e.phase === 'after_choice'));
});

// Each planted bug must raise exactly these findings and nothing else.
const KEY = {
  double_signup: ['event-social-SignUp'],
  early_tracking: ['tracking-before-consent'],
  reject_ignored: ['tracking-after-reject'],
  tags_lost: ['event-social-SignUp-data', 'tags-lost'],
  renamed_event: ['event-analytics-SignUp', 'event-reddit_demo-SignUp', 'event-social-SignUp'],
  pixel_missing: ['event-reddit_demo-SignUp'],
  no_event_id: ['event-social-SignUp-dedupe'],
  no_risk_text: ['required-text'],
};
test('answer key covers every planted bug', () => assert.deepEqual(Object.keys(KEY).sort(), Object.keys(BUGS).sort()));
for (const [bug, expected] of Object.entries(KEY)) {
  test(`catches ${bug} and nothing else`, async () => {
    const r = await check(bug);
    assert.deepEqual(failed(r), expected);
    assert.equal(r.verdict, 'NO-GO');
  });
}

test('a wrong selector is NOT TESTED, never GO', async () => {
  const r = await check('clean', { consent: { accept: '#nope', reject: '#reject' } });
  assert.equal(r.verdict, 'NOT TESTED');
});

test('no permission to sign up is NOT TESTED', async () => {
  const r = await check('clean', { signup: { ...clean.signup, allowed_hosts: [] } });
  assert.equal(r.verdict, 'NOT TESTED');
});

test('never fills in a form on a host the brief does not name', async () => {
  const r = await check('clean', { signup: { ...clean.signup, allowed_hosts: ['staging.example.com'] } });
  assert.equal(r.verdict, 'NOT TESTED');
  assert.ok(r.runs.every((x) => !x.signupDone && !x.events.some((e) => e.phase === 'signup')));
});

test('stops when signup moves to a host the brief does not name', async () => {
  const banner = '<button id="accept">Yes</button><button id="reject">No</button>';
  let submitted = false;
  const server = http.createServer((req, res) => {
    submitted ||= req.url.startsWith('/submitted');
    res.setHeader('content-type', 'text/html');
    res.end(req.url.startsWith('/join')
      ? '<form action="/submitted"><input id="email" name="email"><button>Go</button></form>'
      : `${banner}<a id="next" href="http://127.0.0.1:${server.address().port}/join">Join</a>`);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const brief = { ...structuredClone(clean), ad_url: `http://localhost:${server.address().port}/` };
  brief.signup.steps = [{ click: '#next' }, { wait_for: '#email' }, { fill: '#email', value: 'a@example.com' }, { click: 'form button' }];
  const r = await run(brief, fs.mkdtempSync(path.join(os.tmpdir(), 'launch-')));
  server.close();
  assert.equal(r.verdict, 'NOT TESTED');
  assert.match(r.runs[0].errors[0], /127\.0\.0\.1 is not in signup\.allowed_hosts/);
  assert.equal(submitted, false);
});

test('plan rules', () => {
  const ids = (b) => planRules({ ...clean, ...b }).filter((f) => f.level === 'fail').map((f) => f.id);
  assert.deepEqual(ids({}), []);
  assert.deepEqual(ids({ budget: { amount: 3000 } }), ['test-size']);
  assert.deepEqual(ids({ goal: { ...clean.goal, event: 'signup', is_business_outcome: false } }), ['goal']);
  assert.deepEqual(ids({ stop_rule: {} }), ['stop-rule']);
  assert.deepEqual(ids({ stop_rule: { stop_above_cost: 100, scale_below_cost: 200, decide_on: '2027-02-15' } }), ['stop-rule']);
});

test('reads the built-in ad pixel formats', () => {
  const t = buildTrackers();
  const one = (u, b) => parseRequest(t, u, b).map((e) => [e.tracker, e.event, e.account, e.eventId, e.consentDenied]);
  assert.deepEqual(one('https://www.facebook.com/tr/?id=1&ev=Lead&eid=x'), [['meta', 'Lead', '1', 'x', false]]);
  assert.deepEqual(one('https://region1.google-analytics.com/g/collect?tid=G-1&gcs=G100', 'en=page_view\r\nen=sign_up'), [['ga4', 'page_view', 'G-1', '', true], ['ga4', 'sign_up', 'G-1', '', true]]);
  assert.deepEqual(one('https://www.googleadservices.com/pagead/conversion/99/?label=abc'), [['google_ads', 'abc', '99', '', false]]);
  assert.deepEqual(one('https://analytics.tiktok.com/api/v2/pixel', '{"event":"CompleteRegistration","event_id":"e","context":{"pixel":{"code":"C"}}}'), [['tiktok', 'CompleteRegistration', 'C', 'e', false]]);
  assert.deepEqual(one('https://alb.reddit.com/rp.gif?event=SignUp&id=t2_1'), [['reddit', 'SignUp', 't2_1', '', false]]);
  assert.deepEqual(one('https://www.facebook.com/somepage'), []);
});
});
