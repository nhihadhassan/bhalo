/**
 * Two devices, one account: everything learned adds up, nothing counts twice,
 * and a reset reaches both.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import test from "node:test";
import { emptyProgress } from "@/lib/progress-check";
import { mergeStores } from "@/lib/progress-transfer";
import {
  addChanges,
  newCourseSync,
  syncAll,
  type CourseSync,
  type SavedCourse,
  type SaveRequest,
} from "@/lib/progress-sync";
import type { CurriculumId, ProgressState } from "@/types/learning";

const course = "bengali" as CurriculumId;
const at = (minute: number) => new Date(Date.UTC(2027, 0, 1, 0, minute)).toISOString();
const clone = <T>(value: T): T => structuredClone(value);

/** The account's side, with the same rules as the real one. */
function account() {
  const courses = new Map<string, SavedCourse>();

  return {
    courses,
    pull: (known: Record<string, number>) =>
      clone(
        Object.fromEntries(
          [...courses].filter(([id, saved]) => saved.revision !== known[id]),
        ),
      ) as Partial<Record<CurriculumId, SavedCourse>>,
    save: (request: SaveRequest) => {
      const now = courses.get(request.course);

      if ((now?.revision ?? 0) !== request.revision) {
        return { saved: false, current: clone(now!) };
      }

      const current = {
        progress: clone(request.progress),
        revision: request.revision + 1,
        generation: (now?.generation ?? 0) + (request.replace && now ? 1 : 0),
        saves: [request.saveId, ...(now?.saves ?? [])],
      };
      courses.set(request.course, current);

      return { saved: true, current: clone(current) };
    },
  };
}

let nextId = 0;

type Network = (step: "pull" | "save") => "ok" | "lost-before" | "lost-after" | "late";

function device(server: ReturnType<typeof account>, drops?: (ids: string[]) => string[]) {
  let progress = emptyProgress();
  let sync: CourseSync = newCourseSync();
  let network: Network = () => "ok";
  let during: (() => void) | null = null;
  let late: (() => void) | null = null;

  const call = async <T>(step: "pull" | "save", run: () => T): Promise<T> => {
    await Promise.resolve();
    const fate = network(step);
    if (fate === "late") late = run;
    if (fate === "lost-before" || fate === "late") throw new Error("offline");
    const result = run();
    during?.();
    during = null;
    await Promise.resolve();
    if (fate === "lost-after") throw new Error("offline");
    return result;
  };

  return {
    get progress() {
      return progress;
    },
    change(edit: (now: ProgressState) => Partial<ProgressState>) {
      progress = { ...progress, ...edit(progress) };
    },
    reset() {
      progress = emptyProgress();
      sync = { ...sync, replace: `reset-${(nextId += 1)}` };
    },
    setNetwork(next: Network) {
      network = next;
    },
    /** A save the device gave up on reaches the account after all. */
    deliverLate() {
      late?.();
      late = null;
    },
    whileSaving(run: () => void) {
      during = run;
    },
    sync: () =>
      syncAll({
        courses: [course],
        pull: (known) => call("pull", () => server.pull(known)),
        save: (request) => call("save", () => server.save(clone(request))),
        readProgress: () => progress,
        writeProgress: (_, next) => {
          progress = drops
            ? { ...next, completedLessons: drops(next.completedLessons) }
            : next;
        },
        readSync: () => clone(sync),
        writeSync: (_, next) => {
          sync = clone(next);
        },
        newId: () => `save-${(nextId += 1)}`,
      }),
  };
}

const lesson = (id: string, xp = 10) => (now: ProgressState): Partial<ProgressState> => ({
  completedLessons: [...now.completedLessons, id],
  xp: now.xp + xp,
  gems: now.gems + 25,
  answeredTotal: now.answeredTotal + 4,
  answeredCorrect: now.answeredCorrect + 3,
});

async function pair() {
  const server = account();
  const phone = device(server);
  const laptop = device(server);

  phone.change(lesson("a", 100));
  await phone.sync();
  await laptop.sync();

  return { server, phone, laptop };
}

test("a new device receives everything", async () => {
  const { phone, laptop } = await pair();

  assert.deepEqual(laptop.progress, phone.progress);
});

