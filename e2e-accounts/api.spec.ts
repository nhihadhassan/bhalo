import { generateKeyPairSync } from "node:crypto";
import { expect, test } from "@playwright/test";
import { ORIGIN, pass } from "./clerk";
import { sql, startEmpty } from "./database";

test.skip(({ browserName }) => browserName !== "chromium", "No browser is involved");
test.beforeEach(startEmpty);

const ask = async (method: string, path: string, token?: string, body?: unknown) => {
  const response = await fetch(`${ORIGIN}${path}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });

  return { status: response.status, headers: response.headers, body: await response.json() };
};

const saving = (change: object = {}) => ({
  course: "bengali",
  revision: 0,
  saveId: "save-0001",
  replace: false,
  progress: { completedLessons: ["bn-en-s01-u01-l1"], xp: 10 },
  ...change,
});

test("only a genuine pass made for this site gets in", async () => {
  const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  const passes = {
    missing: undefined,
    nonsense: "abc",
    "signed by someone else": await pass("ann", { key: stranger }),
    "made for another site": await pass("ann", { claims: { azp: "https://example.com" } }),
    "made for no site": await pass("ann", { claims: { azp: undefined } }),
    "from another sign-in service": await pass("ann", { issuer: "https://clerk.other.test" }),
    "not finished signing in": await pass("ann", { claims: { sts: "pending" } }),
    expired: await pass("ann", { expires: Math.floor(Date.now() / 1000) - 30 }),
    unsigned: `${btoa('{"alg":"none"}')}.${btoa('{"sub":"ann"}')}.`,
  };

  for (const [name, token] of Object.entries(passes)) {
    for (const [method, path] of [
      ["GET", "/api/progress"],
      ["PUT", "/api/progress"],
      ["POST", "/api/account"],
      ["DELETE", "/api/account"],
    ]) {
      const reply = await ask(method, path, token);
      expect(reply.status, `${name}: ${method} ${path}`).toBe(401);
    }
  }

  expect(await sql`select id from bhalo.accounts`).toHaveLength(0);
});

test("one learner can neither see nor change another's progress", async () => {
  const [ann, ben] = [await pass("ann"), await pass("ben")];
  await ask("POST", "/api/account", ann);
  await ask("POST", "/api/account", ben);
  await ask("PUT", "/api/progress", ann, saving());
  await ask("PUT", "/api/progress", ben, saving({ progress: { xp: 99 } }));
  await ask("DELETE", "/api/account", ben);

  const reply = await ask("GET", "/api/progress", ann);
  expect(reply.headers.get("cache-control")).toContain("no-store");
  expect(Object.keys(reply.body.courses)).toEqual(["bengali"]);
  expect(reply.body.courses.bengali.progress.xp).toBe(10);
  expect((await ask("GET", "/api/progress", ben)).body.code).toBe("no_account");
});

test("no more than ten people fit, even all at once", async () => {
  const replies = await Promise.all(
    Array.from({ length: 14 }, async (_, index) => ask("POST", "/api/account", await pass(`p${index}`))),
  );

  expect(replies.filter((reply) => reply.status === 200)).toHaveLength(10);
  expect(replies.filter((reply) => reply.body.code === "full")).toHaveLength(4);
  expect(await sql`select id from bhalo.accounts`).toHaveLength(10);

  // Someone who already has a place keeps it.
  const [{ id }] = await sql`select id from bhalo.accounts limit 1`;
  expect((await ask("POST", "/api/account", await pass(id))).status).toBe(200);
});

test("two devices saving at once cannot overwrite each other", async () => {
  const ann = await pass("ann");
  await ask("POST", "/api/account", ann);

  for (const revision of [0, 1]) {
    const replies = await Promise.all(
      ["one", "two", "three"].map((device) =>
        ask("PUT", "/api/progress", ann, saving({ revision, saveId: `save-${revision}-${device}` })),
      ),
    );
    const winners = replies.filter((reply) => reply.body.saved);

    expect(winners).toHaveLength(1);
    for (const reply of replies) {
      expect(reply.body.current.revision).toBe(revision + 1);
      expect(reply.body.current.saves[0]).toBe(winners[0].body.current.saves[0]);
    }
  }
});

test("only what changed is sent, and a reset is counted", async () => {
  const ann = await pass("ann");
  await ask("POST", "/api/account", ann);
  await ask("PUT", "/api/progress", ann, saving());

  expect((await ask("GET", "/api/progress?known=bengali.1", ann)).body.courses).toEqual({});
  const reset = await ask("PUT", "/api/progress", ann, saving({ revision: 1, saveId: "save-0002", replace: true, progress: {} }));
  expect(reset.body.current.generation).toBe(1);
  expect(reset.body.current.saves).toEqual(["save-0002", "save-0001"]);
  expect(Object.keys((await ask("GET", "/api/progress?known=bengali.1", ann)).body.courses)).toEqual(["bengali"]);
});

test("nonsense, oversized and endless saves are refused", async () => {
  const ann = await pass("ann");
  expect((await ask("PUT", "/api/progress", ann, saving())).body.code).toBe("no_account");
  await ask("POST", "/api/account", ann);

  for (const wrong of ["{", "null", saving({ course: "klingon" }), saving({ revision: -1 }), saving({ saveId: "x" }), saving({ replace: "no" }), saving({ progress: 5 })]) {
    expect((await ask("PUT", "/api/progress", ann, wrong)).status).toBe(400);
  }
  expect((await ask("PUT", "/api/progress", ann, "x".repeat(1_600_000))).status).toBe(413);

  await ask("PUT", "/api/progress", ann, saving({ progress: { xp: 5, extra: "<script>", mistakes: ["bad"] } }));
  const { progress } = (await ask("GET", "/api/progress", ann)).body.courses.bengali;
  expect(progress).not.toHaveProperty("extra");
  expect(progress.mistakes).toEqual([]);

  await sql`update bhalo.settings set max_saves_day = 2`;
  expect((await ask("PUT", "/api/progress", ann, saving({ revision: 1, saveId: "save-0002" }))).status).toBe(200);
  expect((await ask("PUT", "/api/progress", ann, saving({ revision: 2, saveId: "save-0003" }))).status).toBe(429);
});

test("deleting needs a recent password or code, and removes everything", async () => {
  const ann = await pass("ann");
  await ask("POST", "/api/account", ann);
  await ask("PUT", "/api/progress", ann, saving());

  for (const fva of [[11, -1], [-1, -1], undefined]) {
    const reply = await ask("DELETE", "/api/account", await pass("ann", { claims: { fva } }));
    expect(reply.status).toBe(403);
    expect(reply.body.clerk_error.reason).toBe("reverification-error");
  }
  expect(await sql`select 1 from bhalo.progress`).toHaveLength(1);

  expect((await ask("DELETE", "/api/account", ann)).body).toEqual({ deleted: true });
  expect(await sql`select 1 from bhalo.progress`).toHaveLength(0);
  expect((await ask("DELETE", "/api/account", ann)).status).toBe(200);
});
