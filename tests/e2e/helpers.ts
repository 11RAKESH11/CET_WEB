import { expect, test, type Browser, type Page } from "@playwright/test";
import { currentStep, newTotpSecret, totpCode } from "@/lib/auth/totp";
import { makePlatformAdmin, owner } from "../unit/helpers";


export const DEMO = "demo-pass-2026"; // from scripts/seed.ts
export const id = () => Math.random().toString(36).slice(2, 8);

export async function signIn(page: Page, code: string, loginId: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("College code").fill(code);
  await page.getByLabel("Roll number or staff ID").fill(loginId);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}
/** A new platform admin each time, because a code from the phone works only once. */
export async function platformSignIn(page: Page) {
  const admin = await makePlatformAdmin(DEMO);
  const secret = newTotpSecret();
  await owner`update platform_admins set totp_secret = ${secret} where id = ${admin.adminId}`;
  await passwordStep(page, admin.loginId);
  await expect(page.getByRole("heading", { name: "Enter the code" })).toBeVisible();
  await page.getByLabel("6-digit code").fill(totpCode(secret, currentStep()));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Colleges" })).toBeVisible();
}
export async function passwordStep(page: Page, loginId: string) {
  await page.goto("/platform/login");
  await page.getByLabel("Login ID").fill(loginId);
  await page.getByLabel("Password").fill(DEMO);
  await page.getByRole("button", { name: "Sign in" }).click();
}
export async function choosePassword(page: Page, given: string, next: string) {
  await expect(page.getByRole("heading", { name: "Choose your own password" })).toBeVisible();
  await page.getByLabel("Password you were given").fill(given);
  await page.getByLabel("New password", { exact: false }).first().fill(next);
  await page.getByLabel("New password again").fill(next);
  await page.getByRole("button", { name: "Save password" }).click();
}
export const newPage = async (browser: Browser) => (await browser.newContext()).newPage();
export async function shot(page: Page, name: string) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide, `${name} scrolls sideways`).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-${name}.png`, fullPage: true });
}
