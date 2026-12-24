# Pre-launch tracking checker

**Clicks your ad link and tests everything that happens next, before you spend money.**

You give it an ad link and a short plan. It visits the page like a customer would, signs up, and records what the page tells Meta, Google and other ad platforms. Then it says GO, NO-GO or NOT TESTED, shows the evidence, and writes tickets for anything engineering has to fix.

It's a Claude skill with a script behind it. It doesn't review the ad's image, copy or targeting, or the page's design.

![NO-GO report listing five problems, each with what was expected, what was found and the next step](docs/no-go.png)

## Why this matters

Ad platforms and marketers decide where money goes by counting signups. When the count is wrong, the money follows the wrong number.

| Problem | What it does to the budget | Where the fault usually is |
|---|---|---|
| A signup is counted twice | An ad looks twice as good as it is, so it gets more money | Page: the pixel was added twice, or fires on both the button and the thank-you screen |
| A signup isn't counted | A good ad looks bad and gets cut | Page: the event was renamed or left off a step |
| The campaign tag is lost | Nobody can tell which ad worked | Ad link: built without the tag. Page: a redirect dropped it |
| Tracking runs before a visitor chooses, or after they say no | A privacy problem, not a budget one | Page: the cookie banner isn't connected to the tags |
| The budget is too small, or nobody agreed when to stop | The test ends without an answer | The plan |

The person running the ads often can't change the page's code, so page problems come out as engineering tickets.

## How it works

Say you're about to run a Reddit ad that sends people to a signup page.

1. **It opens your ad link** in a real Chromium browser with no cookies, and checks that the campaign tags survive any redirects.
2. **It waits** before touching the cookie banner, to see whether tracking starts too early.
3. **It clicks Accept, then signs up** with made-up details. This is why it needs the signup page: the signup event is what the ad gets judged on, and it only fires when someone signs up.
4. **It starts again as a new visitor and clicks Reject,** then signs up. This time there should be no tracking.
5. **It compares what happened with your plan** using fixed rules, and writes the report.

Claude helps you write the plan and explains the result. The rules decide the verdict, and a person decides whether to launch.

### How it knows which events fired

Tracking pixels run in the visitor's browser. When someone signs up, the page sends a small message to each ad platform. One to Meta looks roughly like this:

```
https://www.facebook.com/tr?id=123&ev=CompleteRegistration&eid=abc
```

`id` is the ad account, `ev` is what happened, and `eid` is a unique ID for that signup. The checker controls the browser, so it sees each message as it's sent and writes down the time, tracker, account, event and ID. You can see the same messages in Chrome under Inspect, then Network.

You tell it what should happen, such as "one `CompleteRegistration` to Meta per signup". If that event is missing, sent twice, or lacks data you asked for, it's a finding. In this demo run, `SignUp` reached account A1 twice, at 3.4s and 4.0s:

![Screenshots of each step and a table of every tracking event with its time, tracker, account and ID](docs/evidence.png)

It recognises Meta, Google Analytics 4, Google Ads, TikTok and Reddit. You can add others.

**Test events stay out of your ad accounts.** The checker blocks messages to the trackers it recognises after recording them. Messages to trackers it doesn't recognise do go out.

## Try the demo

You need Node 21 or newer. The demo is a signup page for Northcoin, a made-up crypto exchange. All its names and numbers are examples.

```
git clone https://github.com/danielhyr/pre-launch-tracking-checker
cd pre-launch-tracking-checker
npm install
npx playwright install chromium
npm run demo
```

Leave that running. In a second terminal, in the same folder:

```
node scripts/check.js examples/broken.json report-broken
```

After about 15 seconds you get:

```
NO-GO: 5 to fix before launch.
  [fail] Tracking starts before the visitor chooses
  [fail] Tracking continues after the visitor rejects
  [fail] social "SignUp" fired 2 times for one signup
  [fail] The budget is too small to learn from
  [fail] The stop rule is incomplete
```

