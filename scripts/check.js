#!/usr/bin/env node
// Usage: node scripts/check.js brief.json [output-folder]
// Exit codes: 0 GO, 1 NO-GO, 2 not tested or bad input.
const fs = require('fs');
const path = require('path');
const { visit } = require('./browse');
const { judge } = require('./rules');
const { write, summary } = require('./report');

function validate(brief) {
  const missing = [];
  if (!brief.name) missing.push('name');
  if (!/^https?:\/\//.test(brief.ad_url || '')) missing.push('ad_url');
  if (!brief.country) missing.push('country');
  if (!brief.consent?.accept || !brief.consent?.reject) missing.push('consent.accept and consent.reject');
  if (brief.signup?.allowed_hosts?.length && (!brief.signup.steps?.length || !brief.signup.success)) missing.push('signup.steps and signup.success');
  if (brief.signup?.allowed_hosts?.length && !brief.expected_events?.length) missing.push('expected_events');
  if (missing.length) throw new Error('The brief is missing: ' + missing.join(', '));
}

async function run(brief, outDir) {
  validate(brief);
  const { chromium } = require('playwright');
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  try {
    const runs = [await visit(browser, brief, 'accept', outDir), await visit(browser, brief, 'reject', outDir)];
    const result = judge(brief, runs);
    write(outDir, brief, result, runs);
    return { ...result, runs };
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  (async () => {
    const [briefPath, out] = process.argv.slice(2);
    if (!briefPath) throw new Error('Usage: node scripts/check.js brief.json [output-folder]');
    const outDir = path.resolve(out || 'launch-check-report');
    const result = await run(JSON.parse(fs.readFileSync(briefPath, 'utf8')), outDir);
    console.log(`${result.verdict}: ${summary(result)}`);
    for (const f of result.findings) console.log(`  [${f.level}] ${f.title}${f.found && f.level !== 'pass' ? ' | ' + f.found : ''}`);
    console.log(`Report: ${path.join(outDir, 'report.html')}`);
    process.exitCode = { GO: 0, 'NO-GO': 1 }[result.verdict] ?? 2;
  })().catch((e) => { console.error('Could not run: ' + e.message); process.exitCode = 2; });
}

module.exports = { run };
