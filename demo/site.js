#!/usr/bin/env node
// A made-up crypto exchange signup page with bugs that can be switched on by URL.
// /clean/go works properly. /double_signup+tags_lost/go turns on two bugs.
// Its "trackers" are local addresses, so opening it by hand sends nothing to any ad platform.
const http = require('http');

const BUGS = {
  double_signup: 'Signup event fires on submit and again on the welcome screen',
  early_tracking: 'Tracking starts before the visitor answers the cookie banner',
  reject_ignored: 'Tracking still fires at signup after Reject',
  tags_lost: 'The redirect drops the campaign tags',
  renamed_event: 'The signup event was renamed in a release',
  pixel_missing: 'The Reddit tag is not on the signup step',
  no_event_id: 'The signup event has no ID to match the server copy',
  no_risk_text: 'The risk warning is missing',
};

function page(bugs) {
  const on = (b) => bugs.includes(b);
  return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Northcoin (demo)</title>
<style>body{font:17px/1.5 system-ui,sans-serif;margin:0;color:#14213d;background:#f7f8fa}main{max-width:440px;margin:0 auto;padding:56px 20px 200px}
h1{font-size:34px;line-height:1.15;margin:0 0 12px}label{display:block;margin:14px 0 4px}input{font:inherit;width:100%;box-sizing:border-box;padding:10px;border:1px solid #9aa5b1;border-radius:6px;background:#fff}
button{font:inherit;font-weight:600;padding:10px 18px;border-radius:6px;border:1px solid #14213d;background:#14213d;color:#fff;cursor:pointer}form button{margin-top:18px;width:100%}
.risk{font-size:15px;margin-top:24px}.demo{background:#ffe8a3;text-align:center;padding:6px;font-size:14px}#banner{position:fixed;inset:auto 0 0;background:#fff;border-top:1px solid #9aa5b1;padding:18px 20px;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap}
#reject{background:#fff;color:#14213d}[hidden]{display:none!important}</style>
<div class="demo">Demo site. Northcoin is not a real company.</div>
<main><div id="join"><h1>Buy your first Bitcoin in minutes</h1><p>Open an account with your email.</p>
<form id="signup"><label for="email">Email</label><input id="email" type="email" required><label for="password">Password</label><input id="password" type="password" required><button>Create account</button></form>
${on('no_risk_text') ? '' : '<p class="risk">Crypto is high risk. You could lose all the money you invest.</p>'}</div>
<div id="welcome" hidden><h1>Account created</h1><p>Add funds to start trading.</p></div></main>
<div id="banner"><span>We use cookies to measure our ads.</span><button id="accept">Accept</button><button id="reject">Reject</button></div>
<script>
let consent = null;
const campaign = new URLSearchParams(location.search).get('utm_campaign') || '';
const send = (tracker, account, event, extra) => navigator.sendBeacon('/px/' + tracker + '?' + new URLSearchParams({ account, event, ...extra }));
const all = (event, extra = {}) => { send('social', 'A1', event, extra); send('analytics', 'G1', event, extra); };
const $ = (id) => document.getElementById(id);
${on('early_tracking') ? "all('PageView');" : ''}
// Fires in the same instant as the click. A good checker must not call this "before consent".
$('accept').addEventListener('pointerdown', () => { consent = true; ${on('early_tracking') ? '' : "all('PageView');"} send('reddit', 'R1', 'PageVisit'); });
$('accept').addEventListener('click', () => { $('banner').hidden = true; });
$('reject').addEventListener('click', () => { consent = false; $('banner').hidden = true; });
$('signup').addEventListener('submit', (e) => {
  e.preventDefault();
  if (consent ${on('reject_ignored') ? '!== null' : '=== true'}) {
    const extra = { campaign, ${on('no_event_id') ? '' : 'event_id: crypto.randomUUID()'} };
    const name = '${on('renamed_event') ? 'registration_done' : 'SignUp'}';
    all(name, extra);
    // A second, agency-owned account gets its own copy. That is normal, not a duplicate.
    send('social', 'A2', name, extra);
    ${on('pixel_missing') ? '' : "send('reddit', 'R1', name, extra);"}
    ${on('double_signup') ? "setTimeout(() => send('social', 'A1', name, extra), 600);" : ''}
  }
  $('join').hidden = true; $('welcome').hidden = false;
});
</script></html>`;
}

function start(port = 0) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/px/')) return res.writeHead(204).end();
    const m = url.pathname.match(/^\/([a-z_+]+)\/(go|join)$/);
    const bugs = m ? m[1].split('+').filter((b) => b !== 'clean') : [];
    if (!m || bugs.some((b) => !BUGS[b])) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('Try /clean/go or combine bugs with +:\n' + Object.entries(BUGS).map(([k, v]) => `${k}: ${v}`).join('\n'));
    }
    if (m[2] === 'go') return res.writeHead(302, { location: `/${m[1]}/join${bugs.includes('tags_lost') ? '' : url.search}` }).end();
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(page(bugs));
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok({ server, port: server.address().port })));
}

module.exports = { start, BUGS };
if (require.main === module) start(Number(process.argv[2]) || 4321).then(({ port }) => console.log(`Demo site: http://localhost:${port}/clean/go`));
