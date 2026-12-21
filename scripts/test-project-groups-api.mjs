import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = process.env.BEADSCOPE_TEST_URL;
assert.ok(base, "BEADSCOPE_TEST_URL is required");
const headers = { "content-type": "application/json" };
const request = async (route, method = "GET", body) => fetch(`${base}${route}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const root = fs.mkdtempSync(path.join(os.tmpdir(), "beadscope-groups-"));
fs.mkdirSync(path.join(root, ".beads"));
fs.writeFileSync(path.join(root, ".beads", "config.yaml"), "{}");
let projectId;
try {
  let response = await request("/api/config", "PUT", { projectGroups: [{ id: "work", name: "Work" }] });
  assert.equal(response.status, 200, "groups can be saved in app config");
  response = await request("/api/projects", "POST", { path: root });
  assert.equal(response.status, 201, "throwaway project is registered");
  projectId = (await response.json()).id;

  response = await request(`/api/projects/${projectId}`, "PATCH", { groupId: "work" });
  assert.equal((await response.json()).groupId, "work", "project can be assigned to a group");
  response = await request("/api/projects");
  let listing = await response.json();
  assert.deepEqual(listing.groups, [{ id: "work", name: "Work" }]);
  assert.equal(listing.projects.find((p) => p.id === projectId).groupId, "work");

  response = await request("/api/config", "PUT", { projectGroups: [] });
  assert.equal(response.status, 200, "group can be deleted");
  listing = await (await request("/api/projects")).json();
  assert.equal(listing.projects.find((p) => p.id === projectId).groupId, undefined, "deleting a group leaves projects ungrouped");
  console.log("project groups API: persist, assign, and clear on delete");
} finally {
  if (projectId) await request(`/api/projects/${projectId}`, "DELETE");
  await request("/api/config", "PUT", { projectGroups: [] });
  fs.rmSync(root, { recursive: true, force: true });
}
