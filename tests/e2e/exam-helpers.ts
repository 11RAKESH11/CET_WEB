import { expect, type Page } from "@playwright/test";
import { DEMO, shot, signIn } from "./helpers";

// The six demo questions these tests use, with their right answers.
const right: [string, string][] = [["repel each other", "c"], ["SI unit of electric flux", "a"], ["one face", "b"], ["electric dipole in a uniform", "c"], ["double slit", "b"], ["in parallel", "2"]];

/** Builds, publishes and assigns a six-question test: +4, -1. */
export async function makeTest(page: Page, title: string, minutes: number, pictures = false) {
  await signIn(page, "demo2", "phy1", DEMO);
  await page.getByRole("link", { name: "Tests" }).click();
  await page.getByRole("link", { name: "New test" }).click();
  await page.getByLabel("Name").fill(title);
  await page.getByRole("button", { name: "Create test" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await page.locator("summary", { hasText: "Settings" }).click();
  await page.getByLabel("Duration in minutes").fill(String(minutes));
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.locator("summary", { hasText: "Change section" }).click();
  const rules = page.locator("details", { hasText: "Change section" });
  await rules.getByLabel("Number of questions").fill("6");
  await rules.getByLabel("Marks for a correct answer").fill("4");
  await rules.getByLabel("Marks taken away for a wrong answer").fill("1");
  await rules.getByRole("button", { name: "Save section" }).click();
  await expect(page.getByText("+4 for a correct answer, −1 for a wrong one.")).toBeVisible();
  await page.locator("summary", { hasText: "Pick questions for me" }).click();
  await page.getByLabel(/^Electric Charges and Fields/).check();
  await page.getByLabel("Easy").fill("2");
  await page.getByLabel("Medium").fill("2");
  await page.getByRole("button", { name: "Add questions" }).click();
  await expect(page.getByText("4 of 6 questions")).toBeVisible();
  await page.getByRole("link", { name: "Choose questions" }).click();
  await page.getByLabel("Bank").selectOption("shared");
  await page.getByRole("button", { name: "Show" }).click();
  for (const stem of ["double slit", "in parallel"]) await page.locator("li.card", { hasText: stem }).getByRole("checkbox").check();
  if (pictures) await shot(page, "choose-questions");
  await page.getByRole("button", { name: "Add ticked questions" }).click();
  await expect(page.getByText("6 of 6 chosen")).toBeVisible();
  await page.getByRole("link", { name: "Back to the test" }).click();
  await expect(page.getByRole("button", { name: "Publish" })).toBeVisible();
  if (pictures) await shot(page, "test-builder");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Publish" }).click();
  await page.getByLabel("II PU Science A").check();
  await page.getByRole("button", { name: "Assign", exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "II PU Science A" }).first()).toBeVisible();
  if (pictures) await shot(page, "test-assigned");
}

export async function openTest(page: Page, title: string) {
  await page.locator("li.card", { hasText: title }).getByRole("link").click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
}
export const start = (page: Page, name = "Start test") => page.getByRole("button", { name }).click();
export const option = (page: Page, value: string) => page.locator("label", { has: page.locator(`input[value="${value}"]`) });
export const saved = (page: Page) => expect(page.getByText("All answers saved")).toBeVisible();

export async function answer(page: Page, wrong = false) {
  await expect(page.getByRole("heading", { name: /^Question \d of/ })).toBeVisible();
  const stem = await page.getByRole("main").innerText();
  const [, value] = right.find(([part]) => stem.replace(/\s+/g, " ").includes(part))!;
  if (value === "2") await page.getByLabel("Your answer").fill(wrong ? "9" : value);
  else await option(page, wrong ? (value === "a" ? "b" : "a") : value).click();
}
export const next = (page: Page) => page.getByRole("button", { name: "Next" }).click();
/** True once this page is stored for use without internet. */
export const stored = (page: Page) => expect.poll(() => page.evaluate(async () => !!(await (await caches.open("exam")).match(location.pathname, { ignoreVary: true })))).toBe(true);
export async function submit(page: Page) {
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await page.getByRole("button", { name: "Submit test" }).click();
}
export const row = (page: Page, name: string) => page.locator("tr", { hasText: name });