test("lessons done offline on two devices add up", async () => {
  const { phone, laptop } = await pair();

  phone.change(lesson("b", 50));
  laptop.change(lesson("c", 30));
  await phone.sync();
  await laptop.sync();
  await phone.sync();

  assert.deepEqual(phone.progress, laptop.progress);
  assert.deepEqual(phone.progress.completedLessons, ["a", "b", "c"]);
  assert.equal(phone.progress.xp, 180);
  assert.equal(phone.progress.gems, 75);
  assert.equal(phone.progress.answeredTotal, 12);
  assert.equal(phone.progress.answeredCorrect, 9);
});

test("a save whose reply was lost is not counted twice", async () => {
  const { server, phone, laptop } = await pair();

  phone.change(lesson("b", 50));
  phone.setNetwork((step) => (step === "save" ? "lost-after" : "ok"));
  await assert.rejects(phone.sync());
  // More on both devices before the phone hears back.
  phone.change(lesson("c", 5));
  await laptop.sync();
  laptop.change(lesson("d", 30));
  await laptop.sync();
  phone.setNetwork(() => "ok");
  await phone.sync();
  await laptop.sync();

  assert.equal(server.courses.get(course)?.progress.xp, 185);
  assert.deepEqual(phone.progress, laptop.progress);
  assert.deepEqual([...phone.progress.completedLessons].sort(), ["a", "b", "c", "d"]);
});

test("a slow save that lands after the device looked again is not counted twice", async () => {
  const { server, phone } = await pair();

  phone.change(lesson("b", 50));
  phone.setNetwork((step) => (step === "save" ? "late" : "ok"));
  await assert.rejects(phone.sync());
  phone.change(lesson("c", 5));
  phone.setNetwork((step) => {
    if (step === "pull") phone.whileSaving(() => phone.deliverLate());
    return "ok";
  });
  await phone.sync();

  assert.equal(server.courses.get(course)?.progress.xp, 155);
  assert.equal(phone.progress.xp, 155);
});

test("an answer given while a save is on its way is kept and sent next", async () => {
  const { phone, laptop } = await pair();

  phone.change(lesson("b", 50));
  phone.setNetwork((step) => {
    if (step === "save") phone.whileSaving(() => phone.change(lesson("c", 7)));
    return "ok";
  });
  await phone.sync();
  phone.setNetwork(() => "ok");
  assert.equal(phone.progress.xp, 157);
  await phone.sync();
  await laptop.sync();

  assert.equal(laptop.progress.xp, 157);
});

test("a reset reaches the other device, which keeps only what it did since", async () => {
  const { phone, laptop } = await pair();

  phone.change(() => ({ streak: 9, lastPracticeDate: "2027-01-01", practiceDays: ["2027-01-01"] }));
  await phone.sync();
  await laptop.sync();
  laptop.change((now) => ({
    ...lesson("b", 30)(now),
    streak: 10,
    lastPracticeDate: "2027-01-02",
    practiceDays: [...now.practiceDays, "2027-01-02"],
  }));
  phone.reset();
  await phone.sync();
  await laptop.sync();
  await phone.sync();

  assert.deepEqual(laptop.progress.completedLessons, ["b"]);
  assert.equal(laptop.progress.xp, 30);
  assert.equal(laptop.progress.streak, 1);
  assert.deepEqual(phone.progress, laptop.progress);
});

test("a reset whose reply was lost happens once", async () => {
  const { phone, laptop } = await pair();

  phone.reset();
  phone.setNetwork((step) => (step === "save" ? "lost-after" : "ok"));
  await assert.rejects(phone.sync());
  await laptop.sync();
  laptop.change(lesson("b", 30));
  await laptop.sync();
  phone.setNetwork(() => "ok");
  await phone.sync();

  assert.deepEqual(phone.progress.completedLessons, ["b"]);
  assert.equal(phone.progress.xp, 30);
});

test("an older copy of the app cannot remove lessons it does not know", async () => {
  const server = account();
  const phone = device(server);
  const old = device(server, (ids) => ids.filter((id) => id !== "new"));

  phone.change(lesson("new"));
  await phone.sync();
  await old.sync();
  assert.deepEqual(old.progress.completedLessons, []);
  old.change(lesson("a"));
  await old.sync();
  old.change(lesson("b"));
  await old.sync();
  await phone.sync();

  assert.deepEqual([...phone.progress.completedLessons].sort(), ["a", "b", "new"]);
});

test("nothing to say means nothing is sent", async () => {
  const { server, phone, laptop } = await pair();

  await phone.sync();
  await laptop.sync();
  await device(server).sync();

  assert.equal(server.courses.get(course)?.revision, 1);
});

