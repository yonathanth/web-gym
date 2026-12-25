import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const OWNER = { email: "owner@e2e.test", password: "Kettle-Bell-Strong-91" };

function base32(secret: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secret.replace(/[\s=]/g, "").toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  return Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
}

function totp(secret: string, offset = 0) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset));
  const h = createHmac("sha1", base32(secret)).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function call<T = unknown>(page: Page, method: string, path: string, body?: unknown): Promise<T> {
  const res = await page.evaluate(
    async ({ method, path, body }) => {
      const csrf = document.cookie.split("; ").find((c) => c.startsWith("__Host-gym_csrf="))?.split("=")[1] ?? "";
      const r = await fetch(`/api${path}`, { method, headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    { method, path, body },
  );
  if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as T;
}

const problems: string[] = [];

test.describe.serial("a day at the gym", () => {
  let page: Page;
  let secret = "";

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    page.on("console", (m) => {
      if (m.type() === "error" && !/Failed to load resource: the server responded with a status of (401|403|409|423)/.test(m.text())) problems.push(m.text());
    });
    page.on("pageerror", (e) => problems.push(e.message));
  });

  test("owner signs in, changes the password and turns on two-step sign-in", async () => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(OWNER.email);
    await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
    await page.getByLabel("Current password", { exact: true }).fill(OWNER.password);
    await page.getByLabel("New password", { exact: true }).fill("Barbell-Rack-Strong-37");
    await page.getByLabel(/^Confirm/).fill("Barbell-Rack-Strong-37");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
    await page.goto("/account");
    await page.getByRole("button", { name: "Turn on two-step sign-in" }).click();
    await page.getByRole("button", { name: "Set up authenticator app" }).click();
    secret = (await page.locator("code").first().innerText()).replace(/\s/g, "");
    await page.getByLabel("Code").fill(totp(secret));
    await page.getByRole("button", { name: "Turn on two-step sign-in" }).click();
    await expect(page.getByText(/recovery codes/i).first()).toBeVisible();
  });

  test("sees the dashboard and every main page loads", async () => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
    for (const [path, heading] of [
      ["/pos", "Point of sale"],
      ["/sales", "Sales"],
      ["/members", "Members"],
      ["/companies", "Companies"],
      ["/promotions", "Promotions"],
      ["/inventory", "Inventory"],
      ["/finance", "Business days"],
      ["/finance/credit", "Owed to us"],
      ["/finance/fiscal", "Fiscal receipts"],
      ["/analytics", "Analytics"],
      ["/settings", "Settings"],
      ["/audit", "Audit log"],
      ["/users", "Users"],
      ["/roles", "Roles"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading, exact: true }).first(), path).toBeVisible();
    }
    await page.goto("/analytics/check-ins");
    await expect(page.getByText("Check-in is turned off")).toBeVisible();
    await expect(page.getByRole("link", { name: "Check-in", exact: true })).toHaveCount(0);
  });

  test("sells, refunds and closes the day", async () => {
    await page.goto("/");
    const product = await call<{ id: string }>(page, "POST", "/catalog/products", { name: "E2E Water", sellPrice: 2_300 });
    await call(page, "POST", "/inventory/receipts", { lines: [{ productId: product.id, quantity: 10, unitCost: 1_000 }] });

    await page.goto("/pos");
    await page.getByRole("button", { name: "Open drawer" }).first().click();
    await page.getByLabel("Starting cash (float)").fill("500");
    await page.getByRole("dialog").getByRole("button", { name: "Open drawer" }).click();
    await page.getByPlaceholder("Scan a barcode or search").fill("E2E Water");
    await page.getByRole("button", { name: /E2E Water/ }).first().click();
    await page.getByRole("button", { name: /Charge ETB 23\.00/ }).click();
    await page.getByRole("button", { name: "Complete sale" }).click();
    await expect(page.getByText("Sale complete")).toBeVisible();
    await page.getByRole("button", { name: "New sale" }).click();

    await page.goto("/sales");
    await page.getByRole("link", { name: /^S-/ }).first().click();
    await page.getByRole("button", { name: "Refund" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "One more" }).click();
    await dialog.getByLabel("Reason").fill("Customer changed mind");
    await dialog.getByRole("button", { name: /Refund ETB 23\.00/ }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("Refunded", { exact: true }).first()).toBeVisible();

    await page.goto("/pos");
    await page.getByRole("button", { name: "Close drawer" }).click();
    await page.getByLabel("Cash counted").fill("500");
    await page.getByRole("dialog").getByRole("button", { name: "Close drawer" }).click();
    await expect(page.getByRole("dialog").getByText(/Balanced|Over|Short/)).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();

    await page.goto("/finance");
    await page.getByRole("link").filter({ hasText: /\d{4}/ }).first().click();
    await page.getByRole("button", { name: "Close day" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Close day" }).click();
    await expect(page.getByText(/^Closed /)).toBeVisible();
  });

  test("reports match and export to Excel", async () => {
    await page.goto("/analytics/daily");
    await page.getByRole("button", { name: "Today" }).click();
    const total = page.getByRole("row", { name: /^Total/ });
    await expect(total).toContainText("23.00");
    await expect(total.locator("td").nth(4)).toHaveText("0.00");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Excel" }).click()]);
    expect(download.suggestedFilename()).toMatch(/^daily-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(readFileSync((await download.path())!).subarray(0, 2).toString()).toBe("PK");
  });

  test("changing the theme recolors the app", async () => {
    await page.goto("/settings/theme");
    await page.getByLabel("Hex color").fill("#2563eb");
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--brand"))).toBe("#2563eb");
    await page.getByRole("button", { name: "Save color" }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();
    await page.goto("/");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--brand").trim())).toBe("#2563eb");
  });

  test("front desk staff can't reach admin pages", async ({ browser }) => {
    await page.goto("/");
    const roles = await call<{ id: string; name: string }[]>(page, "GET", "/roles");
    const desk = roles.find((r) => r.name === "Front desk")!;
    const created = await call<{ temporaryPassword: string }>(page, "POST", "/users", { email: "desk@e2e.test", fullName: "Selam Desk", roleIds: [desk.id] });

    const other = await browser.newPage();
    await other.goto("/login");
    await other.getByLabel("Email").fill("desk@e2e.test");
    await other.getByLabel("Password", { exact: true }).fill(created.temporaryPassword);
    await other.getByRole("button", { name: "Sign in" }).click();
    await expect(other.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
    await other.getByLabel("Current password", { exact: true }).fill(created.temporaryPassword);
    await other.getByLabel("New password", { exact: true }).fill("Morning-Kettle-Rope-52");
    await other.getByLabel(/^Confirm/).fill("Morning-Kettle-Rope-52");
    await other.getByRole("button", { name: "Save and continue" }).click();
    await expect(other.getByRole("heading", { name: "Dashboard" })).toBeVisible();
    await expect(other.getByText("Net sales, last 14 days")).toHaveCount(0);
    for (const path of ["/settings", "/audit", "/analytics", "/users"]) {
      await other.goto(path);
      await expect(other.getByText("You don't have access to this page"), path).toBeVisible();
    }
    const denied = await other.evaluate(async () => (await fetch("/api/settings")).status);
    expect(denied).toBe(403);
    await other.close();
  });

  test("no script errors or CSP violations along the way", () => {
    expect(problems).toEqual([]);
  });
});
