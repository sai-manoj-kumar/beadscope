// Isolated writable server only. Uses a throwaway bd repo; skips when bd is not installed.
// The bead drawer has a "Change type" button that opens a chooser listing every type with the current
// one marked (a menu on desktop, a bottom sheet on a phone). Picking one runs `bd update -t`; the Epics
// view lists a bead changed to epic; changing an epic that has children asks first (Cancel changes
// nothing, confirming changes the type and the children keep their parent); other changes do not ask.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const base = process.env.BEADSCOPE_TEST_URL;
assert.ok(base, "Set BEADSCOPE_TEST_URL to an isolated app server");
try {
  execFileSync("bd", ["--version"], { stdio: "ignore" });
} catch {
  console.log("SKIP change type: bd is not installed");
  process.exit(0);
}

const json = { "Content-Type": "application/json" };
const TYPES = ["Task", "Feature", "Bug", "Chore", "Epic", "Decision", "Spike", "Story", "Milestone"];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beadscope-type-"));
const env = { ...process.env };
delete env.BEADS_ACTOR;
const bd = (args) => execFileSync("bd", args, { cwd: dir, env, encoding: "utf8" });
const show = (id) => {
  const shown = JSON.parse(bd(["show", id, "--json"]));
  return Array.isArray(shown) ? shown[0] : (shown.data ?? shown);
};
const typeOf = (id) => show(id).issue_type;
const parentOf = (id) => {
  const edge = (show(id).dependencies ?? []).find((d) => (d.type ?? d.dependency_type) === "parent-child");
  return edge?.id ?? edge?.depends_on_id;
};
const waitType = async (id, type) => {
  for (let i = 0; i < 40; i++) {
    if (typeOf(id) === type) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.equal(typeOf(id), type, `${id} never became ${type}`);
};
const post = async (projectId, body) => {
  const res = await fetch(`${base}/api/p/${projectId}/beads`, { method: "POST", headers: json, body: JSON.stringify(body) });
  assert.equal(res.status, 201);
  return (await res.json()).id;
};

let projectId;
let browser;
try {
  execFileSync("git", ["init", "-q"], { cwd: dir });
  bd(["init", "--prefix", "ct"]);
  const added = await fetch(`${base}/api/projects`, { method: "POST", headers: json, body: JSON.stringify({ path: dir }) });
  assert.equal(added.status, 201);
  projectId = (await added.json()).id;

  const plain = await post(projectId, { title: "plain task", issue_type: "task" });
  const bug = await post(projectId, { title: "a bug", issue_type: "bug" });
  const epic = await post(projectId, { title: "parent epic", issue_type: "epic" });
  const child = await post(projectId, { title: "child of the epic", issue_type: "task", parent: epic });
  const epic2 = await post(projectId, { title: "second epic", issue_type: "epic" });
  await post(projectId, { title: "child of the second epic", parent: epic2 });
  const phoneBead = await post(projectId, { title: "phone bead", issue_type: "task" });

  browser = await chromium.launch({ executablePath: process.env.BEADSCOPE_BROWSER_EXECUTABLE || undefined });
  const errors = [];
  const shots = process.env.CHANGE_TYPE_SCREENSHOT_DIR;
  const open = async (context, id, view = "board") => {
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${base}/p/${projectId}?view=${view}&bead=${id}`);
    await page.getByRole("button", { name: "Change type", exact: true }).waitFor();
    return page;
  };

  const desktop = await browser.newContext({ viewport: { width: 1400, height: 900 } });

  // The chooser lists every type, marks the current one, and picking one changes the bead.
  let page = await open(desktop, plain);
  await page.getByRole("button", { name: "Change type", exact: true }).click();
  const items = page.getByRole("menuitem");
  await items.first().waitFor();
  assert.deepEqual(await items.allInnerTexts(), TYPES, "every type is listed");
  assert.equal(await page.locator('[role=menuitem][aria-current="true"]').innerText(), "Task", "the current type is marked");
  if (shots) {
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shots}/change-type-desktop.png` });
  }
  await page.getByRole("menuitem", { name: "Epic" }).click();
  await waitType(plain, "epic");
  assert.equal(await page.getByRole("dialog").filter({ hasText: /Change \S+ to / }).count(), 0, "a bead without children changes with no question");

  // The Epics view lists the bead now that it is an epic.
  await page.goto(`${base}/p/${projectId}?view=epics`);
  await page.getByText("plain task").first().waitFor();
  await page.close();

  // A change between two other types needs no confirmation.
  page = await open(desktop, bug);
  await page.getByRole("button", { name: "Change type", exact: true }).click();
  await page.getByRole("menuitem", { name: "Chore" }).click();
  await waitType(bug, "chore");
  await page.close();

  // An epic with children asks first: Cancel changes nothing; confirming changes it and keeps the children's parent.
  page = await open(desktop, epic);
  await page.getByRole("button", { name: "Change type", exact: true }).click();
  await page.getByRole("menuitem", { name: "Task" }).click();
  const confirm = page.getByRole("dialog").filter({ hasText: `Change ${epic} to task?` });
  await confirm.waitFor();
  assert.match(await confirm.innerText(), /leave the Epics view/, "the dialog says the bead leaves the Epics view");
  assert.match(await confirm.innerText(), /keeps its parent link/, "and that the child keeps its parent");
  if (shots) {
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shots}/change-type-confirm-desktop.png` });
  }
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await confirm.waitFor({ state: "detached" });
  await page.waitForTimeout(800);
  assert.equal(typeOf(epic), "epic", "Cancel leaves the type alone");
  assert.equal(await page.locator("[data-bead-drawer]").count(), 1, "Cancel keeps the drawer open");
  await page.getByRole("button", { name: "Change type", exact: true }).click();
  await page.getByRole("menuitem", { name: "Task" }).click();
  await confirm.waitFor();
  await confirm.getByRole("button", { name: "Change to task" }).click();
  await waitType(epic, "task");
  assert.equal(parentOf(child), epic, "the child keeps its parent");
  await page.close();

  // The Epics view still lists "second epic" but no longer "parent epic".
  page = await desktop.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(`${base}/p/${projectId}?view=epics`);
  await page.locator(`[data-epic-id="${epic2}"]`).waitFor();
  assert.equal(await page.locator(`[data-epic-id="${epic}"]`).count(), 0, "the bead that is no longer an epic left the Epics view");
  await page.close();

  // Picking the current type (Epic, on an epic with children) asks nothing and changes nothing.
  page = await open(desktop, epic2);
  await page.getByRole("button", { name: "Change type", exact: true }).click();
  await page.getByRole("menuitem", { name: "Epic" }).click();
  await page.waitForTimeout(600);
  assert.equal(await page.getByRole("dialog").filter({ hasText: /Change \S+ to / }).count(), 0, "picking the current type asks nothing");
  assert.equal(typeOf(epic2), "epic");
  await page.close();

  // Phone: the button and the rows are 44px targets, and the chooser is a bottom sheet.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  page = await open(phone, phoneBead);
  const button = page.getByRole("button", { name: "Change type", exact: true });
  const box = await button.boundingBox();
  assert.ok(box && box.width >= 44 && box.height >= 44, `Change type is at least 44px on a phone (${box?.width}x${box?.height})`);
  await button.click();
  const sheet = page.locator('[data-slot="sheet-content"][data-side="bottom"]');
  await sheet.waitFor();
  await page.waitForTimeout(500);
  // Escape closes the chooser only; the drawer stays.
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  assert.equal(await page.locator("[data-bead-drawer]").count(), 1, "Escape closes the chooser, not the drawer");
  await button.click();
  await sheet.waitFor();
  await page.waitForTimeout(500);
  const rows = sheet.getByRole("button");
  assert.equal(await rows.count(), TYPES.length, "every type is listed");
  for (const row of await rows.all()) {
    const rb = await row.boundingBox();
    assert.ok(rb && rb.height >= 44, `each type row is at least 44px tall (${rb?.height})`);
  }
  assert.equal(await sheet.locator('[aria-pressed="true"]').innerText(), "Task", "the current type is marked");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "nothing sticks out sideways");
  if (shots) await page.screenshot({ path: `${shots}/change-type-phone.png` });
  await sheet.getByRole("button", { name: "Milestone" }).click();
  await waitType(phoneBead, "milestone");
  await page.close();

  assert.deepEqual(errors, [], "no page errors");
  console.log("PASS change type: the drawer's Change type button lists every type, applies the pick, asks before an epic with children leaves the Epics view");
} finally {
  await browser?.close();
  if (projectId) await fetch(`${base}/api/projects/${projectId}`, { method: "DELETE" });
  fs.rmSync(dir, { recursive: true, force: true });
}
