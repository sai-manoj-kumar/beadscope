// Needs You across every repo (bead bui-ih7.4): /needs-you gathers the human-flagged beads and ready
// human gates of all registered projects, groups them by repo, filters by repo, and acts on the
// right project. Bead bui-ih7.7 adds live updates over each repo's change stream and a single
// selection ring across repos. Isolated demo server only; all project requests are intercepted, nothing is written.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.BEADSCOPE_TEST_URL;
assert.ok(base, "Set BEADSCOPE_TEST_URL to an isolated app server");

const bead = (id, title, extra = {}) => ({
  id,
  title,
  status: "open",
  issue_type: "task",
  priority: 2,
  labels: [],
  dependencies: [],
  created_at: "2026-09-01T00:00:00Z",
  updated_at: "2026-09-01T00:00:00Z",
  ...extra,
});

const data = {
  alpha: [
    bead("al-1", "Alpha question", { labels: ["human"] }),
    bead("al-gate", "Approve alpha release", { issue_type: "gate", await_type: "human" }),
    bead("al-plain", "Alpha plain work"),
    bead("al-done", "Alpha answered", { labels: ["human"], status: "closed" }),
  ],
  beta: [bead("be-1", "Beta question", { labels: ["human"] })],
  gamma: [bead("ga-plain", "Gamma plain work")],
};
const projects = [
  { id: "alpha", name: "Alpha Repo", path: "/tmp/alpha", hasBeads: true },
  { id: "beta", name: "Beta Repo", path: "/tmp/beta", hasBeads: true },
  { id: "gamma", name: "Gamma Repo", path: "/tmp/gamma", hasBeads: true },
  // Registered but unreadable: its request fails. It must not hide the other repos.
  { id: "delta", name: "Delta Repo", path: "/tmp/delta", hasBeads: true },
  // Folder that lost its .beads: left out of the page and the filter.
  { id: "eps", name: "Eps Repo", path: "/tmp/eps", hasBeads: false },
];
const allProjects = projects.filter((p) => p.hasBeads);
const posts = [];
let readOnly = true;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

  // Stand-in for EventSource: remembers every stream the page opens so the test can send a change.
  await page.addInitScript(() => {
    window.__streams = [];
    window.EventSource = class {
      constructor(url) {
        this.url = url;
        this.closed = false;
        this.listeners = {};
        window.__streams.push(this);
      }
      addEventListener(type, fn) {
        (this.listeners[type] ??= []).push(fn);
      }
      close() {
        this.closed = true;
      }
    };
  });
  const sendChange = (repo) =>
    page.evaluate((r) => {
      for (const es of window.__streams) {
        if (!es.closed && es.url === `/api/p/${r}/beads/stream`) (es.listeners.change ?? []).forEach((fn) => fn(new Event("change")));
      }
    }, repo);

  await page.route("**/api/viewer-mode", (route) => route.fulfill({ json: { readOnly } }));
  await page.route("**/api/projects", (route) => route.fulfill({ json: { projects } }));
  await page.route(/\/api\/p\/(alpha|beta|gamma|delta|eps|demo)\//, async (route) => {
    const url = new URL(route.request().url());
    const [, , , id, ...rest] = url.pathname.split("/");
    if (url.pathname.endsWith("/beads/stream")) return route.abort();
    assert.notEqual(id, "eps", "a repo without .beads is never requested");
    if (id === "delta") return route.fulfill({ status: 500, json: { error: "bd unavailable" } });
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      posts.push({ project: id, path: url.pathname, body });
      // Apply the write so the refetch drops the card.
      const target = decodeURIComponent(url.pathname.split("/")[5]);
      data[id] = data[id].map((b) =>
        b.id !== target ? b : body.action === "dismiss" ? { ...b, labels: [] } : { ...b, status: body.status },
      );
      return route.fulfill({ json: data[id].find((b) => b.id === target) });
    }
    if (rest.join("/") === "beads") {
      return route.fulfill({
        json: { beads: data[id], meta: { kind: "bd", humanActor: "reviewer", humanAllowlist: ["reviewer"], pollIntervalMs: 300000 } },
      });
    }
    return route.fulfill({ json: {} });
  });

  const heading = (name) => page.getByRole("heading", { name, exact: true });
  const cardIds = () =>
    page.locator("[data-keyboard-bead-id]").evaluateAll((els) => els.map((e) => e.getAttribute("data-keyboard-bead-id")));

  await page.goto(`${base}/needs-you`);
  await heading("Needs You").first().waitFor();
  await page.locator("[data-repo-section]").first().waitFor();
  await page.getByText(/Couldn’t read Delta Repo/).waitFor();

  // All repos: flagged beads and ready gates from every repo that has any; repos with none are left out.
  assert.deepEqual((await cardIds()).sort(), ["al-1", "al-gate", "be-1"]);
  assert.equal(await page.locator('[data-repo-section="gamma"]').count(), 0, "a repo with nothing waiting has no section");
  assert.equal(await page.locator("[data-repo-section]").count(), 2);
  await page.getByRole("heading", { name: /^Alpha Repo/ }).waitFor();
  await page.getByRole("heading", { name: /^Beta Repo/ }).waitFor();
  await page.getByText("3 waiting on you · all repos").waitFor();

  const alphaCollapse = page.getByRole("button", { name: "Collapse Alpha Repo" });
  assert.equal(await alphaCollapse.getAttribute("aria-expanded"), "true", "repos start expanded");
  await alphaCollapse.click();
  assert.equal(await page.locator('[data-keyboard-bead-id="al-1"]').isVisible(), false, "collapsing a repo hides its beads");
  assert.equal(await page.locator('[data-keyboard-bead-id="be-1"]').isVisible(), true, "other repos stay expanded");
  await page.getByRole("button", { name: "Expand Alpha Repo" }).click();
  assert.equal(await page.locator('[data-keyboard-bead-id="al-1"]').isVisible(), true, "a repo can be expanded again");

  // Repo filter lists every repo with its count.
  const filter = page.getByLabel("Filter by repo");
  assert.deepEqual(await filter.locator("option").allTextContents(), ["All repos", "Alpha Repo (2)", "Beta Repo (1)", "Gamma Repo", "Delta Repo"]);
  assert.equal(await page.getByText(/Couldn’t read/).count(), 1, "only the repo that failed is reported");

  // Filtering narrows the page and the URL carries it.
  await filter.selectOption("beta");
  assert.deepEqual(await cardIds(), ["be-1"]);
  assert.equal(new URL(page.url()).searchParams.get("repo"), "beta");
  await page.getByText("1 waiting on you · 1 repo").waitFor();
  await filter.selectOption("gamma");
  await page.getByText(/Nothing needs you right now in this repo.*beads assigned to you are listed too/).waitFor();
  assert.equal(await page.getByText(/Couldn’t read/).count(), 0, "a failing repo is not reported while it is filtered out");
  await filter.selectOption("delta");
  await page.getByText(/Couldn’t read Delta Repo/).waitFor();
  await page.getByText(/Nothing waiting in the repos that could be read/).waitFor();
  await filter.selectOption("");
  assert.equal((await cardIds()).length, 3);
  assert.equal(new URL(page.url()).searchParams.has("repo"), false);

  // A link with a repo opens already filtered; an unknown repo falls back to All.
  await page.goto(`${base}/needs-you?repo=alpha`);
  await page.locator("[data-keyboard-bead-id]").first().waitFor();
  assert.deepEqual((await cardIds()).sort(), ["al-1", "al-gate"]);
  await page.goto(`${base}/needs-you?repo=nope`);
  await page.locator("[data-keyboard-bead-id]").first().waitFor();
  assert.equal((await cardIds()).length, 3);

  // Read-only viewers cannot act.
  assert.equal(await page.getByRole("button", { name: "Dismiss", exact: true }).first().isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "Approve", exact: true }).isDisabled(), true);
  assert.equal(await page.getByRole("textbox").first().isDisabled(), true);

  // Acting hits the card's own project, not the first or the filtered one.
  readOnly = false;
  await page.reload();
  await page.locator("[data-keyboard-bead-id]").first().waitFor();
  await page.locator('[data-keyboard-bead-id="be-1"]').getByRole("button", { name: "Dismiss", exact: true }).click();
  await page.locator('[data-keyboard-bead-id="al-gate"]').getByRole("button", { name: "Approve", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('[data-keyboard-bead-id="be-1"]') && !document.querySelector('[data-keyboard-bead-id="al-gate"]'));
  assert.deepEqual(await cardIds(), ["al-1"], "answered cards leave the page after the refetch");
  assert.equal(posts.length, 2, "one write per action");
  assert.deepEqual(
    { project: posts[0].project, path: posts[0].path, action: posts[0].body.action },
    { project: "beta", path: "/api/p/beta/beads/be-1/human", action: "dismiss" },
  );
  assert.deepEqual(
    { project: posts[1].project, status: posts[1].body.status },
    { project: "alpha", status: "closed" },
    "approving a gate closes it in its own repo",
  );

  // Live (bui-ih7.7): a flag raised in a repo shows up when its stream signals a change, without
  // waiting for the (here five-minute) poll.
  assert.deepEqual(
    await page.evaluate(() => window.__streams.filter((es) => !es.closed).map((es) => es.url).sort()),
    ["alpha", "beta", "delta", "gamma"].map((r) => `/api/p/${r}/beads/stream`),
    "every repo on the page is streamed",
  );
  data.beta = [...data.beta, bead("be-3", "Beta new flag", { labels: ["human"] })];
  await page.waitForTimeout(500);
  assert.deepEqual(await cardIds(), ["al-1"], "nothing changes before the stream signals");
  await sendChange("beta");
  await page.locator('[data-keyboard-bead-id="be-3"]').waitFor();
  assert.deepEqual((await cardIds()).sort(), ["al-1", "be-3"]);

  // One selection ring across repos: focusing a card in another repo moves it.
  await page.locator('[data-keyboard-bead-id="al-1"]').focus();
  await page.locator('[data-keyboard-bead-id="be-3"]').focus();
  assert.deepEqual(
    await page.locator('[aria-current="true"][data-keyboard-bead-id]').evaluateAll((els) => els.map((e) => e.getAttribute("data-keyboard-bead-id"))),
    ["be-3"],
    "only the last-focused card is selected, even across repos",
  );
  // Filtering to one repo stops streaming the others.
  await page.getByLabel("Filter by repo").selectOption("alpha");
  await page.waitForFunction(() => window.__streams.filter((es) => !es.closed).length === 1);

  // Opening a bead shows its drawer over the page, without leaving it (bui-ih7.17.2).
  await page.locator('[data-keyboard-bead-id="al-1"]').getByRole("button", { name: "al-1", exact: true }).click();
  await page.locator("[data-bead-drawer]").waitFor();
  assert.equal(new URL(page.url()).pathname, "/needs-you", "the page stays on Needs You");
  await page.keyboard.press("Escape");
  await page.locator("[data-bead-drawer]").waitFor({ state: "detached" });

  // Entry points: the launcher and a project's sidebar both link here.
  // Badge (bui-ih7.8): the Needs You links carry the total across all repos. Alpha has al-1, beta
  // has be-3 (be-1 was dismissed, the alpha gate approved), the unreadable repo counts as zero.
  // The built-in Demo project is always listed and has flagged sample beads; it is not counted.
  data.demo = [bead("demo-1", "Demo question", { labels: ["human"] })];
  projects.push({ id: "demo", name: "Demo", path: null, hasBeads: true });
  const badge = (scope) => scope.locator("[data-needs-you-total]");
  await page.goto(`${base}/`);
  const launcherLink = page.getByRole("link", { name: /^Needs You/ });
  await badge(launcherLink).waitFor();
  assert.equal(await badge(launcherLink).textContent(), "2", "the launcher badge counts every repo");
  assert.equal(await launcherLink.getAttribute("href"), "/needs-you");
  assert.match(await launcherLink.textContent(), /2 waiting/, "screen readers get the number in words");

  // The project sidebar shows the same total on its all-repos link (not the project's own count).
  await page.goto(`${base}/p/gamma`);
  const sidebarLink = page.locator('aside a[href="/needs-you"]');
  await badge(sidebarLink).waitFor();
  assert.equal(await badge(sidebarLink).textContent(), "2", "the sidebar badge is the all-repos total");

  // The page agrees with the badge (bui-ih7.9): Demo is left out of the list, the filter and the
  // count while real repos exist, and its sample beads are not even requested.
  const demoRequests = [];
  page.on("request", (r) => /\/api\/p\/demo\//.test(r.url()) && demoRequests.push(r.url()));
  await page.goto(`${base}/needs-you`);
  await page.locator("[data-keyboard-bead-id]").first().waitFor();
  await page.getByText("2 waiting on you · all repos").waitFor();
  assert.deepEqual((await cardIds()).sort(), ["al-1", "be-3"], "Demo's sample bead is not listed");
  assert.equal(await page.locator('[data-repo-section="demo"]').count(), 0);
  assert.deepEqual(
    await page.getByLabel("Filter by repo").locator("option").allTextContents(),
    ["All repos", "Alpha Repo (1)", "Beta Repo (1)", "Gamma Repo", "Delta Repo"],
    "Demo is not in the filter",
  );
  assert.deepEqual(demoRequests, [], "Demo's beads are not fetched for the all-repos views");

  // No badge when nothing is waiting anywhere.
  data.alpha = data.alpha.map((b) => ({ ...b, labels: [] }));
  data.beta = data.beta.map((b) => ({ ...b, labels: [] }));
  await page.goto(`${base}/`);
  await page.getByRole("link", { name: /^Needs You/ }).waitFor();
  await page.waitForLoadState("networkidle"); // every repo's list has arrived (the poll is five minutes)
  await page.waitForTimeout(300);
  assert.equal(await page.locator("[data-needs-you-total]").count(), 0, "no badge at zero");
  await page.getByRole("link", { name: /^Needs You/ }).click();
  await page.waitForURL(/\/needs-you$/);

  // Demo is the only project (a fresh install): the page shows its sample beads rather than nothing.
  projects.splice(0, projects.length, { id: "demo", name: "Demo", path: null, hasBeads: true });
  await page.goto(`${base}/needs-you`);
  await page.locator('[data-repo-section="demo"]').waitFor();
  assert.deepEqual(await cardIds(), ["demo-1"]);
  await page.getByText("1 waiting on you · all repos").waitFor();
  const demoLoaded = page.waitForResponse((r) => /\/api\/p\/demo\/beads$/.test(r.url()));
  await page.goto(`${base}/`);
  await page.getByRole("link", { name: /^Needs You/ }).waitFor();
  await demoLoaded;
  await page.waitForTimeout(300);
  assert.equal(await page.locator("[data-needs-you-total]").count(), 0, "the badge skips Demo's flagged sample bead");

  // A repo whose list keeps failing is asked again once a minute on the all-repos page (bui-ih7.9),
  // not every five seconds; the project view still polls it at the usual pace. Time is faked
  // (page.clock) so a minute costs nothing; every other repo's poll is five minutes, so the only
  // list requests in these windows come from the failing repo.
  projects.splice(0, projects.length, ...allProjects);
  const failingPoll = async (path, attempts) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const p = await context.newPage();
      p.setDefaultTimeout(8000);
      await p.clock.install();
      await p.route("**/api/viewer-mode", (route) => route.fulfill({ json: { readOnly: true } }));
      await p.route("**/api/projects", (route) => route.fulfill({ json: { projects } }));
      let deltaLists = 0;
      await p.route(/\/api\/p\/(alpha|beta|gamma|delta|eps|demo)\//, (route) => {
        const url = new URL(route.request().url());
        const [, , , id, ...rest] = url.pathname.split("/");
        if (url.pathname.endsWith("/beads/stream")) return route.abort();
        if (rest.join("/") === "beads" && id === "delta") {
          deltaLists += 1;
          return route.fulfill({ status: 500, json: { error: "bd unavailable" } });
        }
        if (rest.join("/") === "beads") {
          return route.fulfill({
            json: { beads: data[id] ?? [], meta: { kind: "bd", humanActor: "reviewer", humanAllowlist: ["reviewer"], pollIntervalMs: 300000 } },
          });
        }
        return route.fulfill({ json: {} });
      });
      await p.goto(`${base}${path}`);
      // Step page time until the first request and all its retries have failed (the retries wait
      // 1s, 2s, 4s of page time), so the polls counted afterwards are the interval ones.
      for (let i = 0; i < 20 && deltaLists < attempts; i++) {
        await p.clock.runFor(1_000);
        await p.waitForLoadState("networkidle");
      }
      const settled = deltaLists;
      assert.equal(settled, attempts, "the failing repo's list was requested, then retried");
      return { p, count: () => deltaLists, settled };
    } catch (error) {
      await context.close();
      throw error;
    }
  };

  {
    const { p, count, settled } = await failingPoll("/needs-you", 2); // one try and one retry
    await p.getByText(/Couldn’t read Delta Repo/).waitFor();
    await p.clock.runFor(30_000);
    await p.waitForLoadState("networkidle");
    assert.equal(count(), settled, "the all-repos page does not re-ask a failing repo within 30s");
    await p.clock.runFor(60_000);
    await p.waitForLoadState("networkidle");
    // One poll is a try plus its one retry (two requests); the next poll is another minute away.
    assert.equal(count(), settled + 2, "the all-repos page re-asks a failing repo once after a minute");
    await p.context().close();
  }
  {
    const { p, count, settled } = await failingPoll("/p/delta", 4); // one try and three retries
    await p.clock.runFor(30_000);
    await p.waitForLoadState("networkidle");
    assert.ok(count() - settled >= 3, `the project view keeps polling a failing repo every ~5s (${count() - settled} requests in 30s)`);
    await p.context().close();
  }

  assert.deepEqual(errors, []);
  console.log("PASS: /needs-you lists every repo's waiting beads and gates, filters by repo, and acts on the right project");
} finally {
  await browser.close();
}
