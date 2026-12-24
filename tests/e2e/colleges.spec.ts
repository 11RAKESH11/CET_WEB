import { expect, test } from "@playwright/test";
import ExcelJS from "exceljs";
import { choosePassword, DEMO, id, newPage, platformSignIn, shot, signIn } from "./helpers";

test("a new college goes from creation to a student signing in", async ({ page, browser }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const code = `e2e-${id()}`;
  await platformSignIn(page);
  await shot(page, "platform");
  await page.getByRole("link", { name: "Add college" }).click();
  await page.getByLabel("College name").fill("Test College");
  await page.getByLabel("College code").fill("demo1"); // taken
  await page.getByLabel("College admin's name").fill("Asha Admin");
  await page.getByLabel("College admin's staff ID").fill("office");
  await page.getByRole("button", { name: "Add college" }).click();
  await expect(page.getByText("Another college already uses this code.")).toBeVisible();
  await expect(page.getByLabel("College name")).toHaveValue("Test College"); // typing is kept
  await page.getByLabel("College code").fill(code);
  await page.getByRole("button", { name: "Add college" }).click();
  const given = await page.getByTestId("temp-password").innerText();
  await shot(page, "new-college");

  const admin = await newPage(browser);
  admin.on("pageerror", (e) => errors.push(e.message));
  await signIn(admin, code, "office", given);
  await expect(admin).toHaveURL(/change-password/);
  await admin.goto("/college/students"); // cannot skip the password change
  await choosePassword(admin, given, "campus-pass-77");
  await expect(admin.getByRole("heading", { name: "Set up your college" })).toBeVisible();
  await shot(admin, "setup");
  await admin.getByRole("link", { name: "Classes" }).first().click();
  await admin.getByLabel("Academic year").fill("2026-27");
  await admin.getByRole("button", { name: "Start year" }).click();
  await admin.getByLabel("New class").fill("II PU");
  await admin.getByRole("button", { name: "Add class" }).click();
  await admin.getByLabel("New section in II PU").fill("A");
  await admin.getByRole("button", { name: "Add section" }).click();
  await expect(admin.getByText("Section A (0 students)")).toBeVisible();
  await shot(admin, "classes");

  await admin.goto("/college/students/upload");
  const [template] = await Promise.all([admin.waitForEvent("download"), admin.getByRole("link", { name: "Download the template" }).click()]);
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(await template.path());
  for (const r of [["26c001", "Anu Rao", "II PU", "A"], ["26c002", "Bala Iyer", "II PU", "Z"], ["26c003", "Chitra Das", "II PU", "A"], ["26c001", "Copy", "II PU", "A"]]) book.worksheets[0]!.addRow(r);
  await admin.getByLabel("Excel file (.xlsx)").setInputFiles({ name: "s.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from(await book.xlsx.writeBuffer()) });
  await admin.getByRole("button", { name: "Check file" }).click();
  await expect(admin.getByText("2 rows need fixing")).toBeVisible();
  await expect(admin.getByText('There is no class "II PU" with section "Z".')).toBeVisible();
  await shot(admin, "upload-errors");
  await admin.getByRole("button", { name: "Add 2 students" }).click();
  await expect(admin.getByText("2 students were added.")).toBeVisible();
  await expect(admin.getByText(code).first()).toBeVisible(); // slip shows the college code
  await shot(admin, "slips");
  const studentGiven = await admin.getByTestId("temp-password").first().innerText();
  await admin.goto("/college/students?q=chitra");
  await expect(admin.getByText("1 student", { exact: true })).toBeVisible();
  await admin.getByText("Chitra Das").click();
  await shot(admin, "students");

  const student = await newPage(browser);
  await signIn(student, code, "26C001", studentGiven);
  await choosePassword(student, studentGiven, "my-own-pass-1");
  await expect(student.getByRole("heading", { name: "Hello, Anu Rao" })).toBeVisible();
  await shot(student, "student");
  await student.goto("/college/staff");
  await expect(student).toHaveURL(/\/student$/);

  // Suspending the college ends sessions that are already open.
  await page.goto("/platform");
  await page.locator("li", { hasText: code }).getByRole("link").click();
  await page.getByRole("button", { name: "Suspend college" }).click();
  await expect(page.getByRole("button", { name: "Resume college" })).toBeVisible();
  await shot(page, "college-detail");
  await admin.goto("/college");
  await expect(admin).toHaveURL(/\/login$/);
  await signIn(admin, code, "office", "campus-pass-77");
  await expect(admin.getByText("access is paused")).toBeVisible();
  expect(errors).toEqual([]);
});

test("one college cannot open another college's pages", async ({ browser }) => {
  const two = await newPage(browser);
  await signIn(two, "demo2", "phy1", DEMO);
  await two.getByRole("link", { name: "II PU Science A" }).click();
  await expect(two.getByText("Ananya Rao")).toBeVisible();
  await shot(two, "teacher-section");
  const address = two.url();

  const one = await newPage(browser);
  await signIn(one, "demo1", "phy1", DEMO);
  await expect(one.getByRole("heading", { name: "My sections" })).toBeVisible();
  await one.goto(address);
  await expect(one.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(one.getByText("Ananya Rao")).toHaveCount(0);
  await one.goto("/platform");
  await expect(one).toHaveURL(/\/platform\/login$/);
});

test("staff can be added, assigned and reset", async ({ browser }) => {
  const admin = await newPage(browser);
  await signIn(admin, "demo1", "admin", DEMO);
  await expect(admin.getByRole("heading", { name: "Academic year 2026-27" })).toBeVisible();
  await shot(admin, "overview");
  await admin.goto("/college/staff");
  const staffId = `chem-${id()}`;
  const name = `Chem ${staffId}`;
  await admin.getByText("Add a staff member").click();
  await admin.getByLabel("Full name").fill(name);
  await admin.getByLabel("Staff ID").fill(staffId);
  await admin.getByRole("button", { name: "Add staff member" }).click();
  await expect(admin.getByTestId("temp-password")).toBeVisible();
  const card = admin.locator("li.card", { hasText: name });
  await card.getByText(`Manage ${name}`).click();
  await card.getByLabel("Subject").selectOption("chemistry");
  await card.getByLabel("Section").selectOption({ label: "II PU Science B" });
  await card.getByRole("button", { name: "Assign" }).click();
  await expect(card.getByText("Chemistry, II PU Science B")).toBeVisible();
  await shot(admin, "staff");
  const row = await card.getByRole("listitem").boundingBox();
  const remove = await card.getByRole("button", { name: "Remove" }).boundingBox();
  expect(Math.round(remove!.x + remove!.width)).toBe(Math.round(row!.x + row!.width));
  await admin.emulateMedia({ media: "print" });
  await expect(admin.getByTestId("temp-password")).toBeVisible();
  await expect(admin.getByText("Meera Kulkarni", { exact: true })).toBeHidden();
  await expect(admin.getByRole("button", { name: "Print" })).toBeHidden();
  await admin.emulateMedia({ media: "screen" });
  await card.getByRole("button", { name: "Reset password" }).click();
  const given = await card.getByTestId("temp-password").innerText();
  const teacher = await newPage(browser);
  await signIn(teacher, "demo1", staffId, given);
  await choosePassword(teacher, given, "teach-pass-55");
  await expect(teacher.getByText("Chemistry")).toBeVisible();
  await admin.goto("/college/activity");
  await expect(admin.getByText("Reset a password").first()).toBeVisible();
  await shot(admin, "activity");
});
