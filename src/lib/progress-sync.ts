/**
 * Keeps one account's progress the same on every device.
 *
 * Each device remembers what the account held when they last agreed (the base).
 * What it did since then is the difference between that and its own progress,
 * and only that difference is added to what the account holds now. So lessons
 * done offline on two devices add up, and nothing is counted twice.
 */
import { emptyProgress } from "@/lib/progress-check";
import { appendPracticeDays } from "@/lib/progress-store";
import {
  isStarted,
  mergeById,
  mergePhrase,
  mergeStreak,
  type Streak,
} from "@/lib/progress-transfer";
import type { CurriculumId, ProgressState } from "@/types/learning";

/** One course as the account holds it. */
export type SavedCourse = {
  progress: ProgressState;
  /** Goes up with every save. */
  revision: number;
  /** Goes up when a learner resets the course. */
  generation: number;
  /** The latest saves it contains, so a save whose reply was lost is recognised. */
  saves: string[];
};

/** A save whose reply has not arrived. It may or may not have reached the account. */
type Attempt = {
  id: string;
  sent: ProgressState;
  generation: number;
  replace: string | null;
};

/** What this device remembers about one course between syncs. */
export type CourseSync = {
  base: ProgressState;
  revision: number;
  generation: number;
  attempts: Attempt[];
  /** Set by a reset: the next save takes the account's place instead of adding to it. */
  replace: string | null;
};

export type SaveRequest = {
  course: CurriculumId;
  revision: number;
  saveId: string;
  replace: boolean;
  progress: ProgressState;
};

export type SyncPorts = {
  /** Every saved course that changed since the revisions given. */
  pull: (known: Record<string, number>) => Promise<Partial<Record<CurriculumId, SavedCourse>>>;
  /** `saved` is false when another device saved first; `current` is what the account holds. */
  save: (request: SaveRequest) => Promise<{ saved: boolean; current: SavedCourse }>;
  courses: readonly CurriculumId[];
  readProgress: (course: CurriculumId) => ProgressState;
  writeProgress: (course: CurriculumId, progress: ProgressState) => void;
  readSync: (course: CurriculumId) => CourseSync;
  writeSync: (course: CurriculumId, sync: CourseSync) => void;
  newId: () => string;
};

export const newCourseSync = (): CourseSync => ({
  base: emptyProgress(),
  revision: 0,
  generation: 0,
  attempts: [],
  replace: null,
});

/** Equal by value, whatever order the keys are in. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }

  if (typeof a !== "object" || typeof b !== "object" || !a || !b) {
    return false;
  }

  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }

  const keys = Object.keys(a);

  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.hasOwn(b, key) &&
        same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
}

const without = (items: string[], remove: string[]) => {
  const gone = new Set(remove);

  return items.filter((item) => !gone.has(item));
};

/** How much a count went up here. These never go down except by a reset. */
const gained = (now: number, before = 0) => Math.max(0, now - before);

const streakOf = (progress: ProgressState): Streak => ({
  streak: progress.streak,
  streakRestoreAvailable: progress.streakRestoreAvailable,
  lastStreakBeforeMiss: progress.lastStreakBeforeMiss,
  lastPracticeDate: progress.lastPracticeDate,
});

const DAY_MS = 24 * 60 * 60 * 1000;

/** The streak made only of days practised since a reset somewhere else. */
const streakSinceReset = (days: string[]): Streak => {
  const sorted = [...days].sort();
  let streak = sorted.length > 0 ? 1 : 0;

  while (
    streak > 0 &&
    streak < sorted.length &&
    Date.parse(sorted[sorted.length - streak]) -
      Date.parse(sorted[sorted.length - streak - 1]) ===
      DAY_MS
  ) {
    streak += 1;
  }

  return {
    streak,
    streakRestoreAvailable: false,
    lastStreakBeforeMiss: 0,
    lastPracticeDate: sorted.at(-1) ?? null,
  };
};

/**
 * The account's progress plus what this device did since `base`.
 *
 * Things are only ever added. A missing lesson or phrase is not a removal: an
 * older copy of the app drops lessons it does not know, and must not take them
 * away from everyone else. Resets are saved separately, as a replacement.
 */
