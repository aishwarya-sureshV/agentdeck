---
name: browser-automation
description: "Pick the token-efficient way to drive a browser. Use when the task involves opening web pages, testing a web app flow (login, forms, clicks), scraping, or verifying UI behavior. Routes multi-step flows to a written Playwright script and single observations to Playwright MCP."
---

# Browser automation: script for flows, MCP for looks

Two tools, two jobs. Picking wrong costs either 20x round-trips or a bloated
context.

**Single observation** — "is the button there?", "what does this page show?",
"what's in the nav?" → **Playwright MCP** (snapshot tools). One accessibility
snapshot (~4k tokens) is the cheapest way to see a page.

**Zero actions, just content?** — fetching docs, an API response, page text,
or checking "is the server up?" → **curl / fetch**. No browser at all. A browser
is only needed when the page requires JS rendering or you must click/type.

**Two or more actions in sequence** — login flows, form fills, "test the
checkout", any repeated clicks/types → **write a Playwright script and run it**.
One script = one round-trip. The same flow through MCP tools is one round-trip
per action, each re-sending the conversation. 20 actions ≈ 1 call vs 20.

## The script pattern

Write a standalone Node script, assert what matters, print a short summary.
Screenshots only on failure.

```js
// flow.mjs — run: node flow.mjs
import { chromium } from "playwright";

const browser = await chromium.launch(); // headless by default
try {
  const page = await browser.newPage();
  await page.goto("http://localhost:5319");

  await page.fill('input[name="email"]', "user@example.com");
  await page.click('button[type="submit"]');
  await page.waitForSelector(".dashboard");

  const result = await page.textContent(".welcome");
  if (result !== "Welcome back") throw new Error(`got: ${result}`);
  console.log("PASS: login shows dashboard");
} finally {
  await browser.close(); // runs on success AND on any throw — never leak a browser
}
```

## Running it

- Project has `playwright` in dependencies → `node flow.mjs` (as ESM).
- Not installed → `npm i -D playwright && npx playwright install chromium`
  (one-time per machine).
- Report back the console output, not screenshots — text is ~50x cheaper
  than images per observation.

## Rules

- Launch a browser only when the task needs JS rendering or interaction —
  `curl` or `fetch` first. Every browser instance costs a process on the
  user's machine.
- One `chromium.launch()` per script, wrapped so `browser.close()` always
  runs: try/finally is mandatory. If a browser stays alive after your turn,
  you leaked a process on the user's machine — close it (or `kill` the
  orphaned chromium) before finishing.
- Never click through a flow via MCP tools one action at a time.
- Prefer locators by role/label (`getByRole`, `getByLabel`) over CSS — they
  survive refactors and read clearly in the script.
- `console.log` a compact PASS/FAIL per assertion; throw on the first failure
  so the run ends with one clear cause.
- Only take a screenshot when a step fails and you need to see why.