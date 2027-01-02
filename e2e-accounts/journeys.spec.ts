import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { installFakeClerk } from "./clerk";
import { sql, startEmpty } from "./database";

const GUEST_KEY = "learn-bengali-rachel-progress";
const LESSONS = ["bn-en-s01-u01-l1", "bn-en-s01-u01-l2", "bn-en-s01-u01-l3"];

test.beforeEach(startEmpty);

/** A browser of its own, with whatever it already learned as a guest. */
async function device(browser: Browser, learner: string, guest?: { lessons: string[]; xp: number }) {
  const { contextOptions } = test.info().project.use;
  const context = await browser.newContext({ ...test.info().project.use, ...contextOptions });
  const clerk = await installFakeClerk(context, learner);
  const page = await context.newPage();

  if (guest) {
    await page.goto("/settings");
    await put(page, GUEST_KEY, guest);
  }

  return { clerk, context, page };
}

const put = (page: Page, key: string, { lessons, xp }: { lessons: string[]; xp: number }) =>
  page.evaluate(
    ([name, completedLessons, points]) =>
      localStorage.setItem(
        name as string,
        JSON.stringify({
          activeCurriculumId: "bengali",
          byCurriculum: { bengali: { completedLessons, xp: points, lastActiveAt: new Date().toISOString() } },
        }),
      ),
    [key, lessons, xp] as const,
  );

const signIn = async (page: Page) => {
  await page.goto("/account");
  await page.getByRole("button", { name: "Test sign-in" }).click();
  await expect(page.getByText("Saved to your account")).toBeVisible();
};

const saveNow = async (page: Page) => {
  const saved = page.waitForResponse((reply) => reply.url().includes("/api/progress"));
  await page.getByRole("button", { name: "Save now" }).click();
  await saved;
  await expect(page.getByText("Saved to your account")).toBeVisible();
};

const inAccount = async (learner: string) => {
  const [row] = await sql`select progress from bhalo.progress where account_id = ${learner} and course_id = 'bengali'`;
  return row ? JSON.parse(row.progress) : null;
};

const shown = (page: Page) =>
  page.evaluate((guestKey) => {
    const who = localStorage.getItem("bhalo-account");
    const stored = localStorage.getItem(who ? `${guestKey}:${who}` : guestKey);
    return stored ? JSON.parse(stored).byCurriculum.bengali : null;
  }, GUEST_KEY);

test("guests load nothing from Clerk and send nothing", async ({ browser }) => {
  const { context, page } = await device(browser, "ann", { lessons: LESSONS.slice(0, 1), xp: 30 });
  const outside: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.hostname !== "localhost" || url.pathname.startsWith("/api/")) outside.push(request.url());
  });

  for (const path of ["/", "/lessons", "/settings", `/practice/${LESSONS[1]}`, "/privacy"]) {
    await page.goto(path, { waitUntil: "networkidle" });
  }

  expect(outside).toEqual([]);
  await context.close();
});

test("a guest's progress joins the account only when asked, then reaches another device", async ({ browser }) => {
  const phone = await device(browser, "ann", { lessons: LESSONS.slice(0, 2), xp: 60 });
  await signIn(phone.page);
  await expect(phone.page.getByText("2 lessons and 60 XP")).toBeVisible();
  expect(await inAccount("ann")).toBeNull();

  await phone.page.getByRole("button", { name: "Yes, add it" }).click();
  await expect(phone.page.getByText("Added to your account.")).toBeVisible();
  expect((await inAccount("ann")).xp).toBe(60);
  expect(await phone.page.evaluate((key) => localStorage.getItem(key), GUEST_KEY)).toBeNull();

  const laptop = await device(browser, "ann");
  await signIn(laptop.page);
  await laptop.page.goto("/settings");
  await expect(laptop.page.getByText("2 / 68")).toBeVisible();

  await phone.context.close();
  await laptop.context.close();
});

