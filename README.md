# Ad launch checker

**Protect ad budget. Spend less time on manual QA.**

A Claude skill that checks an ad test before the money goes out, and answers GO, NO-GO or NOT TESTED with evidence.

- **Protects budget:** it flags broken tracking, lost campaign tags, tests too small to learn from, and tests with no agreed stopping point, before anyone pays for them.
- **Cuts repetitive QA:** it does the click-throughs, consent checks, test signups and event counts, then drafts the engineering tickets.

![NO-GO report listing five problems, each with what was expected, what was found and the next step](docs/no-go.png)

## How it works

1. **Brief:** Claude helps the marketer fill in the ad link, country, budget, goal and stop rule.
2. **Test:** a script opens the ad link in a real browser. It accepts cookies in one visit, rejects them in another, and does a test signup in each.
3. **Verdict:** fixed rules compare what fired with what should have. Claude explains the result but can't change it. A person makes the launch decision.

Every finding comes with the events behind it. Here the signup event reached account A1 twice, at 3.4s and 4.0s:

![Screenshots of each step and a table of every tracking event with its time, tracker, account and ID](docs/evidence.png)

The same test with the problems fixed:

![GO report listing the ten checks that passed](docs/go.png)

## Try the demo

Northcoin is a made-up exchange. All names and numbers here, including those in the screenshots, are examples. You need Node 21 or newer.

<img src="docs/demo-site.png" alt="Northcoin demo signup page with a cookie banner" width="420">

```
npm install && npx playwright install chromium
npm run demo                                                # leave running
node scripts/check.js examples/broken.json report-broken    # NO-GO
node scripts/check.js examples/clean.json report-clean      # GO
node scripts/check.js examples/chatgpt.json report-chatgpt  # a tagged link from an AI assistant
```

`demo/site.js` lists eight bugs you can switch on by URL, such as `/double_signup+tags_lost/go`.

## Tests

`npm test` turns on each planted bug by itself and requires the checker to report that bug and nothing else. The clean page has to pass, including two things that look like bugs and aren't: tracking that fires on the Accept press, and a second ad account receiving its own copy of an event.

## What it can't see

- Server-side events such as Meta Conversions API calls
- Mobile installs and app events (AppsFlyer, Branch, SKAN)
- Anything after signup, such as a funded account
- Real ad pixels have only been tested against sample requests, not a live site
