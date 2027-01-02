import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { FIRST_LESSON } from "./lesson";

const PAGES = [
  "/",
  "/lessons",
  "/practice",
  FIRST_LESSON,
  "/practice/es-en-s02-u020-l1",
  "/unit-review/bn-en-s01-u01",
  "/progress",
  "/review",
  "/strengthen",
  "/vocabulary",
  "/placement",
  "/music",
  "/music/mi-familia",
  "/settings",
  "/move-progress",
  "/privacy",
  "/terms",
];

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(colorScheme, () => {
    // Movement is off so colours are measured at rest.
    test.use({ colorScheme, contextOptions: { reducedMotion: "reduce" } });

    for (const path of PAGES) {
      test(`${path} loads cleanly, fits the screen and is accessible`, async ({ page }) => {
        const problems: string[] = [];
        page.on("pageerror", (error) => problems.push(error.message));
        page.on("console", (message) => {
          if (message.type() === "error") problems.push(message.text());
        });

        const response = await page.goto(path);
        expect(response?.status()).toBe(200);
        await expect(page.getByRole("heading").first()).toBeVisible();
        await expect(page.getByText(/^Loading/)).toHaveCount(0);

        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(sideways).toBeLessThanOrEqual(0);

        const { violations } = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .analyze();
        expect(
          violations.map(({ id, nodes }) => `${id}: ${nodes.map((n) => n.target).join(" | ")}`),
        ).toEqual([]);
        expect(problems).toEqual([]);
      });
    }
  });
}
