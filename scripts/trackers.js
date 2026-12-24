// Turns raw browser requests into named tracking events.
// Built-in patterns cover common ad pixels. A brief can add its own.

function readParams(url, body) {
  const params = Object.fromEntries(new URL(url).searchParams);
  if (body && !body.trim().startsWith('{') && body.includes('=')) {
    Object.assign(params, Object.fromEntries(new URLSearchParams(body)));
  }
  return params;
}

function readJson(body) {
  try { return JSON.parse(body); } catch { return null; }
}

const hostIs = (url, ...hosts) => {
  const h = new URL(url).hostname;
  return hosts.some((x) => h === x || h.endsWith('.' + x));
};

const BUILT_IN = [
  {
    name: 'meta',
    match: (u) => hostIs(u, 'facebook.com') && /^\/tr\/?$/.test(new URL(u).pathname),
    parse: (u, body) => {
      const p = readParams(u, body);
      return [{ event: p.ev, account: p.id, eventId: p.eid }];
    },
  },
  {
    name: 'ga4',
    match: (u) => /\/g\/collect$/.test(new URL(u).pathname) && hostIs(u, 'google-analytics.com', 'analytics.google.com'),
    // GA4 batches: shared fields sit in the URL, and each body line is one event.
    parse: (u, body) => {
      const shared = Object.fromEntries(new URL(u).searchParams);
      const lines = (body || '').split(/\r?\n/).filter(Boolean);
      const rows = lines.length ? lines.map((l) => ({ ...shared, ...Object.fromEntries(new URLSearchParams(l)) })) : [shared];
      return rows.map((p) => ({
        event: p.en,
        account: p.tid,
        eventId: p['ep.event_id'] || p['ep.transaction_id'],
        // Consent Mode sends pings marked G100 when ad and analytics storage are both denied.
        consentDenied: p.gcs === 'G100',
      }));
    },
  },
  {
    name: 'google_ads',
    match: (u) => hostIs(u, 'googleadservices.com', 'doubleclick.net', 'google.com') && /\/pagead\/(\d+\/)?conversion\//.test(new URL(u).pathname),
    parse: (u, body) => {
      const p = readParams(u, body);
      const id = new URL(u).pathname.match(/conversion\/(\d+)/);
      return [{ event: p.label || 'conversion', account: id && id[1], eventId: p.oid, consentDenied: p.gcs === 'G100' }];
    },
  },
  {
    name: 'tiktok',
    match: (u) => hostIs(u, 'analytics.tiktok.com') && /\/api\/v\d+\/pixel/.test(new URL(u).pathname),
    parse: (u, body) => {
      const j = readJson(body) || {};
      return [{ event: j.event, account: j.context?.pixel?.code, eventId: j.event_id }];
    },
  },
  {
    name: 'reddit',
    match: (u) => hostIs(u, 'alb.reddit.com') && /\/rp\.gif$/.test(new URL(u).pathname),
    parse: (u, body) => {
      const p = readParams(u, body);
      return [{ event: p.event, account: p.id, eventId: p.conversion_id || p['m.conversionId'] }];
    },
  },
];

function custom(t) {
  if (!t.name || !t.url_contains) throw new Error('A custom tracker needs "name" and "url_contains".');
  return {
    name: t.name,
    match: (u) => u.includes(t.url_contains),
    parse: (u, body) => {
      const p = { ...readParams(u, body), ...(readJson(body) || {}) };
      return [{ event: p[t.event_param || 'event'], account: p[t.account_param], eventId: p[t.event_id_param || 'event_id'] }];
    },
  };
}

function buildTrackers(list = []) {
  return [...list.map(custom), ...BUILT_IN];
}

function parseRequest(trackers, url, body) {
  if (!/^https?:/.test(url)) return [];
  const t = trackers.find((x) => x.match(url));
  if (!t) return [];
  return t.parse(url, body).map((e) => ({
    consentDenied: false,
    ...e,
    tracker: t.name,
    event: e.event || '(no event name)',
    account: e.account || '',
    eventId: e.eventId || '',
    url,
    payload: safeDecode(url + ' ' + (body || '')),
  }));
}

function safeDecode(s) {
  try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; }
}

module.exports = { buildTrackers, parseRequest };
