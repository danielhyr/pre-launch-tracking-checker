---
name: pre-launch-tracking-checker
description: Clicks an ad link in a real browser and tests everything that happens next, before money is spent. Checks campaign tags, cookie consent, signup tracking and the test plan, and gives a go or no-go with evidence and engineering tickets. Use when someone is about to launch an ad campaign, a new channel or a landing page test, or asks whether tracking is working.
---

# Pre-launch tracking checker

The script decides the verdict. You write the brief, run it, and explain the result. Never change a NO-GO to a GO, and never report an event count that isn't in `report.json`.

## 1. Collect the brief

Copy `examples/template.json` and fill it in. The README has a table of every field. Work through it with the user. Ask only for what you can't find yourself.

- **Ad link:** the full link the ad will use, with campaign tags.
- **Country, channel, budget and currency.**
- **Goal:** the event that decides the test. Set `is_business_outcome` to true only for a real outcome, such as a funded account. Signups, clicks and installs are early steps.
- **Expected cost per result, stop cost, scale cost and decision date.** These are the user's numbers. Leave out any they don't have, so the check flags it. Don't make them up.
- **Expected events:** which tracker should receive which event, once per signup. Add `needs_event_id` if the server sends the same event. Use `must_include` for values the event has to carry.
- **Required wording:** approved risk text for that country, copied exactly from compliance.

Open the page to find the selectors for Accept, Reject, the signup steps and the success screen.

Built-in trackers: `meta`, `ga4`, `google_ads`, `tiktok`, `reddit`. Add others under `custom_trackers`.

## 2. Get permission for the test signup

The check fills in the signup form twice, once per consent choice. Ask the user for permission and prefer staging. Then list the exact hosts in `signup.allowed_hosts`. If they say no, leave it empty: the rest still runs and signup is marked as not tested. Never use a real person's details.

The checker answers calls to known trackers itself, so test events don't reach the ad accounts. Calls to trackers it doesn't recognise do go out.

## 3. Run it

```
npm install && npx playwright install chromium   # first time only
node scripts/check.js brief.json report-folder
```

It writes `report.html` (to share), `report.json` (all the evidence) and `tickets.md`.

## 4. Explain the result

- Lead with the verdict and what has to change, in plain words. Quote the evidence, such as "the signup event fired twice, at 4.6s and 5.2s".
- **NO-GO:** offer `tickets.md` for engineering. Plan problems go back to the marketer.
- **NOT TESTED:** say what didn't run. Fix the selector or access and run again. It is not a pass.
- **GO:** still list everything under "A person needs to confirm" and "Not covered".
- Consent and ad rules here are a tracking check, not legal advice. Compliance decides.
- The user makes the launch decision.

After a fix, rerun the same brief and compare.
