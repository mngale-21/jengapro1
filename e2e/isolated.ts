import { test as base, expect, type Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";

export { expect };
const accounts = JSON.parse(readFileSync(".local/test-demo.json", "utf8"));
export async function loginAs(page: Page, name: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  const email = name + "@jenga.test";
  await page.locator("input[name=email]").fill(email);
  await page.locator("input[name=password]").fill(accounts[email]);
  const response = page.waitForResponse((r) => r.url().endsWith("/auth/login"));
  await page.locator("button[type=submit]").click();
  expect((await response).status()).toBe(200);
  await expect(page).toHaveURL(name === "platform" ? /\/platform$/ : /\/app\/dashboard$/);
}

// Pass each browser request through the actual Express application in test mode.
export const test = base.extend({
  page: async ({ page }, use) => {
    const proc = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        [
          "import {app} from './src/app.ts';",
          "import {testing,databaseUrl} from './src/env.ts';",
          "if(!testing||new URL(databaseUrl()).pathname!='/jengapro_test')throw Error('Test database required');",
          "const server=app.listen(0,'127.0.0.1',()=>process.send(server.address().port));",
          "process.on('disconnect',()=>server.close(()=>process.exit(0)));",
        ].join("\n"),
      ],
      {
        cwd: "apps/api",
        env: { ...process.env, NODE_ENV: "test", STORAGE_DRIVER: "local" },
        windowsHide: true,
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      },
    );
    try {
      const [port] = await Promise.race([
        once(proc, "message"),
        once(proc, "exit").then(() => {
          throw Error("Test API exited before startup");
        }),
      ]);
      expect(port).toBeGreaterThan(0);
      page.setDefaultTimeout(30000);
      await page.route("**/api/v1/**", async (route) => {
        const url = new URL(route.request().url());
        const response = await route.fetch({ url: "http://127.0.0.1:" + port + url.pathname + url.search });
        await route.fulfill({ response });
      });
      await use(page);
    } finally {
      if (proc.connected) proc.disconnect();
    }
  },
});
