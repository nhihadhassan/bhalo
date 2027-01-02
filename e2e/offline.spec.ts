import { expect, test } from "@playwright/test";

import { playLesson } from "./lesson";

// Playwright can only follow an offline copy in Chrome's engine.
test.skip(({ browserName }) => browserName !== "chromium", "Chrome's engine only");

test("lessons work offline, and no private reply is kept", async ({ context, page }) => {
  test.slow();
  await page.goto("/lessons");
  // Ready once the whole list has been saved.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.goto("/unit-review/bn-en-s01-u01");
  await expect(page.getByRole("button", { name: "Check" })).toBeVisible();

  // Every address in the offline copy, with what the server said about it.
  const kept = await page.evaluate(async () => {
    await fetch("/api/roleplay").catch(() => undefined);
    const found: { path: string; rule: string }[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const reply = await cache.match(request, { ignoreVary: true });
        found.push({
          path: new URL(request.url).pathname,
          rule: reply?.headers.get("cache-control") ?? "",
        });
      }
    }
    return found;
  });
  expect(kept.length).toBeGreaterThan(100);
  expect(kept.filter(({ path }) => path.startsWith("/api/"))).toEqual([]);
  expect(kept.filter(({ rule }) => /private|no-store/i.test(rule))).toEqual([]);

  await context.setOffline(true);

  // A lesson never opened before, played to the end.
  await page.goto("/practice/bn-en-s01-u01-l2");
  expect(await playLesson(page)).toBeGreaterThan(3);

  // A review page kept by visiting it once.
  await page.goto("/unit-review/bn-en-s01-u01");
  await expect(page.getByRole("button", { name: "Check" })).toBeVisible();
  await page.goto("/settings");
  await expect(
    page.getByText("Bengali completed", { exact: true }).locator(".."),
  ).toContainText("1 / 68");
});
