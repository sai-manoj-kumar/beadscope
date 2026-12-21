import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";

const base = process.env.BEADSCOPE_TEST_URL;
assert.ok(base, "BEADSCOPE_TEST_URL is required");
const browser = await chromium.launch({ executablePath: process.env.BEADSCOPE_BROWSER_EXECUTABLE || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  let groups = [{ id: "work", name: "Work" }];
  let assigned = "work";
  const projects = [{ id: "alpha", name: "Alpha", path: "/tmp/alpha", hasBeads: true, groupId: assigned }];
  await page.route("**/api/projects", (route) => route.fulfill({ json: { projects: projects.map((p) => ({ ...p, groupId: assigned })), groups, demoHidden: true } }));
  await page.route("**/api/config", async (route) => {
    if (route.request().method() === "PUT") {
      groups = (await route.request().postDataJSON()).projectGroups;
      return route.fulfill({ json: { projectGroups: groups } });
    }
    return route.fulfill({ json: { projectGroups: groups } });
  });
  await page.route("**/api/projects/alpha", async (route) => {
    assigned = (await route.request().postDataJSON()).groupId;
    return route.fulfill({ json: { ...projects[0], groupId: assigned } });
  });
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
  await page.getByRole("region", { name: "Work group" }).waitFor();
  const groupSelect = page.getByRole("combobox", { name: "Group for Alpha" });
  await groupSelect.selectOption("");
  await page.waitForFunction(() => true);
  assert.equal(assigned, null, "project can be moved to Ungrouped");
  await page.getByRole("button", { name: "Groups" }).click();
  await page.getByRole("textbox", { name: "New group name" }).fill("Personal");
  const save = page.waitForResponse((response) => response.url().endsWith("/api/config") && response.request().method() === "PUT");
  await page.getByRole("button", { name: "Create group" }).click();
  await save;
  assert.equal(groups.length, 2, "named group is saved");
  await page.getByRole("region", { name: "Personal group" }).waitFor();
  fs.mkdirSync(".playwright-mcp", { recursive: true });
  await page.screenshot({ path: ".playwright-mcp/project-groups.png", fullPage: true });
  await page.getByRole("button", { name: "Delete Work" }).click();
  assert.equal(groups.some((g) => g.id === "work"), false, "group can be deleted");
  console.log("project groups: create, move, and delete work");
} finally {
  await browser.close();
}
