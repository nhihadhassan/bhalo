/**
 * Moving progress between addresses: nothing lost, nothing double-counted, and
 * nothing trusted.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import test from "node:test";
import { getCourseLessonIds } from "@/lib/course-index";
import {
  normalizeStore,
  readLatestStore,
  replaceStore,
  type ProgressStore,
} from "@/lib/progress-store";
import {
  fromText,
  hasProgress,
  mergeStores,
  summarize,
  toBackup,
  toCode,
  TransferError,
} from "@/lib/progress-transfer";
import type { CurriculumId, ProgressState } from "@/types/learning";

const lessonsOf = (courseId: CurriculumId) => [...getCourseLessonIds(courseId)];
const [bn1, bn2, bn3] = lessonsOf("bengali");
const [es1] = lessonsOf("spanish");

const storeOf = (
  byCurriculum: Record<string, Partial<ProgressState>>,
  activeCurriculumId: string = "bengali",
) => normalizeStore({ activeCurriculumId, byCurriculum });

const mistake = (id: string, createdAt: string, resolved = false) => ({
  id,
  exerciseId: `exercise-${id}`,
  lessonId: bn1,
  phraseId: "p-1",
  prompt: "Say hello",
  correctAnswer: "হ্যালো",
  wrongAnswer: "héllo 👋",
  resolved,
  createdAt,
});

const full = storeOf(
  {
    bengali: {
      completedLessons: [bn1, bn2],
      encounteredPhraseIds: ["p-1", "p-2"],
      xp: 340,
      gems: 50,
      streak: 9,
      streakRestoreAvailable: true,
      lastStreakBeforeMiss: 4,
      currentUnit: 2,
      lastPracticeDate: "2026-12-22",
      lastLessonId: bn3,
      lastStepIndex: 7,
      lastCorrectCount: 5,
      lastActiveAt: "2026-12-22T20:00:00.000Z",
      mistakes: [
        mistake("m2", "2026-12-22T10:00:00.000Z"),
        mistake("m1", "2026-12-20T10:00:00.000Z", true),
      ],
      skippedListening: [
        {
          id: "s1",
          exerciseId: "e",
          kind: "speaking",
          lessonId: bn1,
          prompt: "Listen",
          createdAt: "2026-12-21T10:00:00.000Z",
        },
      ],
      phraseMemory: {
        "p-1": {
          box: 3,
          dueAt: "2026-12-29T00:00:00.000Z",
          lastSeenAt: "2026-12-22T00:00:00.000Z",
          produced: 2,
        },
      },
      conceptMemory: {
        plural: { correct: 3, total: 4, lastSeenAt: "2026-12-22T00:00:00.000Z" },
      },
      practiceDays: ["2026-12-21", "2026-12-22"],
      answeredTotal: 40,
      answeredCorrect: 31,
    },
    spanish: { completedLessons: [es1], xp: 25 },
  },
  "spanish",
);
const empty = normalizeStore(null);
const bengali = (store: ProgressStore) => store.byCurriculum.bengali;
const rejects = (input: string, message: RegExp) =>
  assert.rejects(fromText(input), (problem) => {
    assert.ok(problem instanceof TransferError, String(problem));
    assert.match(problem.message, message);
    return true;
  });

test("code, link and backup file all carry everything", async () => {
  const transfer = { store: full, theme: "dark" as const };
  const code = await toCode(transfer);

  assert.match(code, /^bh1g\.[\w-]+$/);

  for (const input of [
    code,
    `https://bhalo.nhihadhassan.ca/move-progress#${code}`,
    `  ${code.slice(0, 40)}\n${code.slice(40)}\n`,
    toBackup(transfer),
  ]) {
    assert.deepEqual(await fromText(input), transfer);
  }

  assert.deepEqual(mergeStores(empty, full), full);
});

test("browsers without compression still make a working code", async () => {
  const original = globalThis.CompressionStream;

  Reflect.deleteProperty(globalThis, "CompressionStream");
  try {
    const code = await toCode({ store: full, theme: null });

    assert.match(code, /^bh1p\./);
    assert.deepEqual((await fromText(code)).store, full);
  } finally {
    globalThis.CompressionStream = original;
  }
});

test("bringing the same progress in again changes nothing", () => {
  const once = mergeStores(empty, full);

  assert.deepEqual(mergeStores(once, full), once);
});

test("two devices combine to the same progress in either order", () => {
  const other = storeOf({
    bengali: {
      completedLessons: [bn3],
      xp: 500,
      gems: 25,
      streak: 1,
      currentUnit: 1,
      lastPracticeDate: "2026-12-23",
      lastLessonId: bn1,
      lastStepIndex: 2,
      lastActiveAt: "2026-12-23T08:00:00.000Z",
      mistakes: [
        mistake("m3", "2026-12-23T08:00:00.000Z"),
        mistake("m2", "2026-12-22T10:00:00.000Z", true),
      ],
      phraseMemory: {
        "p-1": {
          box: 2,
          dueAt: "2026-12-26T00:00:00.000Z",
          lastSeenAt: "2026-12-23T00:00:00.000Z",
        },
        "p-9": {
          box: 1,
          dueAt: "2026-12-24T00:00:00.000Z",
          lastSeenAt: "2026-12-23T00:00:00.000Z",
        },
      },
      practiceDays: ["2026-12-22", "2026-12-23"],
      answeredTotal: 12,
      answeredCorrect: 12,
    },
  });
  const merged = bengali(mergeStores(other, full));
  const reversed = bengali(mergeStores(full, other));

  assert.deepEqual([...merged.completedLessons].sort(), [bn1, bn2, bn3].sort());
  assert.equal(merged.xp, 500);
  assert.equal(merged.gems, 50);
  // Practiced at the new address today, moved yesterday's streak across after.
  assert.equal(merged.streak, 10);
  assert.equal(merged.lastPracticeDate, "2026-12-23");
  assert.deepEqual([merged.lastLessonId, merged.lastStepIndex], [bn1, 2]);
  assert.deepEqual(
    merged.mistakes.map(({ id, resolved }) => [id, resolved]),
    [["m3", false], ["m2", true], ["m1", true]],
  );
  // The later review wins, but having once produced the phrase is not lost.
  assert.deepEqual(merged.phraseMemory["p-1"], {
    box: 2,
    dueAt: "2026-12-26T00:00:00.000Z",
    lastSeenAt: "2026-12-23T00:00:00.000Z",
    produced: 2,
  });
  assert.ok(merged.phraseMemory["p-9"]);
  assert.deepEqual(merged.practiceDays, ["2026-12-21", "2026-12-22", "2026-12-23"]);
  assert.deepEqual([merged.answeredTotal, merged.answeredCorrect], [40, 31]);

  const sorted = (progress: ProgressState) => ({
    ...progress,
    completedLessons: [...progress.completedLessons].sort(),
    encounteredPhraseIds: [...progress.encounteredPhraseIds].sort(),
  });
  assert.deepEqual(sorted(reversed), sorted(merged));
});

test("a streak that really broke is not joined up", () => {
  const later = storeOf({
    bengali: { xp: 5, streak: 1, lastPracticeDate: "2026-12-30" },
  });

  assert.equal(bengali(mergeStores(later, full)).streak, 1);
});

test("the open course only changes when nothing was here before", () => {
  const here = storeOf({ bengali: { xp: 5 } });

  assert.equal(mergeStores(empty, full).activeCurriculumId, "spanish");
  assert.equal(mergeStores(here, full).activeCurriculumId, "bengali");
});

test("damaged, foreign, empty and oversized input is refused", async () => {
  const code = await toCode({ store: full, theme: null });
  const pack = (value: unknown) => JSON.stringify(value);

  await rejects("", /Paste/);
  await rejects("hello", /incomplete or damaged/);
  await rejects(code.slice(0, -9), /incomplete or damaged/);
  await rejects(code.slice(0, 60) + "AAAA" + code.slice(64), /incomplete or damaged/);
  await rejects(pack({ app: "geomaster", v: 1, data: {} }), /not Bhalo/);
  await rejects(pack({ app: "bhalo", v: 2, data: {} }), /different version/);
  await rejects(pack({ app: "bhalo", v: 1, data: empty }), /no saved progress/);
  await rejects("x".repeat(5_000_001), /too large/);

  // A small code that unpacks to something enormous.
  const bomb = await new Response(
    new Blob(["a".repeat(6_000_000)])
      .stream()
      .pipeThrough(new CompressionStream("gzip")),
  ).arrayBuffer();
  await rejects(
    `bh1g.${Buffer.from(bomb).toString("base64url")}`,
    /incomplete or damaged/,
  );
});

test("bad values are dropped and good ones beside them survive", async () => {
  const { store, theme } = await fromText(`{
    "app": "bhalo", "v": 1, "theme": "neon",
    "data": { "activeCurriculumId": "nope", "byCurriculum": {
      "__proto__": { "xp": 1 },
      "bengali": {
        "completedLessons": ["${bn1}", "${bn1}", 7, null],
        "xp": 50, "gems": -5, "streak": "many", "currentUnit": 0,
        "lastPracticeDate": "yesterday", "practiceDays": ["2026-12-01", {}],
        "answeredTotal": 2, "answeredCorrect": 9,
        "mistakes": [{ "id": {} }, ${JSON.stringify(mistake("ok", "2026-12-01T00:00:00.000Z"))}],
        "phraseMemory": {
          "__proto__": { "box": 1 },
          "bad": { "box": "3" },
          "high": { "box": 99, "dueAt": "2026-12-01", "lastSeenAt": "2026-12-01" }
        }
      }
    } } }`);
  const progress = bengali(store);

  assert.equal(theme, null);
  assert.equal(store.activeCurriculumId, "bengali");
  assert.deepEqual(progress.completedLessons, [bn1]);
  assert.deepEqual(
    [progress.xp, progress.gems, progress.streak, progress.currentUnit],
    [50, 0, 0, 1],
  );
  assert.equal(progress.lastPracticeDate, null);
  assert.deepEqual(progress.practiceDays, ["2026-12-01"]);
  assert.equal(progress.answeredCorrect, 2);
  assert.deepEqual(progress.mistakes.map(({ id }) => id), ["ok"]);
  assert.deepEqual(Object.keys(progress.phraseMemory), ["high"]);
  assert.equal(progress.phraseMemory.high.box, 5);
  assert.equal(({} as { xp?: number }).xp, undefined);
});

test("a retired course's progress still moves", async () => {
  const store = storeOf({ "retired-course": { xp: 9 } });
  const moved = await fromText(await toCode({ store, theme: null }));

  assert.ok(hasProgress(moved.store));
  assert.equal(summarize(moved.store).xp, 9);
});

test("saving verifies, undoes exactly, and never pretends", () => {
  const KEY = "learn-bengali-rachel-progress";
  const values = new Map<string, string>();
  let storageFull = false;
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => void values.delete(key),
    setItem: (key: string, value: string) => {
      if (storageFull) {
        throw new Error("QuotaExceededError");
      }
      values.set(key, value);
    },
  };

  Object.assign(globalThis, { window: { localStorage } });
  try {
    // An original Bengali-only save, which undo must restore byte for byte.
    const old = `{"xp": 12, "completedLessons": ["${bn1}"]}`;

    values.set(KEY, old);
    assert.equal(bengali(readLatestStore()).xp, 12);

    storageFull = true;
    assert.throws(() => replaceStore(full));
    assert.equal(values.get(KEY), old);
    assert.equal(bengali(readLatestStore()).xp, 12);

    storageFull = false;
    const undo = replaceStore(mergeStores(readLatestStore(), full));

    assert.equal(bengali(readLatestStore()).xp, 340);
    undo();
    assert.equal(values.get(KEY), old);
    assert.equal(bengali(readLatestStore()).xp, 12);

    // Saved by another page while this one was asleep: adopted, not overwritten.
    values.set(KEY, JSON.stringify(full));
    assert.equal(bengali(readLatestStore()).xp, 340);
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
});
