import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { DEMO, id, newPage, platformSignIn, shot, signIn } from "./helpers";

const waiting = (page: Page) => page.getByRole("listitem").getByText("Waiting for review", { exact: true });
async function open(page: Page, tab: "Word or PDF" | "Draft with AI") {
  await signIn(page, "demo2", "phy1", DEMO);
  await page.getByRole("link", { name: "Questions" }).click();
  await page.getByRole("link", { name: "Import or draft" }).click();
  await page.getByRole("link", { name: tab }).click();
  // The Excel page has a file box too, so wait for the right page.
  await expect(page.getByRole("heading", { name: tab === "Word or PDF" ? "Import a Word or PDF paper" : "Draft questions with AI" })).toBeVisible();
}
/** The sample paper with its own wording, because the bank refuses repeats. */
async function paper(tag: string) {
  const zip = await JSZip.loadAsync(readFileSync("tests/fixtures/typed.docx"));
  const xml = await zip.file("word/document.xml")!.async("string");
  zip.file("word/document.xml", xml.replace("1. The resonant", `1. ${tag} The resonant`).replace("The charge on", `${tag} The charge on`).replace("Look at the figure", `${tag} Look at the figure`).replace("4. The value", `4. ${tag} The value`).replace("5. In H", `5. ${tag} In H`).replace("1. b  2. a", "1. b"));
  return { name: `${tag}.docx`, mimeType: "application/octet-stream", buffer: await zip.generateAsync({ type: "nodebuffer" }) };
}

test("a Word paper is read, completed and sent for review", async ({ page, browser }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const tag = `Word${id()}`;
  await open(page, "Word or PDF");
  await expect(page.getByRole("heading", { name: "Import a Word or PDF paper" })).toBeVisible();
  await shot(page, "import-paper");
  await page.locator('input[type="file"]').setInputFiles(await paper(tag));
  await page.getByLabel("Chapter for most of them").selectOption({ label: "Alternating Current" });
  await page.getByRole("button", { name: "Read questions" }).click();
  await expect(page.getByRole("heading", { name: "Question 5" })).toBeVisible();
  await expect(page.getByText("4 ready, 1 needs attention.")).toBeVisible();
  await expect(page.getByRole("img", { name: "Picture" })).toBeVisible();
  expect(await page.getByRole("img", { name: "Picture" }).evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBeGreaterThan(20);
  await shot(page, "import-check");

  // Question 2 had no answer in the key.
  const second = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Question 2" }) });
  await expect(second.getByText("Mark the correct answer.")).toBeVisible();
  await second.getByRole("radio", { name: "A" }).check();
  await expect(page.getByText("5 ready.")).toBeVisible();
  await second.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: "Edit question 2" })).toBeVisible();
  await page.getByRole("textbox", { name: /Explanation/ }).fill("The charge is $1.6 \\times 10^{-19}$ C.");
  await shot(page, "import-edit");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("5 ready.")).toBeVisible();
  await expect(second.getByText("The charge is")).toBeVisible();

  // Closing the page loses nothing, and nobody else can open it.
  const address = page.url().split("#")[0]!;
  const admin = await newPage(browser);
  await signIn(admin, "demo2", "admin", DEMO);
  await expect(admin.getByRole("link", { name: "Questions" })).toBeVisible();
  await admin.goto(address);
  await expect(admin.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.goto("/questions/upload/paper");
  await page.getByRole("link", { name: `${tag}.docx` }).click();

  const send = page.getByRole("button", { name: "Send 5 for review" });
  await expect(send).toBeDisabled();
  await page.getByLabel(/our college has the right/).check();
  await send.click();
  await expect(page.getByRole("heading", { name: "Review questions" })).toBeVisible();
  await page.goto(`/questions?subject=physics&q=${tag}`);
  await expect(page.getByText("5 questions")).toBeVisible();
  await expect(waiting(page)).toHaveCount(5);
  expect(errors.filter((e) => !e.includes("404"))).toEqual([]);
});

test("a PDF paper shows what must be compared with the original", async ({ page }) => {
  await open(page, "Word or PDF");
  await page.locator('input[type="file"]').setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await page.getByLabel("Chapter for most of them").selectOption({ label: "Alternating Current" });
  await page.getByRole("button", { name: "Read questions" }).click();
  await expect(page.getByText("Choose a Word document (.docx) or a PDF.")).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles("tests/fixtures/typed.pdf");
  await expect(page.getByLabel("Chapter for most of them").locator("option:checked")).toHaveText("Alternating Current"); // still chosen
  await page.getByRole("button", { name: "Read questions" }).click();
  await expect(page.getByText(/3 need attention/)).toBeVisible();
  const first = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Question 1", exact: true }) });
  await expect(first.getByText(/PDF files lose the layout/)).toBeVisible();
  await shot(page, "import-pdf");
  await first.getByRole("button", { name: "I have checked this" }).click();
  await expect(page.getByText(/2 need attention/)).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Remove all" }).click();
  await expect(page.getByRole("heading", { name: "Import a Word or PDF paper" })).toBeVisible();
});

test("AI drafts wait for the teacher, and disputed answers are held back", async ({ page }) => {
  const tag = `tag-${id()}`;
  await open(page, "Draft with AI");
  await page.getByRole("combobox", { name: "Chapter" }).selectOption({ label: "Alternating Current" });
  await page.getByRole("spinbutton", { name: /How many/ }).fill("3");
  await page.getByLabel(/Note for the AI/).fill(`slow ${tag}`);
  await shot(page, "ai-form");
  await page.getByRole("button", { name: "Draft questions" }).click();
  await expect(page.getByText(/Writing the questions/)).toBeVisible();
  await shot(page, "ai-working");
  await expect(page.getByText("2 ready, 1 needs attention.")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText(/second AI check got a different answer: C/)).toBeVisible();
  await shot(page, "ai-check");
  await page.getByLabel(/our college has the right/).check();
  await page.getByRole("button", { name: "Send 2 for review" }).click();
  await expect(page.getByText("2 questions are waiting for review.")).toBeVisible();
  await expect(page.getByText("0 ready, 1 needs attention.")).toBeVisible();
  await page.goto(`/questions?subject=physics&q=${tag}`);
  await expect(waiting(page)).toHaveCount(2);

  await page.goto("/questions/upload/ai");
  await page.getByRole("combobox", { name: "Chapter" }).selectOption({ label: "Alternating Current" });
  await page.getByLabel(/Note for the AI/).fill("refuse");
  await page.getByRole("button", { name: "Draft questions" }).click();
  await expect(page.getByText(/The AI service declined this request/)).toBeVisible({ timeout: 25_000 });
});

test("the platform admin sees AI spending", async ({ page }) => {
  await platformSignIn(page);
  await page.goto("/platform/questions/upload/ai");
  await expect(page.getByRole("heading", { name: "AI spending this month" })).toBeVisible();
  await page.getByRole("combobox", { name: "Subject" }).selectOption({ label: "Physics" });
  await page.getByRole("combobox", { name: "Chapter" }).selectOption({ label: "Alternating Current" });
  await page.getByRole("button", { name: "Draft questions" }).click();
  await expect(page.getByText("4 ready, 1 needs attention.")).toBeVisible({ timeout: 25_000 });
  await page.goto("/platform/questions/upload/ai");
  await expect(page.getByText("Shared questions", { exact: true }).last()).toBeVisible();
  await shot(page, "ai-spending");
});
