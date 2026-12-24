import ExcelJS from "exceljs";
import { expect, test } from "@playwright/test";
import { answer, makeTest, next, openTest, row, saved, start, submit } from "./exam-helpers";
import { DEMO, id, newPage, shot, signIn } from "./helpers";

test("results go from the live view to corrected marks and student answers", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const title = `Results ${id()}`;
  await makeTest(page, title, 30);
  const [ann, lak] = [await newPage(browser), await newPage(browser)];
  await signIn(ann, "demo2", "26b001", DEMO);
  await signIn(lak, "demo2", "26b003", DEMO);
  for (const p of [ann, lak]) { await openTest(p, title); await start(p); await answer(p); await saved(p); }

  await page.getByRole("link", { name: "Live" }).click();
  const live = page.locator("li", { hasText: "Lakshmi Murthy" });
  await expect(live).toContainText("1 of 6 answered");
  await live.locator("summary", { hasText: "Give extra time" }).click();
  await live.getByLabel("Minutes").fill("20");
  await live.getByRole("button", { name: "Give extra time" }).click();
  await expect(live).toContainText(/(49|50) min left/);
  await shot(page, "live");
  await next(lak);
  await answer(lak, true);
  await expect(lak.getByRole("timer")).toHaveText(/^49:/);

  // Ananya gets all six right except the last. Lakshmi has one right and one wrong.
  for (let i = 1; i < 6; i++) { await next(ann); await answer(ann, i === 5); }
  for (const p of [ann, lak]) { await saved(p); await submit(p); await expect(p.getByRole("heading", { name: "Your test is submitted" })).toBeVisible(); }

  await page.getByRole("link", { name: "Marks" }).click();
  await expect(row(page, "Ananya Rao")).toContainText("19 of 24");
  await expect(row(page, "Lakshmi Murthy")).toContainText("3 of 24");
  await expect(row(page, "Lakshmi Murthy")).toContainText("20 extra minutes");
  await shot(page, "marks-ranked");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download Excel" }).click()]);
  expect(download.suggestedFilename()).toBe(`${title} marks.xlsx`);
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(await download.path());
  expect((book.worksheets[0]!.getRow(2).values as unknown[]).slice(1, 8)).toEqual([1, "26b001", "Ananya Rao", "II PU Science A", 19, 24, 79.17]);

  await page.getByRole("link", { name: "Report" }).click();
  await expect(page.getByText("11 of 24")).toBeVisible();
  await shot(page, "report");
  // Taking one question out leaves five, so the total becomes 20.
  const card = page.locator("li.card", { hasText: "SI unit of electric flux" });
  await card.locator("summary").click();
  await card.getByLabel("What to do").selectOption("cancel");
  await card.getByLabel("Reason").fill("Printed wrongly");
  page.once("dialog", (d) => d.accept());
  await card.getByRole("button", { name: "Change and mark again" }).click();
  await expect(page.getByText("taken out of the total. Printed wrongly")).toBeVisible();
  await page.getByRole("link", { name: "Marks" }).click();
  await expect(row(page, "Ananya Rao")).toContainText("of 20");

  await ann.goto("/student");
  await expect(ann.getByText("Your teacher will release the marks.").first()).toBeVisible();
  const address = `/student/results/${page.url().split("/")[4]}`;
  await ann.goto(address);
  await expect(ann.getByRole("heading", { name: "Page not found" })).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Release marks" }).click();
  await expect(page.getByText("Students can see their marks and the answers since")).toBeVisible();
  await ann.goto("/student");
  await ann.locator("li.card", { hasText: title }).getByRole("link", { name: "See answers" }).click();
  await expect(ann.getByText("1 of 2", { exact: true })).toBeVisible();
  await expect(ann.getByText("Taken out of the test")).toBeVisible();
  await expect(ann.getByText("Explanation").first()).toBeVisible();
  await shot(ann, "student-result");
  await ann.getByRole("link", { name: "Progress" }).click();
  await expect(ann.getByRole("link", { name: title })).toBeVisible();
  await shot(ann, "student-progress");

  const admin = await newPage(browser);
  await signIn(admin, "demo2", "admin", DEMO);
  await admin.getByRole("link", { name: "Reports" }).click();
  await expect(admin.getByRole("listitem").filter({ hasText: title })).toContainText("2 of 2 took it");
  await shot(admin, "college-reports");
});
