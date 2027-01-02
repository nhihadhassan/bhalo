import { expect, type Page } from "@playwright/test";

export const FIRST_LESSON = "/practice/bn-en-s01-u01-l1";

const MOVE_ON =
  /^(Start|Practice it|Try it|Work it out|I understood it|I said it|Continue|Finish)$/;
const NOT_ANSWERS =
  /^(Check|Play |Audio unavailable|Show English|Hide English|Skip)/;

/**
 * Plays a lesson to the end the way a learner taps through one. The answer is
 * simply the last one offered, so some are wrong, as in any real lesson.
 * Returns how many questions were answered.
 */
export async function playLesson(page: Page): Promise<number> {
  const main = page.getByRole("main");
  const done = page.getByRole("heading", { name: /^(Lesson|Practice) complete/ });
  const check = main.getByRole("button", { name: "Check", exact: true });
  const moveOn = main.getByRole("button", { name: MOVE_ON });
  const answers = main
    .getByRole("button", { disabled: false })
    .filter({ hasNotText: MOVE_ON })
    .and(main.locator("button:not([aria-label])"))
    .filter({ hasNotText: NOT_ANSWERS });
  let answered = 0;

  for (let step = 0; step < 150; step += 1) {
    await expect(done.or(moveOn).or(answers).first()).toBeVisible();

    if (await done.isVisible()) {
      return answered;
    }

    if (await moveOn.isVisible()) {
      await moveOn.click();
      continue;
    }

    answered += 1;

    if (await check.isVisible()) {
      const typed = main.getByRole("textbox");

      if (await typed.isVisible()) {
        await typed.fill("apni");
      }
      // From the end, so a word already placed is never tapped back out.
      for (let tap = 0; tap < 20 && (await check.isDisabled()); tap += 1) {
        await answers.last().click();
      }
      await check.click();
    } else {
      await matchPairs();
    }
    await expect(moveOn).toBeVisible();
  }

  throw new Error("The lesson never finished.");

  /** Left tiles come first, then right: try each pairing until all match. */
  async function matchPairs() {
    const words = await answers.allInnerTexts();
    const half = words.length / 2;

    for (const left of words.slice(0, half)) {
      for (const right of words.slice(half)) {
        const leftTile = answers.filter({ hasText: left }).first();
        const rightTile = answers.filter({ hasText: right }).last();

        if ((await moveOn.isVisible()) || (await rightTile.count()) === 0) {
          continue;
        }
        if ((await leftTile.count()) === 0) {
          break;
        }
        await leftTile.click();
        await rightTile.click();
      }
    }
  }
}