test("work done apart adds up, and a reset reaches both", async ({ browser }) => {
  const phone = await device(browser, "ann", { lessons: LESSONS.slice(0, 1), xp: 100 });
  await signIn(phone.page);
  await phone.page.getByRole("button", { name: "Yes, add it" }).click();
  await expect(phone.page.getByText("Added to your account.")).toBeVisible();
  const laptop = await device(browser, "ann");
  await signIn(laptop.page);

  const mine = `${GUEST_KEY}:ann`;
  await put(phone.page, mine, { lessons: [LESSONS[0], LESSONS[1]], xp: 150 });
  await put(laptop.page, mine, { lessons: [LESSONS[0], LESSONS[2]], xp: 130 });
  await saveNow(phone.page);
  await saveNow(laptop.page);
  await saveNow(phone.page);

  for (const { page } of [phone, laptop]) {
    const progress = await shown(page);
    expect(progress.xp).toBe(180);
    expect([...progress.completedLessons].sort()).toEqual(LESSONS);
  }

  await phone.page.goto("/settings");
  await phone.page.getByRole("button", { name: "Reset every course" }).click();
  await phone.page.getByRole("button", { name: "Yes, reset" }).click();
  await phone.page.goto("/account");
  await expect.poll(async () => (await inAccount("ann")).xp).toBe(0);
  await saveNow(laptop.page);
  expect((await shown(laptop.page)).completedLessons).toEqual([]);

  await phone.context.close();
  await laptop.context.close();
});

test("a lesson saves by itself in the background", async ({ browser }) => {
  const { context, page } = await device(browser, "ann");
  await signIn(page);
  await page.goto("/lessons");
  await page.waitForResponse((reply) => reply.url().includes("/api/progress"));
  await put(page, `${GUEST_KEY}:ann`, { lessons: LESSONS.slice(0, 1), xp: 40 });
  // Opening a lesson records the position, which is what starts the clock.
  await page.goto(`/practice/${LESSONS[1]}`);
  await expect.poll(async () => (await inAccount("ann"))?.xp, { timeout: 25_000 }).toBe(40);
  // Nothing reloads from here on, so only the timer can save this.
  await page.getByRole("button", { name: "Start" }).click();
  await expect
    .poll(async () => (await inAccount("ann"))?.lastStepIndex, { timeout: 25_000 })
    .toBeGreaterThan(0);
  await context.close();
});

test("two people sharing a device never mix", async ({ browser }) => {
  const { context, page } = await device(browser, "ann", { lessons: LESSONS.slice(0, 1), xp: 25 });
  await signIn(page);
  await page.getByRole("button", { name: "No, keep it separate" }).click();
  await put(page, `${GUEST_KEY}:ann`, { lessons: LESSONS.slice(0, 2), xp: 70 });
  await saveNow(page);

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("button", { name: "Test sign-in" })).toBeVisible();
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.filter((key) => key.includes("ann") || key === "bhalo-account")).toEqual([]);
  expect((await shown(page)).xp).toBe(25);

  await page.evaluate(() => ((window as unknown as { learner: string }).learner = "ben"));
  await page.getByRole("button", { name: "Test sign-in" }).click();
  await expect(page.getByText("ben@example.test")).toBeVisible();
  await expect(page.getByText("Saved to your account")).toBeVisible();
  expect((await shown(page))?.xp ?? 0).toBe(0);
  expect((await inAccount("ann")).xp).toBe(70);
  expect(await inAccount("ben")).toBeNull();
  await context.close();
});

test("signing out offline warns before anything is lost", async ({ browser }) => {
  const { context, page } = await device(browser, "ann");
  await signIn(page);
  await put(page, `${GUEST_KEY}:ann`, { lessons: LESSONS.slice(0, 1), xp: 40 });
  await context.setOffline(true);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByText("has not reached your account yet")).toBeVisible();
  await page.getByRole("button", { name: "Stay signed in" }).click();
  await context.setOffline(false);
  await saveNow(page);
  expect((await inAccount("ann")).xp).toBe(40);
  await context.close();
});

