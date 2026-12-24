// Clicks through the ad link in a real browser and records every tracking event.
const path = require('path');
const { buildTrackers, parseRequest } = require('./trackers');

const QUIET_MS = 1500;

const siteOf = (u) => new URL(u).hostname.split('.').slice(-2).join('.');

async function doStep(page, step, unique) {
  const value = String(step.value ?? '').replaceAll('{{unique}}', unique);
  const opt = { timeout: 8000 };
  if (step.fill) return page.fill(step.fill, value, opt);
  if (step.click) return page.click(step.click, opt);
  if (step.check) return page.check(step.check, opt);
  if (step.select) return page.selectOption(step.select, value, opt);
  if (step.wait_for) return page.waitForSelector(step.wait_for, opt);
  throw new Error('Unknown signup step: ' + JSON.stringify(step));
}

// Waits until no request has started for QUIET_MS, up to 10 seconds.
async function settle(page, log) {
  const end = Date.now() + 10000;
  await page.waitForTimeout(QUIET_MS);
  while (Date.now() < end && Date.now() - log.lastRequestAt < QUIET_MS) await page.waitForTimeout(200);
}

// choice is "accept" or "reject". Every run gets a clean profile with no cookies.
async function visit(browser, brief, choice, outDir) {
  const trackers = buildTrackers(brief.custom_trackers);
  const context = await browser.newContext({ locale: brief.locale || 'en-US', viewport: { width: 1100, height: 800 } });
  const page = await context.newPage();
  const log = { choice, events: [], otherHosts: [], screenshots: {}, errors: [], lastRequestAt: Date.now(), startedAt: Date.now() };
  let choiceAt = null;
  let signupAt = null;
  let armed = false;

  // The moment of the consent click is taken inside the page. A request can only be
  // seen here after it was sent, so anything the click caused is never logged as earlier.
  await context.exposeBinding('__launchCheckPress', (_s, at) => { if (armed && choiceAt === null) choiceAt = at; });
  await context.addInitScript(() => {
    window.addEventListener('pointerdown', () => window.__launchCheckPress(Date.now()), true);
  });

  context.on('request', (req) => {
    const at = Date.now();
    log.lastRequestAt = at;
    const url = req.url();
    const found = parseRequest(trackers, url, req.postData());
    found.forEach((e) => log.events.push({ ...e, at }));
    if (!found.length && /^https?:/.test(url) && siteOf(url) !== siteOf(brief.ad_url)) {
      log.otherHosts.push({ host: new URL(url).hostname, at });
    }
  });

  // Tracking calls are answered here and never leave the machine, so test
  // conversions don't end up in the real ad accounts.
  await context.route((u) => trackers.some((t) => t.match(u.href)), (r) => r.fulfill({ status: 204, body: '' }));

  const shot = async (name) => {
    const file = `${choice}-${name}.png`;
    await page.screenshot({ path: path.join(outDir, file) });
    log.screenshots[name] = file;
  };

  try {
    await page.goto(brief.ad_url, { waitUntil: 'load', timeout: 30000 });
    await settle(page, log);
    log.landingUrl = page.url();
    log.landingText = await page.evaluate(() => document.body.innerText);
    await shot('landing');

    armed = true;
    await page.click(brief.consent[choice], { timeout: 8000 });
    choiceAt ??= Date.now();
    await settle(page, log);
    await shot('after-choice');

    if (brief.signup?.allowed_hosts?.length) {
      const unique = `${Date.now()}${choice[0]}`;
      signupAt = Date.now();
      for (const step of brief.signup.steps) {
        // Checked before every step, because signup can move to another host partway through.
        const host = new URL(page.url()).hostname;
        if (!brief.signup.allowed_hosts.includes(host)) throw new Error(`Signup stopped: ${host} is not in signup.allowed_hosts`);
        await doStep(page, step, unique);
      }
      await page.waitForSelector(brief.signup.success, { timeout: 15000 });
      await settle(page, log);
      await shot('after-signup');
      log.signupDone = true;
    }
  } catch (err) {
    log.errors.push(err.message.split('\n')[0]);
    await shot('error').catch(() => {});
  }

  const phase = (at) => (choiceAt === null || at < choiceAt ? 'before_choice' : signupAt && at >= signupAt ? 'signup' : 'after_choice');
  log.events.forEach((e) => { e.phase = phase(e.at); e.ms = e.at - log.startedAt; delete e.at; });
  log.otherHosts = [...new Set(log.otherHosts.filter((h) => phase(h.at) === 'before_choice').map((h) => h.host))];
  delete log.lastRequestAt;
  await context.close();
  return log;
}

module.exports = { visit };