export function addChanges(
  base: ProgressState,
  local: ProgressState,
  account: ProgressState,
  wasReset = false,
): ProgressState {
  if (same(local, base)) {
    return account;
  }

  const newDays = without(local.practiceDays, base.practiceDays);
  const localStreak = wasReset ? streakSinceReset(newDays) : streakOf(local);
  const streakChanged = wasReset
    ? newDays.length > 0
    : !same(localStreak, streakOf(base));
  const accountStreakChanged = wasReset || !same(streakOf(account), streakOf(base));
  const streak = !streakChanged
    ? streakOf(account)
    : accountStreakChanged
      ? mergeStreak(account, { ...local, ...localStreak })
      : localStreak;

  const isNewest =
    local.lastActiveAt !== base.lastActiveAt &&
    Date.parse(local.lastActiveAt ?? "") > (Date.parse(account.lastActiveAt ?? "") || 0);
  const latest = isNewest ? local : account;

  const baseMistakes = new Set(base.mistakes.map((item) => item.id));
  const accountMistakes = new Set(account.mistakes.map((item) => item.id));
  const baseSkipped = new Set(base.skippedListening.map((item) => item.id));
  const localSkipped = new Set(local.skippedListening.map((item) => item.id));

  const phraseMemory = { ...account.phraseMemory };
  for (const [id, mine] of Object.entries(local.phraseMemory)) {
    const before = base.phraseMemory[id];
    const theirs = phraseMemory[id];

    if (same(mine, before)) {
      continue;
    }

    const produced = (theirs?.produced ?? 0) + gained(mine.produced ?? 0, before?.produced);
    phraseMemory[id] = {
      ...(theirs ? mergePhrase(theirs, mine) : mine),
      ...(produced > 0 ? { produced } : {}),
    };
  }

  const conceptMemory = { ...account.conceptMemory };
  for (const [id, mine] of Object.entries(local.conceptMemory)) {
    const before = base.conceptMemory[id];
    const theirs = conceptMemory[id];

    if (same(mine, before)) {
      continue;
    }

    conceptMemory[id] = {
      correct: (theirs?.correct ?? 0) + gained(mine.correct, before?.correct),
      total: (theirs?.total ?? 0) + gained(mine.total, before?.total),
      lastSeenAt:
        theirs && Date.parse(theirs.lastSeenAt) > Date.parse(mine.lastSeenAt)
          ? theirs.lastSeenAt
          : mine.lastSeenAt,
    };
  }

  return {
    completedLessons: [
      ...account.completedLessons,
      ...without(without(local.completedLessons, base.completedLessons), account.completedLessons),
    ],
    encounteredPhraseIds: [
      ...account.encounteredPhraseIds,
      ...without(
        without(local.encounteredPhraseIds, base.encounteredPhraseIds),
        account.encounteredPhraseIds,
      ),
    ],
    xp: account.xp + gained(local.xp, base.xp),
    // Gems can be spent, here or on another device.
    gems: Math.max(0, account.gems + local.gems - base.gems),
    ...streak,
    currentUnit:
      local.currentUnit > base.currentUnit
        ? Math.max(account.currentUnit, local.currentUnit)
        : account.currentUnit,
    lastLessonId: latest.lastLessonId,
    lastStepIndex: latest.lastStepIndex,
    lastCorrectCount: latest.lastCorrectCount,
    lastActiveAt: latest.lastActiveAt,
    mistakes: mergeById(
      account.mistakes,
      local.mistakes.filter((item) => !baseMistakes.has(item.id) || accountMistakes.has(item.id)),
      (first, second) => ({ ...first, resolved: first.resolved || second.resolved }),
    ),
    skippedListening: mergeById(
      account.skippedListening.filter(
        (item) => !baseSkipped.has(item.id) || localSkipped.has(item.id),
      ),
      local.skippedListening.filter((item) => !baseSkipped.has(item.id)),
      (first) => first,
    ),
    phraseMemory,
    conceptMemory,
    practiceDays: appendPracticeDays(account.practiceDays, newDays),
    answeredTotal: account.answeredTotal + gained(local.answeredTotal, base.answeredTotal),
    answeredCorrect: account.answeredCorrect + gained(local.answeredCorrect, base.answeredCorrect),
  };
}

/**
 * Takes in what the account holds. If it contains a save of ours whose reply
 * was lost, that save is what the two last agreed on.
 */
function takeIn(sync: CourseSync, local: ProgressState, account: SavedCourse) {
  const arrived = sync.attempts.find((attempt) => account.saves.includes(attempt.id));
  const base = arrived?.sent ?? sync.base;
  const generation = arrived?.generation ?? sync.generation;
  const replace = arrived && arrived.replace === sync.replace ? null : sync.replace;

  return {
    progress: replace
      ? local
      : addChanges(base, local, account.progress, account.generation !== generation),
    sync: {
      base: account.progress,
      revision: account.revision,
      generation: account.generation,
      // An attempt made before the newest revision can no longer arrive.
      attempts: account.revision > sync.revision ? [] : sync.attempts,
      replace,
    },
  };
}

/** Another device can win the race each time, but not for ever. */
const MAX_TRIES = 6;

async function syncCourse(
  ports: SyncPorts,
  course: CurriculumId,
  pulled: SavedCourse | undefined,
): Promise<void> {
  let account = pulled;

  for (let turn = 0; turn < MAX_TRIES; turn += 1) {
    // From here to the save, nothing waits, so no answer can slip in between.
    const local = ports.readProgress(course);
    const before = ports.readSync(course);
    // Not sent again when unchanged: then it still holds what we last agreed on.
    const { progress, sync } = takeIn(
      before,
      local,
      account ?? {
        progress: before.base,
        revision: before.revision,
        generation: before.generation,
        saves: [],
      },
    );

    ports.writeSync(course, sync);
    ports.writeProgress(course, progress);

    if (!sync.replace && same(progress, sync.base)) {
      return;
    }

    if (sync.revision === 0 && !isStarted(progress)) {
      ports.writeSync(course, { ...sync, replace: null });
      return;
    }

    const attempt: Attempt = {
      id: ports.newId(),
      sent: progress,
      generation: sync.generation + (sync.replace && sync.revision > 0 ? 1 : 0),
      replace: sync.replace,
    };

    // Remembered first: the save may arrive even if its reply never does.
    ports.writeSync(course, { ...sync, attempts: [...sync.attempts, attempt] });

    const { saved, current } = await ports.save({
      course,
      revision: sync.revision,
      saveId: attempt.id,
      replace: attempt.replace !== null,
      progress,
    });

    account = current;

    if (saved) {
      const now = ports.readSync(course);

      ports.writeSync(course, {
        base: progress,
        revision: current.revision,
        generation: current.generation,
        attempts: [],
        // A second reset while this one was on its way still has to be sent.
        replace: now.replace === attempt.replace ? null : now.replace,
      });
      return;
    }
  }

  throw new Error("Other devices kept saving first");
}

/** Brings every course up to date in both directions. */
export async function syncAll(ports: SyncPorts): Promise<void> {
  const known = Object.fromEntries(
    ports.courses.map((course) => [course, ports.readSync(course).revision]),
  );
  const pulled = await ports.pull(known);

  for (const course of ports.courses) {
    await syncCourse(ports, course, pulled[course]);
  }
}
