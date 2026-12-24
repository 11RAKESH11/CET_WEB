import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, expect, test, type BrowserContextOptions } from "@playwright/test";
import { answer, makeTest, next, openTest, row, saved, start, stored, submit } from "./exam-helpers";
import { DEMO, id, newPage, platformSignIn, shot, signIn } from "./helpers";

test("a test survives a network cut and a closed browser", async ({ page }, info) => {
  test.setTimeout(150_000);
  const title = `Outage ${id()}`;
  await makeTest(page, title, 30, true);

  const folder = await mkdtemp(path.join(tmpdir(), "cet-e2e-"));
  const { viewport, hasTouch, isMobile, baseURL } = info.project.use;
  const options: BrowserContextOptions = { viewport, hasTouch, isMobile, baseURL: baseURL ?? "http://localhost:3101" };
  const launch = async () => {
    const context = await chromium.launchPersistentContext(folder, { channel: "msedge", ...options });
    context.setDefaultTimeout(15_000);
    return { context, student: context.pages()[0]! };
  };
  let { context, student } = await launch();
  try {
    const received: string[] = [];
    student.on("response", async (r) => { if (r.url().includes("/api/exam/start")) received.push(await r.text()); });
    await signIn(student, "demo2", "26b001", DEMO);
    await openTest(student, title);
    await shot(student, "exam-lobby");
    await start(student);
    await answer(student);
    await shot(student, "exam");
    await next(student);
    await answer(student);
    await saved(student);
    await stored(student);
    expect(received.join()).toContain("stem");
    expect(received.join()).not.toMatch(/explanation|numericAnswer|tolerance|"correct":\[/);

    await context.setOffline(true);
    await next(student);
    await answer(student);
    await next(student);
    await answer(student, true);
    await student.getByRole("button", { name: "Mark for review" }).click();
    await expect(student.getByText("Offline: kept on this device")).toBeVisible();
    const address = student.url();
    await context.close(); // the whole browser, with two answers unsent

    ({ context, student } = await launch());
    await context.setOffline(true);
    await student.goto(address);
    await start(student, "Continue test");
    await expect(student.getByText("Offline: kept on this device")).toBeVisible();
    await expect(student.getByRole("heading", { name: "Question 4 of 6" })).toBeVisible();
    await next(student);
    await answer(student);
    if (info.project.name === "phone") {
      await student.getByRole("button", { name: "All questions" }).click();
      await shot(student, "exam-palette");
    }
    await expect(student.getByRole("button", { name: /^Question \d, answered/ })).toHaveCount(5);
    await expect(student.getByRole("button", { name: "Question 4, answered, marked for review" })).toBeVisible();
    await student.getByRole("button", { name: /^Question 6/ }).click();
    await answer(student);
    await context.setOffline(false);
    await saved(student);
    await submit(student);
    await expect(student.getByRole("heading", { name: "Your test is submitted" })).toBeVisible();
    await expect(student.getByText("Your teacher will release the marks.")).toBeVisible();

    await page.getByRole("link", { name: "Marks" }).click();
    await expect(row(page, "Ananya Rao")).toContainText("19 of 24");
    await expect(row(page, "Lakshmi Murthy")).toContainText("Absent");
    await shot(page, "marks");
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Release marks" }).click();
    await expect(page.getByText("Students can see their marks and the answers since")).toBeVisible();
    await student.goto("/student");
    await expect(student.locator("li.card", { hasText: title })).toContainText("19 of 24");
    await shot(student, "student-home");
  } finally {
    await context.close();
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("a student can move to another device", async ({ page, browser }) => {
  const title = `Devices ${id()}`;
  await makeTest(page, title, 30);
  const [first, second] = [await newPage(browser), await newPage(browser)];
  for (const p of [first, second]) { await signIn(p, "demo2", "26b003", DEMO); await openTest(p, title); }
  await start(first);
  await answer(first);
  await saved(first);
  await first.context().setOffline(true);
  await next(first);
  await answer(first);
  await start(second);
  await expect(second.getByRole("heading", { name: "Continue on this device?" })).toBeVisible();
  await start(second, "Continue here");
  await expect(second.getByRole("button", { name: "Clear answer" })).toBeVisible(); // the saved first answer came across
  await first.context().setOffline(false);
  await expect(first.getByRole("heading", { name: "This test is open on another device" })).toBeVisible();
  await submit(second);
  await expect(second.getByRole("heading", { name: "Your test is submitted" })).toBeVisible();
  await page.getByRole("link", { name: "Marks" }).click();
  await expect(row(page, "Lakshmi Murthy")).toContainText("4 of 24");
  await expect(row(page, "Lakshmi Murthy")).toContainText("Changed device once");
  await page.getByRole("button", { name: "Count them" }).click();
  await expect(row(page, "Lakshmi Murthy")).toContainText("8 of 24");
});

test("time runs out while the internet is off", async ({ page, browser }, info) => {
  test.skip(info.project.name === "phone", "Takes two minutes and does not depend on the screen size.");
  test.setTimeout(240_000);
  const title = `Late ${id()}`;
  await makeTest(page, title, 1);
  const student = await newPage(browser);
  await signIn(student, "demo2", "26b001", DEMO);
  await openTest(student, title);
  await start(student);
  await answer(student);
  await saved(student);
  await student.context().setOffline(true);
  await next(student);
  await answer(student);
  await expect(student.getByRole("heading", { name: "Time is up" })).toBeVisible({ timeout: 70_000 });
  await expect(student.getByText("Your answers are kept on this device")).toBeVisible();
  await page.waitForTimeout(32_000); // past the 30 seconds allowed for the last save
  await student.context().setOffline(false);
  await expect(student.getByText("1 answer reached us after time ran out.")).toBeVisible({ timeout: 40_000 });
  await page.getByRole("link", { name: "Marks" }).click();
  await expect(row(page, "Ananya Rao")).toContainText("4 of 24");
  await expect(row(page, "Ananya Rao")).toContainText("Time ran out");
  await expect(row(page, "Ananya Rao")).toContainText("Some answers arrived late");
});

test("the platform admin edits an exam pattern", async ({ page }) => {
  const name = `Mock ${id()}`;
  await platformSignIn(page);
  await page.getByRole("link", { name: "Exam patterns" }).click();
  await expect(page.getByRole("link", { name: "NEET 2026" })).toBeVisible();
  await shot(page, "patterns");
  await page.getByRole("link", { name: "New pattern" }).click();
  await page.getByLabel("Exam", { exact: true }).fill(name);
  await page.getByLabel("Section name").fill("Physics");
  await page.getByLabel("Marks taken away").fill("0.25");
  await shot(page, "pattern-editor");
  await page.getByRole("button", { name: "Save pattern" }).click();
  await expect(page.getByRole("link", { name: new RegExp(name) })).toBeVisible();
});

test("a student waits in line by themselves when the site is full", async ({ page, browser }) => {
  const title = `Rush ${id()}`;
  await makeTest(page, title, 30);
  const student = await newPage(browser);
  await signIn(student, "demo2", "26b001", DEMO);
  await openTest(student, title);
  let asked = 0;
  await student.route("**/api/exam/start", (route) => (++asked <= 2 ? route.fulfill({ status: 503, json: { error: "The site is very busy." } }) : route.continue()));
  await start(student);
  await expect(student.getByText("so you are in line")).toBeVisible();
  await shot(student, "in-line");
  await answer(student);
  await saved(student);
  expect(asked).toBe(3);
});
