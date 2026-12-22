// Optional integration test. No Wrangler bindings, external mail or real accounts.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { resolve, extname, sep } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export async function check(browser, dir) {
  const { default: worker } = await import(pathToFileURL(resolve(dir, "src/worker.mjs")).href);
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(resolve(dir, "schema.sql"), "utf8"));
  const DB = {
    prepare(sql) {
      const s = sqlite.prepare(sql);
      let args = [];
      return {
        bind(...params) {
          args = params;
          return this;
        },
        first: () => s.get(...args),
        run: () => ({ success: true, meta: s.run(...args) }),
        all: () => ({ results: s.all(...args) }),
      };
    },
    batch: (queries) => queries.map((q) => q.all()),
  };
  const env = {
    DB,
    ADMIN_PASSWORD: randomUUID(),
    RESEND_API_KEY: "stub",
    NOTIFY_FROM: "sender@example.test",
    NOTIFY_TO: "inbox@example.test",
  };
  const pending = [];
  const ctx = { waitUntil: (task) => pending.push(task) };
  const base = "http://127.0.0.1:8787";
  const demo = "http://127.0.0.1:4173/";
  const context = await browser.newContext();
  context.setDefaultTimeout(8000);
  const realFetch = globalThis.fetch;
  let notification;
  globalThis.fetch = async (url, request) => {
    assert.equal(url, "https://api.resend.com/emails");
    notification = JSON.parse(request.body);
    return new Response(null, { status: 503 });
  };
  try {
    const errors = [];
    context.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
    await context.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin === new URL(demo).origin) return route.continue();
      if (url.origin !== base) return route.abort();
      if (url.pathname.startsWith("/api/")) {
        const result = await worker.fetch(
          new Request(url, {
            method: req.method(),
            headers: await req.allHeaders(),
            body: req.postDataBuffer(),
          }),
          env,
          ctx,
        );
        return route.fulfill({
          status: result.status,
          headers: Object.fromEntries(result.headers),
          body: await result.text(),
        });
      }
      const root = resolve(dir, "public");
      const file = resolve(root, "." + (url.pathname === "/" ? "/index.html" : url.pathname));
      if (!file.startsWith(root + sep) || ![".html", ".js", ".css", ".jpg", ".svg"].includes(extname(file)))
        return route.abort();
      return route.fulfill({ path: file });
    });
    const admin = await context.newPage();
    await admin.goto(base + "/admin.html");
    await admin.locator("#password").fill(env.ADMIN_PASSWORD);
    await admin.locator("#loginForm button").first().click();
    const row = admin.locator("#projectList .row").filter({ hasText: "JengaPro" });
    await row.getByText("Edit", { exact: true }).click();
    await admin.locator("[name=demoURL]").fill(demo);
    await admin.locator("[name=demoEnabled]").check();
    await admin.locator("[name=loginURL]").fill("http://localhost:3000/login");
    await admin.locator("[name=loginEnabled]").check();
    await admin.getByText("Apply project changes").click();
    await admin.locator("#saveAll").click();
    await admin.locator("#dirty").filter({ hasText: "Saved" }).waitFor();
    const page = await context.newPage();
    await page.goto(base);
    const project = page.locator("#project-grid article").filter({ hasText: "JengaPro" });
    await project.getByText("View Details").click();
    await page.locator("#close").click();
    assert.equal(await project.getByText("Client Login").getAttribute("href"), "http://localhost:3000/login");
    const opened = context.waitForEvent("page");
    await project.getByText("Live Demo").click();
    const tab = await opened;
    await tab.getByText("Reset Demo").click();
    await tab.getByText("I'm Interested").click();
    await tab.waitForFunction(() => document.querySelector("#product")?.value === "jengapro");
    for (const [name, value] of Object.entries({
      name: "Test User",
      company: "Example",
      phone: "+255700000000",
      email: "sample@example.test",
      message: "Please send information",
    }))
      await tab.locator("#" + name).fill(value);
    await tab.locator("[name=consent]").check();
    await tab.locator("#submit-label").click();
    await tab.locator("#receipt").waitFor({ state: "visible" });
    await Promise.all(pending);
    assert.ok(notification.subject.includes("JengaPro"));
    await admin.locator("#refreshInbox").click();
    await admin.getByText("Email: failed", { exact: false }).waitFor();
    await admin.locator("#enquiries textarea").fill("Private follow-up");
    await admin.locator("#enquiries input").check();
    await admin.getByText("Save follow-up").click();
    await admin.getByText("Follow-up saved.").waitFor();
    const record = JSON.parse(sqlite.prepare("select payload from enquiries").get().payload);
    assert.equal(record.contacted, true);
    assert.equal(record.notes, "Private follow-up");
    const publicData = await worker.fetch(new Request(base + "/api/portfolio"), env, ctx);
    assert.ok(!(await publicData.text()).includes("Private follow-up"));
    assert.equal((await worker.fetch(new Request(base + "/api/admin/inbox"), env, ctx)).status, 401);
    assert.deepEqual(errors, []);
    console.log(
      "PASS portfolio admin, project links, demo, selected product, inbox, provider failure, private notes, unauthorized access.",
    );
  } finally {
    globalThis.fetch = realFetch;
    sqlite.close();
    await context.close();
  }
}
