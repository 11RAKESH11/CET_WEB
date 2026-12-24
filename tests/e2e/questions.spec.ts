import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { DEMO, id, newPage, platformSignIn, shot, signIn } from "./helpers";

const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
async function teacher(page: Page, code: string) {
  await signIn(page, code, "phy1", DEMO);
  await page.getByRole("link", { name: "Questions" }).click();
  await expect(page.getByRole("heading", { name: "Questions", exact: true })).toBeVisible();
}

test("a teacher writes, approves and revises a question", async ({ page, browser }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const tag = id();
  await teacher(page, "demo1");
  await expect(page.getByRole("link", { name: "Shared bank" })).toHaveCount(0); // Basic plan
  await shot(page, "bank-chapters");
  await page.getByRole("link", { name: "Write a question" }).click();
  await expect(page.getByRole("heading", { name: "Write a question" })).toBeVisible();
  await shot(page, "editor-empty");
  await page.getByRole("combobox", { name: "Chapter", exact: true }).selectOption({ label: "Alternating Current" });
  await page.getByRole("combobox", { name: "Topic (optional)" }).selectOption({ label: "LCR resonance" });
  const stem = page.getByRole("textbox", { name: "Question", exact: true });
  await stem.fill(`Resonance ${tag}: find `);
  await stem.press("End");
  await page.getByRole("button", { name: "Omega", exact: true }).click(); // wrapped in $ signs for us
  await expect(stem).toHaveValue(`Resonance ${tag}: find $\\Omega $`);
  await page.locator('input[type="file"]').setInputFiles({ name: "p.png", mimeType: "image/png", buffer: PIXEL });
  await expect(page.getByLabel("Preview").getByRole("img", { name: "Picture" })).toBeVisible();
  await expect(stem).toHaveValue(/find \$\\Omega \$\s+!\[Picture\]/); // after the equation, not inside it
  for (const [i, text] of ["$\\frac{1}{\\sqrt{LC}}$", "$LC$", "$\\sqrt{LC}$", "$\\frac{L}{C}$"].entries()) await page.getByRole("textbox", { name: `Option ${"ABCD"[i]}`, exact: true }).fill(text);
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(page.getByText("Mark the correct answer.")).toBeVisible();
  await page.getByLabel("Option A is correct").check();
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(page.getByText(/Confirm that you have the right/)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Option A", exact: true })).toHaveValue("$\\frac{1}{\\sqrt{LC}}$"); // nothing typed is lost
  await page.getByLabel(/our college has the right/).check();
  await shot(page, "editor");
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(page.getByText("Waiting for review", { exact: true })).toBeVisible();
  const picture = await page.getByRole("img", { name: "Picture" }).getAttribute("src");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Approved", { exact: true })).toBeVisible();
  await shot(page, "question");

  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.getByRole("textbox", { name: "Question", exact: true }).fill(`Resonance ${tag}: second text`);
  await page.getByRole("button", { name: "Save as draft" }).click();
  await expect(page.getByText("Earlier version in use")).toBeVisible();
  await expect(page.getByText("Version 2: draft")).toBeVisible();

  // Another college sees neither the question nor its picture. Nor does a visitor.
  const address = page.url();
  const other = await newPage(browser);
  expect((await other.request.get(picture!)).status()).toBe(404);
  await teacher(other, "demo2");
  expect((await other.request.get(picture!)).status()).toBe(404);
  expect((await page.request.get(picture!)).headers()["content-type"]).toBe("image/png");
  await other.goto(address);
  await expect(other.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await other.goto(`${address}/edit`);
  await expect(other.getByRole("heading", { name: "Page not found" })).toBeVisible();
  const student = await newPage(browser);
  await signIn(student, "demo1", "26a001", DEMO);
  await expect(student.getByRole("heading", { name: /Hello/ })).toBeVisible();
  await student.goto("/questions");
  await expect(student).toHaveURL(/\/student$/);
  expect(errors).toEqual([]);
});

test("a teacher uploads and approves a chapter from Excel", async ({ page }) => {
  const tag = id();
  await teacher(page, "demo2");
  await page.getByRole("link", { name: "Import or draft" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Download the Physics template/ }).click()]);
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(await download.path());
  expect(book.worksheets[1]!.getCell("B2").text).toBe("Units and Measurements");
  const row = (q: string, answer: string, chapter = "Atoms") => ["II PU", chapter, "", "", "", q, "$r$", "$n^2 r$", "$n r$", "$\\frac{r}{n}$", "", "", answer, "", "Radius grows as $n^2$."];
  [row(`${tag} one`, "B"), row(`${tag} two`, "B"), row(`${tag} three`, "Z"), row(`${tag} four`, "A", "Atomz")].forEach((r) => book.worksheets[0]!.addRow(r));
  await page.getByLabel("Excel file (.xlsx)").setInputFiles({ name: "q.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from(await book.xlsx.writeBuffer()) });
  await page.getByLabel(/right to use these questions/).check();
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByText("2 rows need fixing")).toBeVisible();
  await expect(page.getByText('There is no II PU Physics chapter called "Atomz".')).toBeVisible();
  await shot(page, "question-upload");
  await page.getByRole("button", { name: "Send 2 for review" }).click();
  await page.getByRole("link", { name: "Review questions" }).click();
  const card = (n: string) => page.locator("li.card", { hasText: `${tag} ${n}` });
  await card("two").getByText("Send back", { exact: true }).first().click();
  await card("two").getByLabel("What needs to change?").fill("Name the atom");
  await card("two").getByRole("button", { name: "Send back" }).click();
  await expect(card("two")).toHaveCount(0);
  await card("one").getByLabel("Correct and ready").check();
  await shot(page, "review");
  await page.getByRole("button", { name: "Approve 1" }).click();
  await expect(card("one")).toHaveCount(0);
  await page.goto(`/questions?q=${tag}&status=changes_requested`);
  await page.getByRole("link", { name: "Open" }).click();
  await expect(page.getByText("asked for changes: Name the atom")).toBeVisible();
  await page.goto("/questions?bank=shared&status=approved");
  await expect(page.getByText("half-lives?")).toHaveCount(0);
  await page.getByRole("link", { name: "Nuclei" }).click(); // demo2's plan includes the shared bank
  await expect(page.getByText("half-lives?")).toBeVisible();
  await shot(page, "shared-bank");
  await page.getByRole("link", { name: "Open" }).click();
  await expect(page.getByText("Shared bank").last()).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
});

test("the platform admin manages the syllabus and shared questions", async ({ page }) => {
  const name = `Extra chapter ${id()}`;
  await platformSignIn(page);
  await page.getByRole("link", { name: "Syllabus" }).click();
  await page.getByRole("link", { name: "Physics" }).click();
  await page.getByLabel("New Physics chapter").fill(name);
  await page.getByRole("button", { name: "Add chapter" }).click();
  await expect(page.getByText("Chapter added.")).toBeVisible();
  const item = page.locator("li", { has: page.locator("summary", { hasText: name }) });
  await item.locator("summary").click();
  await item.getByLabel("NEET").check();
  await item.getByRole("button", { name: "Save chapter" }).click();
  await expect(item.locator("summary")).toContainText("NEET");
  await item.getByLabel("New topic").fill("First topic");
  await item.getByRole("button", { name: "Add topic" }).click();
  await expect(item.getByText("First topic")).toBeVisible();
  await shot(page, "syllabus");
  page.once("dialog", (d) => d.accept());
  await item.getByRole("button", { name: "Remove chapter" }).click();
  await expect(item).toHaveCount(0);
  await page.getByRole("link", { name: "Shared questions" }).click();
  await page.getByRole("combobox", { name: "Subject" }).selectOption({ label: "Physics" });
  await page.getByRole("button", { name: "Show" }).click();
  await page.getByRole("link", { name: "Wave Optics" }).click();
  await expect(page.getByText("Young's double slit experiment")).toBeVisible();
  await expect(page.getByText("Two point charges repel")).toHaveCount(0);
});
