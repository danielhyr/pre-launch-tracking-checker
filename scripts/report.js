// Writes report.json, report.html and tickets.md.
const fs = require('fs');
const path = require('path');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const GROUPS = [
  ['fail', 'Fix before launch'],
  ['untested', 'Could not be tested'],
  ['confirm', 'A person needs to confirm'],
  ['pass', 'Passed'],
];

// Code problems become engineering tickets. Plan problems go back to the marketer.
const PLAN = new Set(['goal', 'test-size', 'stop-rule', 'compliance', 'ad-link-tags']);

function summary({ verdict, findings }) {
  const n = (l) => findings.filter((f) => f.level === l).length;
  if (verdict === 'GO') return n('confirm') ? `Nothing blocks launch. ${n('confirm')} to confirm first.` : 'Nothing blocks launch.';
  if (verdict === 'NO-GO') return `${n('fail')} to fix before launch.`;
  return 'Part of the check did not run, so there is no answer yet.';
}

function tickets(brief, result) {
  const bugs = result.findings.filter((f) => f.level === 'fail' && !PLAN.has(f.id));
  if (!bugs.length) return '# Engineering tickets\n\nNone.\n';
  return '# Engineering tickets\n\n' + bugs.map((f) => `## ${f.title}

**Where:** ${brief.ad_url}
**Expected:** ${f.expected}
**Found:** ${f.found}
**Suggested fix:** ${f.fix}

**To reproduce:** open the link in a clean browser profile, ${f.id === 'tracking-after-reject' ? 'reject cookies' : 'accept cookies'}, and complete signup with the network panel open.
**Done when:** the checker passes \`${f.id}\`.
`).join('\n');
}

function html(brief, result, runs, outDir) {
  // Screenshots are embedded so the report can be sent as one file.
  const embed = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(outDir, f)).toString('base64');
  const finding = (f) => (f.level === 'pass' ? `<li>${esc(f.title)}</li>` : `<article><h3>${esc(f.title)}</h3><dl>
<dt>Expected</dt><dd>${esc(f.expected)}</dd><dt>Found</dt><dd>${esc(f.found)}</dd><dt>Next step</dt><dd>${esc(f.fix)}</dd></dl></article>`);
  const groups = GROUPS.map(([level, title]) => {
    const items = result.findings.filter((f) => f.level === level);
    if (!items.length) return '';
    const inner = items.map(finding).join('');
    return `<section class="${level}"><h2>${title}</h2>${level === 'pass' ? `<ul>${inner}</ul>` : inner}</section>`;
  }).join('');
  const phases = { before_choice: 'Before choice', after_choice: 'After choice', signup: 'Signup' };
  const evidence = runs.map((r) => `<h3>Visitor who chose ${esc(r.choice)}</h3>
<div class="shots">${Object.entries(r.screenshots).map(([n, f]) => `<figure><img src="${embed(f)}" alt="${esc(r.choice)} visit, ${esc(n)}"><figcaption>${esc(n.replace('-', ' '))}</figcaption></figure>`).join('')}</div>
${r.events.length ? `<div class="scroll"><table><tr><th>Time</th><th>When</th><th>Tracker</th><th>Event</th><th>Account</th><th>Event ID</th></tr>${r.events.map((e) => `<tr><td>${(e.ms / 1000).toFixed(1)}s</td><td>${phases[e.phase]}</td><td>${esc(e.tracker)}</td><td>${esc(e.event)}</td><td>${esc(e.account)}</td><td>${esc(e.eventId)}</td></tr>`).join('')}</table></div>` : '<p>No tracking events.</p>'}`).join('');
  return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Pre-launch tracking check: ${esc(brief.name)}</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;max-width:860px;margin:0 auto;padding:32px 20px;color:#1b1f24;background:#fff}
h1{font-size:22px;margin:0}h2{font-size:18px;margin:36px 0 8px}h3{font-size:16px;margin:0 0 6px}
.meta{color:#59636e;margin:4px 0 24px}.verdict{font-size:44px;font-weight:700;line-height:1.1;margin:0}
.NO-GO{color:#b42318}.GO{color:#18794e}.NOT{color:#8a5a00}
article{border-top:1px solid #d8dee4;padding:14px 0}dl{display:grid;grid-template-columns:90px 1fr;gap:2px 12px;margin:0}dt{color:#59636e}dd{margin:0;overflow-wrap:anywhere}
.shots{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:8px 0 16px}figure{margin:0}img{width:100%;border:1px solid #d8dee4}figcaption{color:#59636e;font-size:14px}
.scroll{overflow-x:auto;margin-bottom:28px}table{border-collapse:collapse;width:100%;font-size:14px}td,th{text-align:left;padding:5px 10px 5px 0;border-bottom:1px solid #d8dee4}
</style>
<h1>${esc(brief.name)}</h1><p class="meta">${esc([brief.channel, brief.country, brief.budget && `${brief.budget.amount} ${brief.budget.currency || ''}`].filter(Boolean).join(' · '))}</p>
<p class="verdict ${result.verdict.split(' ')[0]}">${result.verdict}</p><p>${esc(summary(result))} A person makes the final call.</p>
${groups}<h2>Not covered by this check</h2><ul>${result.limits.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
<h2>Evidence</h2>${evidence}</html>`;
}

function write(outDir, brief, result, runs) {
  const slim = runs.map((r) => ({ ...r, landingText: undefined }));
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ brief: brief.name, checked_at: new Date().toISOString(), summary: summary(result), ...result, runs: slim }, null, 2));
  fs.writeFileSync(path.join(outDir, 'report.html'), html(brief, result, runs, outDir));
  fs.writeFileSync(path.join(outDir, 'tickets.md'), tickets(brief, result));
}

module.exports = { write, summary };