test("adding a guest's progress twice changes nothing", async () => {
  const { server, phone } = await pair();
  const guest = { ...emptyProgress(), ...lesson("g", 300)(emptyProgress()) };
  const asStore = (progress: ProgressState) =>
    ({ activeCurriculumId: course, byCurriculum: { bengali: progress } }) as Parameters<
      typeof mergeStores
    >[0];
  const add = () =>
    phone.change((now) => mergeStores(asStore(now), asStore(guest)).byCurriculum[course]);

  add();
  await phone.sync();
  const once = clone(server.courses.get(course));
  add();
  await phone.sync();

  assert.deepEqual(server.courses.get(course), once);
  assert.equal(phone.progress.xp, 300);
  assert.deepEqual(phone.progress.completedLessons, ["a", "g"]);
});

test("finished reviews, spent gems and fixed mistakes carry over", () => {
  const base = {
    ...emptyProgress(),
    gems: 500,
    skippedListening: [
      { id: "s1", exerciseId: "e", lessonId: "a", prompt: "?", createdAt: at(1) },
      { id: "s2", exerciseId: "f", lessonId: "a", prompt: "?", createdAt: at(2) },
    ],
    mistakes: [
      { id: "m1", exerciseId: "e", lessonId: "a", prompt: "?", correctAnswer: "x", wrongAnswer: "y", resolved: false, createdAt: at(1) },
    ],
    phraseMemory: { p: { box: 1, dueAt: at(5), lastSeenAt: at(1), produced: 1 } },
    conceptMemory: { c: { correct: 1, total: 2, lastSeenAt: at(1) } },
  } satisfies ProgressState;
  const mine: ProgressState = {
    ...base,
    gems: 100,
    skippedListening: [base.skippedListening[1]],
    mistakes: [{ ...base.mistakes[0], resolved: true }],
    phraseMemory: { p: { box: 2, dueAt: at(90), lastSeenAt: at(9), produced: 2 } },
    conceptMemory: { c: { correct: 2, total: 3, lastSeenAt: at(9) } },
  };
  const theirs: ProgressState = {
    ...base,
    gems: 525,
    phraseMemory: { p: { box: 0, dueAt: at(20), lastSeenAt: at(12), produced: 2 } },
    conceptMemory: { c: { correct: 1, total: 4, lastSeenAt: at(12) } },
  };
  const both = addChanges(base, mine, theirs);

  assert.equal(both.gems, 125);
  assert.deepEqual(both.skippedListening.map((item) => item.id), ["s2"]);
  assert.equal(both.mistakes[0].resolved, true);
  assert.deepEqual(both.phraseMemory.p, { box: 0, dueAt: at(20), lastSeenAt: at(12), produced: 3 });
  assert.deepEqual(both.conceptMemory.c, { correct: 2, total: 5, lastSeenAt: at(12) });
});

test("three devices on a bad connection still agree on every count", async () => {
  // A fixed sequence, so a failure can be repeated.
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };

  for (let round = 0; round < 300; round += 1) {
    const server = account();
    const devices = [device(server), device(server), device(server)];
    const done: string[] = [];
    let xp = 0;

    devices.forEach((item) =>
      item.setNetwork(() => {
        const luck = random();
        return luck < 0.2 ? "lost-before" : luck < 0.45 ? "lost-after" : "ok";
      }),
    );

    for (let step = 0; step < 25; step += 1) {
      const item = devices[Math.floor(random() * 3)];

      if (random() < 0.5) {
        const gain = 1 + Math.floor(random() * 50);
        done.push(`l${step}`);
        xp += gain;
        item.change(lesson(`l${step}`, gain));
      } else if (random() < 0.5) {
        await item.sync().catch(() => {});
      } else {
        // Two at once, so they race for the same revision.
        await Promise.all(devices.slice(0, 2).map((each) => each.sync().catch(() => {})));
      }
    }

    devices.forEach((item) => item.setNetwork(() => "ok"));
    for (const item of [...devices, ...devices]) await item.sync();

    for (const item of devices) {
      assert.equal(item.progress.xp, xp, `round ${round}`);
      assert.equal(item.progress.answeredTotal, done.length * 4);
      assert.deepEqual([...item.progress.completedLessons].sort(), [...done].sort());
    }
  }
});
