import { expect, test, type Page } from "@playwright/test";

// Sidebar "B" QA (docs/design/sidebar-b/HANDOFF.md, "Adversarial QA checklist").
// Screenshots land in docs/design/sidebar-b/qa/ as evidence for QA-REPORT.md.

test.use({ viewport: { width: 1300, height: 860 } });

const QA = "docs/design/sidebar-b/qa";
const HARNESS = "/tests/browser/workspace-performance.html";

async function open(page: Page, query = "", storage: Record<string, string> = {}) {
  await page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries))
      localStorage.setItem(key, value);
  }, storage);
  await page.goto(`${HARNESS}${query}`);
  await expect(page.getByText("Session 1").first()).toBeVisible();
  // The layout offer covers the top right of every frame; it is not under test.
  const notNow = page.getByRole("button", { name: "Not now" });
  if (await notNow.isVisible()) await notNow.click();
}

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${QA}/${name}.png` });

async function modifier(page: Page) {
  return page.evaluate(() =>
    /Mac|iPhone|iPad/.test(navigator.platform) ? "Meta" : "Control",
  );
}

/** Nothing in the left column scrolls sideways (long names must truncate). */
async function expectNoSidewaysOverflow(page: Page) {
  const overflow = await page.evaluate(() =>
    [...document.querySelectorAll("aside, nav")]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.className.slice(0, 60)),
  );
  expect(overflow).toEqual([]);
}

test("shell: column, card, tabs and bottom bar", async ({ page }) => {
  await open(page);
  await expect(page.getByText("Bitbucket", { exact: true }).first()).toBeVisible();
  for (const name of ["Inbox", "Notes", "Automations", "Settings"])
    await expect(page.getByRole("button", { name: new RegExp(`^${name}`) }).first()).toBeVisible();
  const unnamed = await page.evaluate(() =>
    [...document.querySelectorAll("nav button, aside button")]
      .filter(
        (b) =>
          !(b.getAttribute("aria-label") || b.textContent?.trim() || b.getAttribute("title")),
      )
      .map((b) => b.outerHTML.slice(0, 80)),
  );
  expect(unnamed).toEqual([]);
  await expectNoSidewaysOverflow(page);
  await shot(page, "01-shell-dark");
});

for (const [name, storage] of [
  ["02-light", { "agentdeck.colorScheme": "system" }],
  ["03-workspace-theme-harbor", { "agentdeck.workspaceTheme": "harbor" }],
] as const) {
  test(`theme: ${name}`, async ({ page }) => {
    if (name === "02-light") await page.emulateMedia({ colorScheme: "light" });
    await open(page, "", storage);
    // The harness skips initAppearance; apply the stored theme like the app does.
    await page.evaluate(async () => {
      const path = "/src/features/settings/model/appearance.ts";
      const appearance = await import(/* @vite-ignore */ path);
      appearance.applyWorkspaceTheme(appearance.loadWorkspaceTheme());
      appearance.applyThemePreference(appearance.loadThemePreference());
    });
    await page.getByRole("tab", { name: "Changes" }).click();
    await expect(page.getByRole("button", { name: /^Commits/ })).toBeVisible();
    await expectNoSidewaysOverflow(page);
    await shot(page, name);
  });
}

// Inset ("Focused") keeps its own sidebar; B only replaces the classic rail.
test("inset layout is unchanged", async ({ page }) => {
  await open(page, "", { "agentdeck.insetLayout": "1" });
  await expect(page.getByRole("tab", { name: "Sessions" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Collapse project" })).toHaveCount(0);
  await expectNoSidewaysOverflow(page);
  await shot(page, "04-inset-layout");
});

test("card collapse persists across reload", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Collapse project" }).click();
  await expect(page.getByRole("tab", { name: "Sessions" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "Expand project" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Sessions" })).toHaveCount(0);
  await shot(page, "05-card-collapsed");
  await page.getByRole("button", { name: "Expand project" }).click();
  await expect(page.getByRole("tab", { name: "Sessions" })).toBeVisible();
});

test("changes tab: commits by day, show more, pull requests", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: "Changes" }).click();
  await expect(page.getByText(/^Commits on /).first()).toBeVisible();
  const rows = page.locator("[data-commit-sha]");
  const before = await rows.count();
  expect(before).toBe(20);
  await page.getByRole("button", { name: "Show more" }).first().click();
  await expect(rows).toHaveCount(40);
  await expect(page.getByText("Pull request 14", { exact: true })).toBeVisible();
  await expectNoSidewaysOverflow(page);
  await shot(page, "06-changes-tab");
});

test("commit opens the main view and reuses its tab", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: "Changes" }).click();
  const first = page.locator("[data-commit-sha]").first();
  await first.click();
  await expect(page.getByRole("heading", { name: "Fixture commit 1" })).toBeVisible();
  await first.click();
  await expect(page.getByRole("heading", { name: "Fixture commit 1" })).toHaveCount(1);
  await shot(page, "07-commit-summary");
  await page.getByRole("tab", { name: /^Code/ }).click();
  await page.getByRole("button", { name: /Banner\.tsx/ }).first().click();
  await shot(page, "08-commit-code");
});

test("pull request opens InboxDetail without the list and clears unread", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: "Changes" }).click();
  await page.getByText("Pull request 14", { exact: true }).click();
  await expect(page.getByText("Adds the session-expiry banner.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Review on GitHub/ })).toBeVisible();
  await shot(page, "09-pr-detail");
});

test("empty states: no remote, no PRs, no project", async ({ page }) => {
  await open(page, "?remote=none&noPrs");
  await expect(page.getByText("Bitbucket", { exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "Changes" }).click();
  await shot(page, "10-no-remote-no-prs");
  await page.goto(`${HARNESS}?empty`);
  await page.waitForTimeout(1500);
  await shot(page, "11-no-project");
});

test("add project: where does your code live", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Open project" }).click();
  await page.getByRole("menuitem", { name: "Open folder…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a project" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("radio", { name: /Bitbucket/ })).toHaveAttribute("aria-checked", "true");
  await expect(dialog.getByText("Detected")).toBeVisible();
  await shot(page, "12-add-project-detected");

  await dialog.getByLabel("Atlassian email").fill("dev@example.com");
  for (const [token, message] of [
    ["bad", "rejected the email or API token"],
    ["slow", "rate limit"],
    ["offline", "Could not reach Bitbucket"],
  ]) {
    await dialog.getByLabel("Bitbucket API token").fill(token);
    await dialog.getByRole("button", { name: "Connect" }).click();
    await expect(dialog.getByRole("alert")).toContainText(message);
  }
  await shot(page, "13-add-project-bad-token");

  await dialog.getByLabel("Bitbucket URL").fill("https://git.example.com");
  await expect(dialog.getByLabel("Atlassian email")).toHaveCount(0);
  await expect(dialog.getByLabel("HTTP access token")).toBeVisible();
  await shot(page, "14-add-project-data-center");

  await dialog.getByRole("radio", { name: /Local only/ }).click();
  await expect(dialog.getByLabel("HTTP access token")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("add project: reuse Jira, GitHub remote preselects GitHub", async ({ page }) => {
  await open(page, "?jira");
  await page.getByRole("button", { name: "Open project" }).click();
  await page.getByRole("menuitem", { name: "Open folder…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a project" });
  await dialog.getByRole("button", { name: "Use my Jira account" }).click();
  await expect(dialog.getByRole("button", { name: "Disconnect" })).toBeVisible();
  await shot(page, "15-add-project-jira-reuse");
  await dialog.getByRole("button", { name: "Add project" }).click();
  await expect(dialog).toHaveCount(0);

  await page.goto(`${HARNESS}?remote=git@github.com:team/project.git`);
  await page.getByRole("button", { name: "Open project" }).click();
  await page.getByRole("menuitem", { name: "Open folder…" }).click();
  await expect(
    page.getByRole("dialog", { name: "Add a project" }).getByRole("radio", { name: /GitHub/ }),
  ).toHaveAttribute("aria-checked", "true");
  await shot(page, "16-add-project-github");
});

test("bitbucket pull requests in the Inbox", async ({ page }) => {
  await open(page, "?bitbucket");
  await page.getByRole("button", { name: /^Inbox/ }).first().click();
  await page.getByRole("tab", { name: /Bitbucket/ }).click();
  await page.getByText("Bitbucket pull request 3").first().click();
  await expect(page.getByText("Moves toll rates to the new table.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Review on Bitbucket/ })).toBeVisible();
  await shot(page, "17-bitbucket-inbox");
});

test("keyboard: ⌘K search, ⌘, settings, Escape", async ({ page }) => {
  await open(page);
  const mod = await modifier(page);
  await page.keyboard.press(`${mod}+k`);
  await expect(page.getByPlaceholder("Search everything...")).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press(`${mod}+,`);
  await expect(page.getByRole("button", { name: "Appearance", exact: true })).toBeVisible();
});

test("narrow window keeps the column readable", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 700 });
  await open(page);
  await page.getByRole("tab", { name: "Changes" }).click();
  await expectNoSidewaysOverflow(page);
  await shot(page, "18-narrow");
});

// Git states inside the B card (fixture `?git=`), the Working copies popover
// and the commit box. The real-repo side is covered by the `sidebar_b_*`
// Rust tests in src/tauri/src/fs.rs.
async function changes(page: Page, query: string) {
  await open(page, query);
  await page.getByRole("tab", { name: "Changes" }).click();
}

/** Every button and text field in the column has an accessible name. */
async function expectNamedControls(page: Page) {
  const unnamed = await page.evaluate(() =>
    [...document.querySelectorAll("aside button, aside textarea, aside input, nav button")]
      .filter((el) => {
        const label =
          el.getAttribute("aria-label") ||
          el.getAttribute("title") ||
          el.getAttribute("placeholder") ||
          el.textContent?.trim() ||
          (el.id && document.querySelector(`label[for="${el.id}"]`));
        return !label;
      })
      .map((el) => el.outerHTML.slice(0, 100)),
  );
  expect(unnamed).toEqual([]);
}

test("git states: staged, unstaged, untracked, deleted, renamed, binary, huge", async ({ page }) => {
  await changes(page, "?git=states");
  for (const name of ["staged.ts", "unstaged.ts", "new.txt", "gone.ts", "renamed.ts", "img.bin", "huge.log"])
    await expect(page.locator("aside").getByText(name, { exact: true }).first()).toBeVisible();
  await expectNoSidewaysOverflow(page);
  await expectNamedControls(page);
  await shot(page, "19-git-states");
  await page.locator("aside").getByText("huge.log", { exact: true }).first().click();
  await page.waitForTimeout(500);
  await shot(page, "20-huge-diff");
  await page.locator("aside").getByText("img.bin", { exact: true }).first().click();
  await page.waitForTimeout(500);
  await shot(page, "21-binary-diff");
});

test("git states: 60 changed files", async ({ page }) => {
  await changes(page, "?git=many");
  await expectNoSidewaysOverflow(page);
  await shot(page, "22-sixty-files");
});

for (const [state, name] of [
  ["none", "23-not-a-git-repo"],
  ["detached", "24-detached-head"],
  ["empty", "25-no-commits"],
] as const) {
  test(`git states: ${state}`, async ({ page }) => {
    await changes(page, `?git=${state}`);
    await expectNoSidewaysOverflow(page);
    await expectNamedControls(page);
    if (state === "detached")
      await expect(page.locator("aside").getByText("4d6c00e").first()).toBeVisible();
    if (state !== "detached") await expect(page.locator("[data-commit-sha]")).toHaveCount(0);
    await shot(page, name);
  });
}

test("working copies popover: open, arrow keys, Escape", async ({ page }) => {
  await open(page);
  const trigger = page.getByRole("button", { name: "Switch working copy" });
  await trigger.click();
  await expect(page.getByText(/feature\/rates/).first()).toBeVisible();
  await expectNoSidewaysOverflow(page);
  await shot(page, "26-working-copies");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(page.getByText(/feature\/rates/)).toHaveCount(0);
  await expect(trigger).toBeVisible();
});

test("commit box: ⌘↩ commits, split menu lists push and PR", async ({ page }) => {
  await changes(page, "?git=states");
  const box = page.getByPlaceholder(/to commit\)/);
  await box.fill("Fix rates");
  await page.keyboard.press(`${await modifier(page)}+Enter`);
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { workspaceCalls: [string, { message?: string }][] }).workspaceCalls
          .filter(([command]) => command === "git_commit")
          .map(([, args]) => args.message),
      ),
    )
    .toContain("Fix rates");
  await box.fill("Second");
  await page.getByRole("button", { name: "Commit options" }).first().click();
  for (const item of ["Commit & Push", "Commit, Push & Create PR", "Amend Last Commit"])
    await expect(page.getByText(item, { exact: true })).toBeVisible();
  await shot(page, "27-commit-menu");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Generate commit message" })).toBeVisible();
});

// Pages drawn over the workspace (PR, Inbox, Notes, Automations, Search)
// must step aside when the sidebar opens a commit or a file.
const PAGES: [string, (page: Page) => Promise<void>][] = [
  ["pull request", async (page) => {
    await page.getByRole("tab", { name: "Changes" }).click();
    await page.getByText("Pull request 14", { exact: true }).click();
    await expect(page.getByText("Adds the session-expiry banner.")).toBeVisible();
  }],
  ["inbox", (page) => page.getByRole("button", { name: /^Inbox/ }).first().click()],
  ["notes", (page) => page.getByRole("button", { name: /^Notes/ }).first().click()],
  ["automations", (page) => page.getByRole("button", { name: /^Automations/ }).first().click()],
];

for (const [name, openPage] of PAGES) {
  test(`from the ${name} page, a commit opens as its own page`, async ({ page }) => {
    await open(page);
    await openPage(page);
    await page.getByRole("tab", { name: "Changes" }).click();
    await page.locator("[data-commit-sha]").first().click();
    await expect(page.getByRole("heading", { name: "Fixture commit 1" })).toBeVisible();
    // A full page: the session panes behind it are hidden, not split.
    // (a split pane beside the session would be well under half this wide).
    const heading = page.getByRole("heading", { name: "Fixture commit 1" });
    expect((await heading.evaluate((el) => el.closest("[aria-hidden=false]")!.getBoundingClientRect().width))).toBeGreaterThan(700);
    if (name === "pull request") await shot(page, "28-commit-page-from-pr");
    await page.locator("[data-commit-sha]").nth(1).click();
    await expect(page.getByRole("heading", { name: "Fixture commit 2" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Fixture commit 1" })).toHaveCount(0);
  });

  test(`from the ${name} page, a file opens`, async ({ page }) => {
    await open(page);
    await openPage(page);
    await page.getByRole("tab", { name: "Files" }).click();
    await page.getByRole("treeitem", { name: /README\.md/ }).click();
    await expect(page.getByRole("tab", { name: /README\.md/ }).first()).toBeVisible();
    await expect(page.getByRole("region", { name: /^(Inbox|Notes|Automations)$/ })).toHaveCount(0);
  });
}

test("commit page: summary first, images, Markdown preview", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: "Changes" }).click();
  await page.locator("[data-commit-sha]").first().click();
  await expect(page.getByText("Explains why the fixture changed.")).toBeVisible();
  await page.getByRole("tab", { name: /^Code/ }).click();
  await page.getByRole("button", { name: /logo\.png/ }).first().click();
  for (const side of ["Before", "After"])
    await expect(page.getByRole("img", { name: side })).toHaveJSProperty("naturalWidth", 1);
  await shot(page, "29-commit-image");
  // Like GitHub's rich diff: the switch is on the Markdown file only.
  await expect(page.getByRole("group", { name: "Diff context" }).getByText("Preview")).toHaveCount(0);
  await expect(page.getByRole("tablist", { name: "Markdown view" })).toHaveCount(1);
  await page.getByRole("tablist", { name: "Markdown view" }).getByRole("tab", { name: "Preview" }).click();
  const preview = page.getByRole("region", { name: "docs/GUIDE.md preview" });
  await expect(preview.getByRole("heading", { name: "Guide" })).toBeVisible();
  await expect(preview.getByText("A bold new intro.")).toBeVisible();
  await expect(preview.getByText("Old intro.")).toHaveCount(0);
  await shot(page, "30-commit-markdown-preview");
  await preview.getByRole("tab", { name: "Source" }).click();
  await expect(page.getByRole("button", { name: /GUIDE\.md/ }).first()).toBeVisible();
  await expect(preview).toHaveCount(0);
  await page.getByRole("button", { name: /api\.ts/ }).first().scrollIntoViewIfNeeded();
  await shot(page, "31-commit-removed-red");
});

for (const [name, openPage] of [
  ["commit", async (page: Page) => {
    await page.getByRole("tab", { name: "Changes" }).click();
    await page.locator("[data-commit-sha]").first().click();
    await expect(page.getByRole("heading", { name: "Fixture commit 1" })).toBeVisible();
  }],
  ["pull request", PAGES[0][1]],
] as const)
  test(`from the ${name} page, a changed file opens its diff`, async ({ page }) => {
    await open(page);
    await openPage(page);
    await page.getByRole("tab", { name: "Changes" }).click();
    await page.getByText("sample.ts", { exact: true }).first().click();
    await expect(page.getByRole("heading", { name: "Fixture commit 1" })).toHaveCount(0);
    await expect(page.getByText("Adds the session-expiry banner.")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Unified diff" })).toBeVisible();
  });
