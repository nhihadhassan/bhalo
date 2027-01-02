import { expect, test } from "@playwright/test";

import { FIRST_LESSON, playLesson } from "./lesson";

test("a guest finishes a lesson, keeps the progress, and can reset it", async ({ page }) => {
  await page.goto("/lessons");
  await page.locator(`a[href="${FIRST_LESSON}"]`).first().click();
  await expect(page).toHaveURL(FIRST_LESSON);

  expect(await playLesson(page)).toBeGreaterThan(3);

  await page.goto("/settings");
  const done = page.getByText("Bengali completed", { exact: true }).locator("..");
  await expect(done).toContainText("1 / 68");
  await page.reload();
  await expect(done).toContainText("1 / 68");

  await page.getByRole("button", { name: "Reset Bengali" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(done).toContainText("1 / 68");

  await page.getByRole("button", { name: "Reset Bengali" }).click();
  await page.getByRole("button", { name: "Yes, reset" }).click();
  await expect(done).toContainText("0 / 68");
  await page.reload();
  await expect(done).toContainText("0 / 68");
});

test("progress moves to another browser, and can be undone", async ({ browser, page }) => {
  await page.goto(FIRST_LESSON);
  await playLesson(page);
  await page.goto("/move-progress");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save a backup file" }).click();
  const backup = await (await download).path();

  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto("/move-progress");
  await other.getByLabel("Or choose a backup file").setInputFiles(backup);
  await expect(other.getByRole("row", { name: /Bengali lessons 0 1 1/ })).toBeVisible();

  await other.getByRole("button", { name: "Add this progress" }).click();
  await expect(other.getByText(/Your progress is here: 1 Bengali lesson/)).toBeVisible();
  await other.getByRole("button", { name: "Undo" }).click();
  await expect(other.getByText("This browser is back to how it was.")).toBeVisible();
  await context.close();
});