(Shortened. The real output also lists what passed and what was found.) Open `report-broken/report.html` for the full report.

Then run `examples/clean.json` the same way. It's the same test with the problems fixed, and it gets a GO:

![GO report listing the ten checks that passed](docs/go.png)

`examples/chatgpt.json` checks a tagged link from an AI assistant instead of an ad.

## Use it on your own site

### With Claude Code

Clone this repo into `~/.claude/skills/`, run the two install commands above in that folder, and ask:

> Check this ad before we launch it: https://staging.example.com/join?utm_source=meta&utm_campaign=spring

Claude asks for the plan, finds the buttons and form fields on the page, asks permission before any test signup, runs the check and explains the result.

### By hand

**1. Copy `examples/template.json`** to `brief.json` and fill it in. Leave a number at 0 if nobody has decided it, and the report will flag it.

| Field | What to put there |
|---|---|
| `name`, `channel` | Labels for the report |
| `country` | Two-letter code. In the EU, EEA and UK, tracking before consent is a NO-GO. Elsewhere, the report asks a person to confirm the rule |
| `ad_url` | The exact link the ad will use, tags included |
| `required_params` | Tags that must still be there when the page loads |
| `budget`, `goal.expected_cost` | Used to work out how many results the budget should buy |
| `goal.event`, `goal.is_business_outcome` | What the test is judged on. Set it to `true` for something like a funded account, not a click or signup |
| `stop_rule` | The cost that ends the test, the cost that scales it, and the decision date |
| `compliance_signoff` | Who approved the ad and page, and when |
| `consent` | CSS selectors for the Accept and Reject buttons |
| `required_text` | Wording that must be on the page, such as a risk warning |
| `signup.allowed_hosts` | Sites where it may fill in forms. Empty means no test signup |
| `signup.steps`, `signup.success` | What to fill in and click, and what shows that signup worked |
| `expected_events` | Which tracker should get which event, once per signup. Add `needs_event_id` if your server also sends it |
| `custom_trackers` | Trackers it doesn't recognise. See `examples/clean.json` |

To find a CSS selector, right-click the button in Chrome, choose Inspect, then right-click the highlighted code and choose Copy, then Copy selector.

**2. Pick a safe place to sign up.** Each check creates two accounts, so use a staging copy of the site if you have one. ID checks, CAPTCHAs and bot blocking will stop the test signup.

**3. Run it:**

```
node scripts/check.js brief.json my-report
```

**4. Act on the answer:**

| Verdict | What it means | What to do |
|---|---|---|
| **NO-GO** | At least one thing has to be fixed | Give `tickets.md` to engineering and fix the plan yourself. Run it again |
| **NOT TESTED** | Part of the check didn't run | Usually a wrong selector or no permission to sign up. This isn't a pass |
| **GO** | Nothing it checked blocks launch | Read the "needs to confirm" and "not covered" lists, then decide |

The folder also holds `report.html` to share and `report.json` with every recorded event. The command exits with 0 for GO, 1 for NO-GO and 2 otherwise, so a build system can run it too.

## What it can't see

- **Events sent from your server,** such as Meta's Conversions API. If the browser and server both report a signup and their IDs don't match, Meta may count it twice. The checker only confirms that the browser event has an ID.
- **Whether the platform counted the event.** It sees the message leave. Compare with the platform's own reports after launch.
- **Mobile apps,** including installs and app events (AppsFlyer, Branch, SKAN).
- **Anything after signup,** such as a funded account.
- **Pages without both an Accept and a Reject button.** It needs both to run.

**Status:** tested on the demo site. The built-in ad pixels have been tested against sample messages, not on a live site yet.

## Tests

```
npm test
```

The demo site has eight bugs that can be switched on by URL, such as `/double_signup+tags_lost/go`. The tests turn on each one alone and require the checker to report it and nothing unrelated. The clean page has to pass, including two things that look like bugs and aren't: tracking that fires on the Accept click, and a second ad account getting its own copy of an event.
