// Isolated writable server only. Uses throwaway bd repos; skips when bd is not installed.
// Bulk edit on the Epics page and the all-repos Needs You page (bead bui-k44.23), the same
// Cmd/Ctrl-click, Select button, bar and dialog as the List, Board, Focus and Agent Queue.
// Epics: epic rows, their children and the No epic rows are all tickable, each on its own (an epic
// does not tick its children); a collapsed epic's children are not counted by Select all.
// Needs You: cards from two repos are ticked together; clicking the id or title ticks instead of
// opening; a form control on a card still works; an approval gate can be edited but never closed
// here. Everything is checked against what bd stores.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { pageAudit } from "./mobile-audit.mjs";

const base = process.env.BEADSCOPE_TEST_URL;
assert.ok(base, "Set BEADSCOPE_TEST_URL to an isolated app server");
try {
  execFileSync("bd", ["--version"], { stdio: "ignore" });
} catch {
  console.log("SKIP bulk edit epics and needs you: bd is not installed");
  process.exit(0);
}

const json = { "Content-Type": "application/json" };
const env = { ...process.env };
delete env.BEADS_ACTOR;
const repos = [];
const makeRepo = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `beadscope-bulkepics-${prefix}-`));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  const bd = (args) => execFileSync("bd", args, { cwd: dir, env, encoding: "utf8" });
  bd(["init", "--prefix", prefix]);
  const repo = {
    dir,
    id: "",
    bd,
    make: (title, extra = []) => JSON.parse(bd(["create", title, "-p", "1", "--json", ...extra])).id,
    show: (id) => {
      const shown = JSON.parse(bd(["show", id, "--json"]));
      return Array.isArray(shown) ? shown[0] : shown;
    },
  };
  repos.push(repo);
  return repo;
};
const waitFor = async (what, check) => {
  for (let i = 0; i < 60; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.ok(check(), what);
};

let browser;
try {
  // ---- Epics fixture: one epic with two children, two beads outside any epic ----
  const ep = makeRepo("be");
  const epic = ep.make("Alpha epic", ["-t", "epic"]);
  const c1 = ep.make("child one", ["--parent", epic]);
  const c2 = ep.make("child two", ["--parent", epic]);
  const o1 = ep.make("orphan one");
  const o2 = ep.make("orphan two");

  // ---- Needs You fixture: a flagged bead in each of two repos, and a ready approval gate ----
  const na = makeRepo("na");
  const nb = makeRepo("nb");
  const fa = na.make("flagged in repo A", ["--labels", "human"]);
  const fb = nb.make("flagged in repo B", ["--labels", "human"]);
  const target = na.make("work held by the gate");
  const gateOut = na.bd(["gate", "create", "--type", "human", "--blocks", target, "--title", "Approve the release", "--reason", "check it", "--json"]);
  const gate = (JSON.parse(gateOut).id ?? gateOut.match(/\b[a-z]+-[a-z0-9]+\b/)?.[0]);
  assert.ok(gate, `the gate was created (${gateOut})`);

  for (const repo of repos) {
    const added = await fetch(`${base}/api/projects`, { method: "POST", headers: json, body: JSON.stringify({ path: repo.dir }) });
    assert.equal(added.status, 201);
    repo.id = (await added.json()).id;
  }

  browser = await chromium.launch({ executablePath: process.env.BEADSCOPE_BROWSER_EXECUTABLE || undefined });
  const errors = [];
  const open = async (context, url, ready) => {
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url);
    await page.locator(ready).first().waitFor();
    return page;
  };
  const shots = process.env.BULK_SCREENSHOT_DIR; // set it to also write screenshots for a person to look at
  const shot = async (page, name) => {
    if (shots) await page.screenshot({ path: `${shots}/bulk-${name}.png` });
  };
  const row = (page, id) => page.locator(`[data-keyboard-bead-id="${id}"]`);
  const box = (page, id) => page.getByRole("checkbox", { name: `Select ${id}`, exact: true }); // exact: a child's id extends its epic's
  const bar = (page) => page.getByTestId("bulk-bar");
  const dialog = (page) => page.getByRole("dialog");
  const desktop = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const noSideways = async (page, what) => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `${what}: the page does not scroll sideways (${overflow}px)`);
  };
  const tapTarget = async (page, id, what) => {
    const b = await box(page, id).locator("xpath=..").boundingBox();
    assert.ok(b && b.width >= 44 && b.height >= 44, `${what}: checkbox target is at least 44px (${b?.width}x${b?.height})`);
  };

  // ================= Epics =================
  const epicsUrl = `${base}/p/${ep.id}?view=epics`;
  let page = await open(desktop, epicsUrl, `[data-keyboard-bead-id="${epic}"]`);
  assert.equal(await bar(page).count(), 0, "Epics: no selection bar until something is selected");
  assert.equal(await page.getByRole("checkbox").count(), 0, "Epics: no checkboxes until selecting");
  assert.equal(await page.getByRole("button", { name: "Select", exact: true }).isVisible(), false, "Epics: the Select button is for phones");

  // The epic starts collapsed, so its children are not on the page; a plain click expands it.
  assert.equal(await row(page, c1).count(), 0, "Epics: a collapsed epic shows no children");
  await row(page, epic).click();
  await row(page, c1).waitFor();
  assert.equal(await bar(page).count(), 0, "Epics: a plain click expands, it does not select");
  await row(page, epic).click(); // collapse again
  await row(page, c1).waitFor({ state: "detached" });

  // Cmd/Ctrl-click ticks an orphan; Select all counts the visible rows only (the epic and two orphans).
  await row(page, o1).dispatchEvent("click", { ctrlKey: true, bubbles: true }); // (a real Ctrl-click on macOS is a right click)
  await bar(page).waitFor();
  await bar(page).getByText("1 selected").waitFor();
  await bar(page).getByRole("button", { name: "Select all 3" }).waitFor();
  // Selecting: expand the epic with its chevron (a plain click on the row now ticks it).
  await page.locator(`[data-epic-id="${epic}"] button[aria-hidden="true"]`).click();
  await row(page, c1).waitFor();
  await bar(page).getByRole("button", { name: "Select all 5" }).waitFor();
  assert.equal(await row(page, epic).getAttribute("aria-expanded"), "true", "Epics: the chevron still expands while selecting");
  // Plain clicks tick now; ticking the epic leaves its children alone.
  await row(page, epic).click();
  await bar(page).getByText("2 selected").waitFor();
  assert.equal(await box(page, epic).isChecked(), true);
  assert.equal(await box(page, c1).isChecked(), false, "Epics: ticking an epic does not tick its children");
  assert.equal(await row(page, epic).getAttribute("aria-expanded"), "true", "Epics: ticking an epic does not collapse it");
  await row(page, c1).click();
  await bar(page).getByText("3 selected").waitFor();
  await row(page, c2).click();
  await row(page, c2).click(); // untick
  await bar(page).getByText("3 selected").waitFor();
  assert.equal(await dialog(page).count(), 0, "Epics: ticking does not open the drawer");
  // Details still opens the drawer while selecting.
  await page.getByRole("button", { name: `Open details for ${epic}`, exact: true }).click();
  await dialog(page).waitFor();
  await page.keyboard.press("Escape");
  await dialog(page).waitFor({ state: "detached" });
  await bar(page).getByText("3 selected").waitFor();
  // Collapsing the epic hides its children: the count drops to what is visible.
  await page.locator(`[data-epic-id="${epic}"] button[aria-hidden="true"]`).click();
  await row(page, c1).waitFor({ state: "detached" });
  await bar(page).getByText("2 selected").waitFor();
  await page.locator(`[data-epic-id="${epic}"] button[aria-hidden="true"]`).click();
  await row(page, c1).waitFor();
  await bar(page).getByText("3 selected").waitFor(); // c1 is still ticked
  await shot(page, "epics-desktop");

  await bar(page).getByRole("button", { name: "Bulk edit" }).click();
  await dialog(page).waitFor();
  const submit = dialog(page).getByRole("button", { name: /^Update 3 beads/ });
  assert.equal(await submit.isDisabled(), true, "Epics: Update stays disabled while every field is on No change");
  await dialog(page).getByLabel("Priority").selectOption("0");
  await submit.click();
  await dialog(page).waitFor({ state: "detached" });
  await waitFor("Epics: the ticked epic, child and orphan are P0", () => [epic, c1, o1].every((id) => ep.show(id).priority === 0));
  assert.equal(ep.show(c2).priority, 1, "Epics: an unticked child keeps its priority");
  assert.equal(ep.show(o2).priority, 1, "Epics: an unticked orphan keeps its priority");
  assert.equal(await bar(page).count(), 0, "Epics: the selection is cleared after a successful edit");
  await page.close();

  // A gate sits in the No epic section here (it is not an epic and has no parent): it can be ticked, but
  // the dialog never offers Closed while it is ticked, as on Needs You.
  const epicGateOut = ep.bd(["gate", "create", "--type", "human", "--blocks", o2, "--title", "Approve from the epics page", "--reason", "check", "--json"]);
  const epicGate = JSON.parse(epicGateOut).id ?? epicGateOut.match(/\b[a-z]+-[a-z0-9]+\b/)?.[0];
  assert.ok(epicGate, `the epics-page gate was created (${epicGateOut})`);
  page = await open(desktop, epicsUrl, `[data-keyboard-bead-id="${epicGate}"]`);
  await row(page, o1).dispatchEvent("click", { ctrlKey: true, bubbles: true });
  await bar(page).waitFor();
  await row(page, epicGate).click(); // selecting: a plain click ticks
  await bar(page).getByText("2 selected").waitFor();
  await bar(page).getByRole("button", { name: "Bulk edit" }).click();
  await dialog(page).waitFor();
  const epicStatuses = await dialog(page).getByLabel("Status").locator("option").allTextContents();
  assert.ok(!epicStatuses.some((s) => /closed/i.test(s)), `Epics: Closed is not offered while a gate is ticked (${epicStatuses.join(", ")})`);
  await dialog(page).getByText(/Approval gates are approved on their own card/).waitFor();
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await dialog(page).waitFor({ state: "detached" });
  // Alt+Enter on a focused epic expands it without ticking (Enter alone ticks while selecting).
  await row(page, epic).focus();
  await page.keyboard.press("Alt+Enter");
  await row(page, c1).waitFor();
  await bar(page).getByText("2 selected").waitFor();
  await page.close();
  ep.bd(["close", epicGate, "--force"]); // this repo's gate would otherwise be a fourth card on the Needs You page below

  // Phone: the Select button shows 44px checkboxes on epics, children and orphans.
  page = await open(phone, epicsUrl, `[data-keyboard-bead-id="${epic}"]`);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await bar(page).waitFor();
  await tapTarget(page, epic, "Epics (phone)");
  await tapTarget(page, o2, "Epics (phone)");
  await row(page, epic).tap(); // ticks, does not expand
  await row(page, o2).tap();
  await bar(page).getByText("2 selected").waitFor();
  assert.equal(await row(page, epic).getAttribute("aria-expanded"), "false", "Epics (phone): tapping an epic in Select mode does not expand it");
  assert.equal(await dialog(page).count(), 0, "Epics (phone): tapping in Select mode does not open the drawer");
  await noSideways(page, "Epics (phone)");
  await shot(page, "epics-phone");
  await bar(page).getByRole("button", { name: "Bulk edit" }).tap();
  await dialog(page).waitFor();
  await dialog(page).getByLabel("Priority").selectOption("3");
  await dialog(page).getByRole("button", { name: /^Update 2 beads/ }).tap();
  await dialog(page).waitFor({ state: "detached" });
  await waitFor("Epics (phone): both tapped beads are P3", () => [epic, o2].every((id) => ep.show(id).priority === 3));
  assert.equal(ep.show(c1).priority, 0, "Epics (phone): an untapped child keeps its priority");
  await page.close();

  // ================= Needs You, two repos =================
  const section = (page, repo) => page.locator(`[data-repo-section="${repo.id}"]`);
  const card = (page, repo, id) => section(page, repo).locator(`[data-keyboard-bead-id="${id}"]`);
  const needsReady = `[data-repo-section="${nb.id}"] [data-keyboard-bead-id="${fb}"]`;
  page = await open(desktop, `${base}/needs-you`, needsReady);
  await card(page, na, gate).waitFor();
  assert.equal(await bar(page).count(), 0, "Needs You: no selection bar until something is selected");
  assert.equal(await page.getByRole("checkbox").count(), 0, "Needs You: no checkboxes until selecting");
  assert.equal(await page.getByRole("button", { name: "Select", exact: true }).isVisible(), false, "Needs You: the Select button is for phones");

  // A plain click on the title still opens the drawer.
  await card(page, na, fa).getByRole("button", { name: "flagged in repo A" }).click();
  await page.locator("[data-bead-drawer]").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("[data-bead-drawer]").waitFor({ state: "detached" });
  assert.equal(await bar(page).count(), 0, "Needs You: a plain click opens, it does not select");

  // Cmd/Ctrl-click on the title ticks instead of opening; so does the id, in the other repo.
  await card(page, na, fa).getByRole("button", { name: "flagged in repo A" }).dispatchEvent("click", { ctrlKey: true, bubbles: true });
  await bar(page).waitFor();
  assert.equal(await page.locator("[data-bead-drawer]").count(), 0, "Needs You: Cmd/Ctrl-click does not open the drawer");
  await card(page, nb, fb).getByRole("button", { name: fb, exact: true }).click({ modifiers: ["Meta"] });
  await bar(page).getByText("2 selected").waitFor();
  // Select all counts every visible card (flagged A, flagged B, the gate).
  await bar(page).getByRole("button", { name: "Select all 3" }).waitFor();
  // A form control on a card still works while selecting: typing in the answer box does not tick.
  await card(page, nb, fb).getByRole("textbox").click();
  await card(page, nb, fb).getByRole("textbox").fill("a note");
  await bar(page).getByText("2 selected").waitFor();
  assert.equal(await box(page, fb).isChecked(), true);
  // A repo folded under its heading hides its cards, so Select all and the count leave them out.
  const repoB = await section(page, nb).getAttribute("aria-label"); // the section is named after the repo
  await page.getByRole("button", { name: `Collapse ${repoB}`, exact: true }).click();
  await bar(page).getByText("1 selected").waitFor();
  await bar(page).getByRole("button", { name: "Select all 2" }).waitFor();
  await page.getByRole("button", { name: `Expand ${repoB}`, exact: true }).click();
  await bar(page).getByText("2 selected").waitFor(); // fb is still ticked
  // The gate is tickable by a plain click now that selecting.
  await card(page, na, gate).getByRole("button", { name: "Approve the release" }).click();
  await bar(page).getByText("3 selected").waitFor();
  assert.equal(await page.locator("[data-bead-drawer]").count(), 0, "Needs You: ticking a gate does not open it");
  await shot(page, "needs-you-desktop");

  await bar(page).getByRole("button", { name: "Bulk edit" }).click();
  await dialog(page).waitFor();
  const statuses = await dialog(page).getByLabel("Status").locator("option").allTextContents();
  assert.ok(!statuses.some((s) => /closed/i.test(s)), `Needs You: Closed is not offered while a gate is ticked (${statuses.join(", ")})`);
  await dialog(page).getByText(/Approval gates are approved on their own card/).waitFor();
  await shot(page, "needs-you-dialog-gate");
  await dialog(page).getByLabel("Priority").selectOption("0");
  await dialog(page).getByRole("button", { name: /^Update 3 beads/ }).click();
  await dialog(page).waitFor({ state: "detached" });
  await waitFor("Needs You: every ticked bead is P0, in both repos", () => [na.show(fa), na.show(gate), nb.show(fb)].every((b) => b.priority === 0));
  assert.equal(na.show(target).priority, 1, "Needs You: an unticked bead keeps its priority");
  assert.notEqual(na.show(gate).status, "closed", "Needs You: the gate was not approved by the edit");
  assert.equal(await bar(page).count(), 0, "Needs You: the selection is cleared after a successful edit");

  // Without a gate ticked, Closed is offered (it is only the gates that are withheld).
  await card(page, na, fa).getByRole("button", { name: "flagged in repo A" }).click({ modifiers: ["Meta"] });
  await bar(page).getByText("1 selected").waitFor();
  await bar(page).getByRole("button", { name: "Bulk edit" }).click();
  await dialog(page).waitFor();
  const statusesNoGate = await dialog(page).getByLabel("Status").locator("option").allTextContents();
  assert.ok(statusesNoGate.some((s) => /closed/i.test(s)), "Needs You: Closed is offered when no gate is ticked");
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await dialog(page).waitFor({ state: "detached" });
  await bar(page).getByRole("button", { name: "Clear" }).click();
  await bar(page).waitFor({ state: "detached" });
  await page.close();

  // Phone.
  page = await open(phone, `${base}/needs-you`, needsReady);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await bar(page).waitFor();
  await tapTarget(page, fa, "Needs You (phone)");
  await tapTarget(page, gate, "Needs You (phone)");
  await card(page, na, fa).getByRole("button", { name: "flagged in repo A" }).tap();
  await card(page, nb, fb).getByRole("button", { name: "flagged in repo B" }).tap();
  await bar(page).getByText("2 selected").waitFor();
  assert.equal(await page.locator("[data-bead-drawer]").count(), 0, "Needs You (phone): tapping in Select mode does not open the drawer");
  await noSideways(page, "Needs You (phone)");
  await shot(page, "needs-you-phone");
  await bar(page).getByRole("button", { name: "Bulk edit" }).tap();
  await dialog(page).waitFor();
  await dialog(page).getByLabel("Priority").selectOption("3");
  await dialog(page).getByRole("button", { name: /^Update 2 beads/ }).tap();
  await dialog(page).waitFor({ state: "detached" });
  await waitFor("Needs You (phone): both tapped beads are P3", () => na.show(fa).priority === 3 && nb.show(fb).priority === 3);
  assert.equal(na.show(gate).priority, 0, "Needs You (phone): an untapped gate keeps its priority");
  await page.close();

  // Phone layout in Select mode at the three widths the layout suite uses (CLAUDE.md, Phone layout):
  // nothing past the right edge, no text under 14px, no field under 16px, no target under 44px.
  const problems = [];
  for (const width of [360, 390, 430]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true });
    for (const [what, url, ready] of [
      ["Epics", epicsUrl, `[data-keyboard-bead-id="${epic}"]`],
      ["Needs You", `${base}/needs-you`, needsReady],
    ]) {
      const p = await open(context, url, ready);
      if (what === "Epics") await p.locator(`[data-epic-id="${epic}"] button[aria-hidden="true"]`).click(); // show the children's rows too
      await p.getByRole("button", { name: "Select", exact: true }).click();
      await bar(p).waitFor();
      await p.getByRole("checkbox").first().check();
      await p.waitForTimeout(300);
      const a = await p.evaluate(pageAudit);
      const at = `${what} selecting @${width}px`;
      if (a.pageScroll) problems.push(`${at}: page scrolls sideways`);
      if (a.overflow.length) problems.push(`${at}: past the right edge: ${a.overflow.slice(0, 3).join("; ")}`);
      for (const [size, texts] of Object.entries(a.smallText)) problems.push(`${at}: ${texts.length} text node(s) at ${size}px, e.g. "${texts[0]}"`);
      for (const f of a.smallInputs) problems.push(`${at}: field under 16px: ${f}`);
      // The repo-name links in the section headings are 23px on every all-repos page (Agent Queue too); that
      // is not part of bulk edit and is tracked on its own, so they are left out here.
      const small = a.smallTargets.filter((t) => !t.startsWith('a "beadscope-bulkepics-'));
      if (small.length) problems.push(`${at}: targets under 44px: ${small.slice(0, 3).join("; ")}`);
      await p.close();
    }
    await context.close();
  }
  assert.equal(problems.length, 0, `${problems.length} phone-layout problem(s):\n${problems.join("\n")}`);

  assert.deepEqual(errors, [], "no page errors");
  console.log("PASS bulk edit epics and needs you: Cmd/Ctrl-click and phone Select tick rows (epics, children, orphans) and cards across repos; only ticked beads change; gates are never closed from here");
} finally {
  await browser?.close();
  for (const repo of repos) {
    if (repo.id) await fetch(`${base}/api/projects/${repo.id}`, { method: "DELETE" });
    fs.rmSync(repo.dir, { recursive: true, force: true });
  }
}
