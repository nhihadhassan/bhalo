import { expect, test } from "@playwright/test";

test("with accounts off, nothing offers or accepts one", async ({ page, request }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in or sign up" })).toHaveCount(0);

  await page.goto("/account");
  await expect(page.getByText("Accounts are not available here yet.")).toBeVisible();
  await page.goto("/privacy");
  await expect(page.getByText("Clerk")).toHaveCount(0);

  for (const [method, path] of [
    ["GET", "/api/progress"],
    ["PUT", "/api/progress"],
    ["POST", "/api/account"],
    ["DELETE", "/api/account"],
  ]) {
    expect((await request.fetch(path, { method })).status(), `${method} ${path}`).toBe(404);
  }
});
