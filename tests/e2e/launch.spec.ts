import { expect, test } from "@playwright/test";
import { hashPassword } from "@/lib/auth/password";
import { currentStep, totpCode } from "@/lib/auth/totp";
import { makeCollege, makePlatformAdmin, makeTest, owner } from "../unit/helpers";
import { DEMO, newPage, passwordStep, platformSignIn, shot, signIn } from "./helpers";

test("a platform admin connects a phone, and the password alone opens nothing", async ({ page }) => {
  const admin = await makePlatformAdmin(DEMO);
  await passwordStep(page, admin.loginId);
  await expect(page.getByRole("heading", { name: "Set up your phone" })).toBeVisible();
  expect(await page.getByRole("img", { name: /QR code/ }).evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBe(220);
  await shot(page, "two-step");
  await page.goto("/platform/questions");
  await expect(page).toHaveURL(/two-step/);
  await page.getByText("I cannot scan it").click();
  const secret = (await page.locator(".font-mono").innerText()).replace(/\s/g, "");
  const enter = async (code: string) => { await page.getByLabel("6-digit code").fill(code); await page.getByRole("button", { name: "Continue" }).click(); };
  await enter("000000");
  await expect(page.getByText("This code is wrong or was used already.")).toBeVisible();
  await enter(totpCode(secret, currentStep()));
  await expect(page.getByRole("heading", { name: "Colleges" })).toBeVisible();
  await page.getByRole("link", { name: "System" }).click();
  await expect(page.getByText("Backups are not running.")).toBeVisible();
  await shot(page, "system");
});

test("a college records consent before students take tests", async ({ page, browser }) => {
  const c = await makeCollege(await makePlatformAdmin(DEMO));
  await owner`update users set password_hash = ${await hashPassword(DEMO)}, must_change_password = false where tenant_id = ${c.id}`;
  const { tag } = await makeTest(c);
  await signIn(page, c.code, "admin1", DEMO);
  await page.getByRole("link", { name: "Consent" }).click();
  await expect(page.getByText("0 of 1 students have consent recorded")).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Require consent for tests" }).click();
  await expect(page.getByText(/1 cannot start one now/)).toBeVisible();

  const student = await newPage(browser);
  await signIn(student, c.code, "s1", DEMO);
  await student.getByRole("link", { name: new RegExp(tag) }).or(student.getByRole("listitem").filter({ hasText: tag }).getByRole("link")).first().click();
  await student.getByRole("button", { name: /Start/ }).click();
  await expect(student.getByText(/has not recorded your guardian's consent/)).toBeVisible();

  await page.getByLabel("Tick everyone").check();
  await shot(page, "consent");
  await page.getByRole("button", { name: "Record consent for ticked students" }).click();
  await expect(page.getByText("1 of 1 students have consent recorded")).toBeVisible();
  await student.getByRole("button", { name: /Start/ }).click();
  await expect(student.getByRole("button", { name: /Submit|Finish/ }).first()).toBeVisible();

  await page.getByRole("link", { name: "Print the consent form" }).click();
  await expect(page.getByRole("heading", { name: /consent for online tests/ })).toBeVisible();
  await shot(page, "consent-form");

  await page.getByRole("link", { name: "Students" }).click();
  await page.getByText("Sam Student").click();
  await page.getByRole("button", { name: "Turn off account" }).click();
  await page.getByRole("button", { name: "Erase details" }).click();
  await expect(page.getByText("Erased student")).toBeVisible();
  await expect(page.getByText("Sam Student")).toHaveCount(0);
});

test("pages run only their own scripts, and break none of them", async ({ page, request }) => {
  const problems: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await signIn(page, "demo2", "phy1", DEMO);
  for (const path of ["/questions", "/questions/new", "/tests", "/privacy"]) { await page.goto(path); await expect(page.getByRole("heading").first()).toBeVisible(); }
  await shot(page, "privacy");
  expect(problems).toEqual([]);
  const ran = await page.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend", '<img src="x" onerror="window.hacked = true">');
    const s = document.createElement("div");
    s.innerHTML = "<a id=trap href=\"javascript:window.hacked = true\">x</a>";
    document.body.append(s);
    (s.firstChild as HTMLElement).click();
    return new Promise((done) => setTimeout(() => done("hacked" in window), 500));
  });
  expect(ran).toBe(false);
  expect(await (await request.get("/api/health/app")).text()).toBe("ok");
  expect((await request.get("/api/health/backup")).status()).toBe(503);
  expect((await request.get("/api/health/constructor")).status()).toBe(404);
});

test("the platform admin's own pages work under the security policy", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await platformSignIn(page);
  for (const path of ["/platform/questions", "/platform/syllabus", "/platform/patterns", "/platform/activity"]) { await page.goto(path); await expect(page.getByRole("heading").first()).toBeVisible(); }
  expect(problems).toEqual([]);
});