test("a sign-in that runs out keeps progress here and says so", async ({ browser }) => {
  const { context, page } = await device(browser, "ann");
  await signIn(page);
  await put(page, `${GUEST_KEY}:ann`, { lessons: LESSONS.slice(0, 1), xp: 40 });
  await page.evaluate(() => localStorage.removeItem("fake-clerk"));
  await page.goto("/lessons");
  await expect(page.getByText("You are signed out, so your progress is only on this device.")).toBeVisible();
  expect((await shown(page)).xp).toBe(40);

  await page.getByRole("link", { name: "Sign in again" }).click();
  await page.getByRole("button", { name: "Test sign-in" }).click();
  await expect.poll(async () => (await inAccount("ann"))?.xp).toBe(40);
  await context.close();
});

test("download, then delete from one device and see it on the other", async ({ browser }) => {
  const phone = await device(browser, "ann", { lessons: LESSONS.slice(0, 1), xp: 35 });
  await signIn(phone.page);
  await phone.page.getByRole("button", { name: "Yes, add it" }).click();
  await expect(phone.page.getByText("Added to your account.")).toBeVisible();
  const laptop = await device(browser, "ann");
  await signIn(laptop.page);

  const waiting = phone.page.waitForEvent("download");
  await phone.page.getByRole("button", { name: "Download my data" }).click();
  const chunks: Buffer[] = [];
  for await (const chunk of await (await waiting).createReadStream()) chunks.push(chunk as Buffer);
  const file = JSON.parse(Buffer.concat(chunks).toString());
  expect(file.email).toBe("ann@example.test");
  expect(file.courses.bengali.progress.xp).toBe(35);

  // Signed in a while ago, so it asks who they are first.
  await phone.page.evaluate(() => localStorage.setItem("fake-clerk", JSON.stringify({ id: "ann", proved: 60 })));
  await phone.page.getByRole("button", { name: "Delete my account" }).click();
  await phone.page.getByRole("button", { name: "Yes, delete everything" }).click();
  await phone.page.waitForURL("/");
  expect(phone.clerk.deleted).toEqual(["ann"]);
  expect(await sql`select 1 from bhalo.accounts`).toHaveLength(0);
  expect(await shown(phone.page)).toBeNull();

  await laptop.page.getByRole("button", { name: "Save now" }).click();
  await expect(laptop.page.getByText("This account was deleted from another device.")).toBeVisible();
  expect(await sql`select 1 from bhalo.accounts`).toHaveLength(0);

  await phone.context.close();
  await laptop.context.close();
});

test("when Bhalo is full, the newcomer's sign-in is removed and they stay a guest", async ({ browser }) => {
  await sql`update bhalo.settings set max_accounts = 0`;
  const { clerk, context, page } = await device(browser, "ann", { lessons: LESSONS.slice(0, 1), xp: 35 });
  await page.goto("/account");
  await page.getByRole("button", { name: "Test sign-in" }).click();
  await expect(page.getByText("Bhalo has no room for new accounts right now.")).toBeVisible();
  expect(clerk.deleted).toEqual(["ann"]);
  expect((await shown(page)).xp).toBe(35);
  await context.close();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`the account pages fit the screen and are accessible in ${colorScheme} mode`, async ({ browser }) => {
    const { context, page } = await device(browser, "ann", { lessons: LESSONS.slice(0, 1), xp: 35 });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });

    const check = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(violations.map((item) => [item.id, item.nodes.map((node) => node.target)])).toEqual([]);
    };

    await page.goto("/account");
    await expect(page.getByRole("button", { name: "Test sign-in" })).toBeVisible();
    await check();
    await page.getByRole("button", { name: "Test sign-in" }).click();
    await expect(page.getByText("Add this device’s progress")).toBeVisible();
    await page.getByRole("button", { name: "Delete my account" }).click();
    await check();
    for (const path of ["/settings", "/privacy", "/terms"]) {
      await page.goto(path);
      await check();
    }
    await context.close();
  });
}
