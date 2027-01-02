"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { getCourseLessonIds } from "@/lib/course-index";
import {
  COURSE_IDS,
  defaultCourseId,
  isCourseId,
  mapCourses,
  toCourseId,
} from "@/lib/courses";
import { localDayKey, relateDayKey } from "@/lib/date-keys";
import { emptyProgress } from "@/lib/progress-check";
import {
  applyResult,
  countDue,
  seedKnownMemory,
  selectReviewPhraseIds,
  summarizeMemory,
} from "@/lib/review-policy";
import type { CurriculumId, Mistake, ProgressState } from "@/types/learning";

/**
 * Legacy storage key — the app was Bengali-only when it was chosen. Renaming it
 * would silently wipe every learner's progress, so it stays.
 */
const STORAGE_KEY = "learn-bengali-rachel-progress";

/**
 * Whose progress this device is showing: a Clerk ID, or nothing for a guest.
 * Each person's progress has a place of its own, so two people who share a
 * device never see or change each other's.
 */
const OWNER_KEY = "bhalo-account";

const progressKey = (who: string | null) =>
  who === null ? STORAGE_KEY : `${STORAGE_KEY}:${who}`;
const syncKey = (who: string) => `${progressKey(who)}:sync`;

/**
 * Phrase ids worth reviewing, weakest first.
 *
 * @deprecated prefer `selectReviewPhraseIds` from `@/lib/review-policy`; kept
 * as a thin wrapper so existing callers keep working.
 */
export function getReviewPhraseIds(
  progress: ProgressState,
  limit = 12,
  now = Date.now(),
): string[] {
  return selectReviewPhraseIds(progress.phraseMemory ?? {}, limit, now);
}

export function countDuePhrases(
  progress: ProgressState,
  now = Date.now(),
): number {
  return countDue(progress.phraseMemory ?? {}, now);
}

export type ProgressStore = {
  activeCurriculumId: CurriculumId;
  byCurriculum: Record<CurriculumId, ProgressState>;
};

function createInitialStore(): ProgressStore {
  return {
    activeCurriculumId: defaultCourseId,
    byCurriculum: mapCourses(emptyProgress),
  };
}

const listeners = new Set<() => void>();
let progressCache = createInitialStore();
let hasLoadedFromStorage = false;
/** What this tab last read from or wrote to storage. */
let lastStored: string | null = null;
let owner: string | null = null;

function storedOwner(): string | null {
  try {
    return window.localStorage.getItem(OWNER_KEY) || null;
  } catch {
    return null;
  }
}

/** A damaged field must not take the whole app down with a `.filter` of a string. */
function asArray<T>(value: T[] | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

function normalizeProgress(value: unknown): ProgressState {
  const maybeProgress = value as Partial<ProgressState> | null | undefined;

  return {
    ...emptyProgress(),
    ...(maybeProgress ?? {}),
    completedLessons: asArray(maybeProgress?.completedLessons),
    encounteredPhraseIds: asArray(maybeProgress?.encounteredPhraseIds),
    gems: maybeProgress?.gems ?? 0,
    streakRestoreAvailable: maybeProgress?.streakRestoreAvailable ?? false,
    lastStreakBeforeMiss: maybeProgress?.lastStreakBeforeMiss ?? 0,
    lastLessonId: maybeProgress?.lastLessonId ?? null,
    lastStepIndex: maybeProgress?.lastStepIndex ?? 0,
    lastCorrectCount: maybeProgress?.lastCorrectCount ?? 0,
    lastActiveAt: maybeProgress?.lastActiveAt ?? null,
    mistakes: asArray(maybeProgress?.mistakes),
    skippedListening: asArray(maybeProgress?.skippedListening),
    phraseMemory: maybeProgress?.phraseMemory ?? {},
    conceptMemory: maybeProgress?.conceptMemory ?? {},
    practiceDays: asArray(maybeProgress?.practiceDays),
    answeredTotal: maybeProgress?.answeredTotal ?? 0,
    answeredCorrect: maybeProgress?.answeredCorrect ?? 0,
  };
}

function isProgressStore(value: unknown): value is Partial<ProgressStore> {
  return Boolean(
    value &&
      typeof value === "object" &&
      "byCurriculum" in value &&
      "activeCurriculumId" in value,
  );
}

/**
 * Restore a saved store.
 *
 * Two shapes are supported forever: the current per-course store, and the
 * original Bengali-only `ProgressState` that predates course switching (which
 * becomes the Bengali bucket). Buckets for course ids we don't recognise are
 * carried through untouched rather than dropped, so a course that is
 * temporarily unregistered doesn't cost a learner their history.
 */
/**
 * Drop completion for lessons a course no longer has.
 *
 * Rebuilding a course changes its lesson ids, and a learner who finished
 * `bn-l03` in the old Bengali path has a completion referring to a lesson that
 * no longer exists. Left alone those ids sit in `completedLessons` forever:
 * they inflate "lessons completed", they can mark a unit finished that the
 * learner has never opened, and nothing ever cleans them up.
 *
 * So completion is filtered against the course's current lesson ids. It is
 * done per course and only ever removes ids that course does not have, which
 * is what makes it safe: a course whose ids did not change loses nothing, and
 * no course can affect another — the buckets are separate.
 *
 * What deliberately survives is `phraseMemory`, keyed by *phrase* id rather
 * than lesson id. The rebuilt Bengali course reuses the old ids wherever it
 * teaches the same words, so the learner's spaced-repetition history for those
 * words carries straight over; memory for words the new course dropped is
 * simply never scheduled again, which costs nothing.
 */
function dropCompletionForMissingLessons(
  courseId: CurriculumId,
  progress: ProgressState,
): ProgressState {
  const lessonIds = new Set(getCourseLessonIds(courseId));

  if (lessonIds.size === 0) {
    return progress;
  }

  const completedLessons = progress.completedLessons.filter((id) =>
    lessonIds.has(id),
  );
  const lastLessonValid =
    progress.lastLessonId !== null && lessonIds.has(progress.lastLessonId);

  if (
    completedLessons.length === progress.completedLessons.length &&
    (progress.lastLessonId === null || lastLessonValid)
  ) {
    return progress;
  }

  return {
    ...progress,
    completedLessons,
    // "Continue where you left off" must not point at a lesson that is gone.
    lastLessonId: lastLessonValid ? progress.lastLessonId : null,
    lastStepIndex: lastLessonValid ? progress.lastStepIndex : 0,
    lastCorrectCount: lastLessonValid ? progress.lastCorrectCount : 0,
  };
}

export function normalizeStore(value: unknown): ProgressStore {
  if (isProgressStore(value)) {
    const byCurriculum = (value.byCurriculum ?? {}) as Record<string, unknown>;
    const known = mapCourses((courseId) =>
      dropCompletionForMissingLessons(
        courseId,
        normalizeProgress(byCurriculum[courseId]),
      ),
    );
    const unknownBuckets = Object.fromEntries(
      Object.entries(byCurriculum).filter(([key]) => !isCourseId(key)),
    );

    return {
      activeCurriculumId: toCourseId(value.activeCurriculumId),
      byCurriculum: { ...unknownBuckets, ...known } as Record<
        CurriculumId,
        ProgressState
      >,
    };
  }

  const store = createInitialStore();

  if (value && typeof value === "object") {
    store.byCurriculum[defaultCourseId] = normalizeProgress(value);
  }

  return store;
}

function ensureLoaded() {
  if (hasLoadedFromStorage || typeof window === "undefined") {
    return progressCache;
  }

  hasLoadedFromStorage = true;
  owner = storedOwner();

  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(progressKey(owner));
  } catch {
    // Storage is blocked. The session still works, it just is not remembered.
  }

  lastStored = stored;
  progressCache = stored ? readStoredProgress(stored) : createInitialStore();

  return progressCache;
}

function readStoredProgress(stored: string): ProgressStore {
  try {
    return normalizeStore(JSON.parse(stored));
  } catch {
    // Unreadable. Keep a copy before the next save writes over it.
    try {
      window.localStorage.setItem(`${progressKey(owner)}-backup`, stored);
    } catch {
      // Nothing more can be done without storage.
    }
    return createInitialStore();
  }
}

function saveStore(nextStore: ProgressStore) {
  progressCache = nextStore;

  if (typeof window !== "undefined") {
    try {
      const stored = JSON.stringify(progressCache);

      window.localStorage.setItem(progressKey(owner), stored);
      lastStored = stored;
    } catch {
      // Full or blocked storage must not interrupt a lesson.
    }
  }

  listeners.forEach((listener) => listener());
}

/** Starts again from whatever is stored now. */
function reload() {
  hasLoadedFromStorage = false;
  ensureLoaded();
  listeners.forEach((listener) => listener());
}

/** Another tab saved: adopt it, so this tab's next write does not undo it. */
function onStorage(event: StorageEvent) {
  // Another tab signed in or out, or the browser's storage was cleared.
  if (event.key === OWNER_KEY || event.key === null) {
    reload();
    return;
  }

  if (event.key !== progressKey(owner)) {
    return;
  }

  lastStored = event.newValue;
  progressCache = event.newValue
    ? readStoredProgress(event.newValue)
    : createInitialStore();
  listeners.forEach((listener) => listener());
}

/**
 * Adopt anything saved since this tab last looked. A page restored from the
 * browser's back button never hears about saves made while it was away, and
 * its next answer would otherwise write old progress over moved progress.
 */
function adoptNewerSave() {
  ensureLoaded();

  // Never write one person's answers into another's progress.
  if (storedOwner() !== owner) {
    hasLoadedFromStorage = false;
    return ensureLoaded();
  }

  try {
    const stored = window.localStorage.getItem(progressKey(owner));

    if (stored && stored !== lastStored) {
      lastStored = stored;
      progressCache = readStoredProgress(stored);
    }
  } catch {
    // Storage is blocked, so there is nothing newer to adopt.
  }

  return progressCache;
}

function updateStore(updater: (current: ProgressStore) => ProgressStore) {
  saveStore(updater(adoptNewerSave()));
}

/** The saved progress as it is right now, for packing up or merging into. */
export function readLatestStore(): ProgressStore {
  return adoptNewerSave();
}

/**
 * Save a whole store and return a function that puts the old one back exactly.
 * Unlike a normal save this throws when the browser refuses, because progress
 * that did not arrive must never be reported as moved.
 */
export function replaceStore(nextStore: ProgressStore): () => void {
  adoptNewerSave();
  const key = progressKey(owner);
  const previous = window.localStorage.getItem(key);

  const write = (stored: string | null) => {
    if (stored === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, stored);
    }

    if (window.localStorage.getItem(key) !== stored) {
      throw new Error("Progress was not saved");
    }

    lastStored = stored;
    progressCache = stored ? readStoredProgress(stored) : createInitialStore();
    listeners.forEach((listener) => listener());
  };

  // A refused write leaves the earlier value in place.
  write(JSON.stringify(nextStore));

  return () => {
    // Undone by another person, or after signing out, it would be theirs.
    adoptNewerSave();

    if (progressKey(owner) !== key) {
      throw new Error("Progress belongs to someone else now");
    }

    write(previous);
    markReplaced(COURSE_IDS);
  };
}

// --- Accounts --------------------------------------------------------------

/** Who this device is showing, or null for a guest. */
export function getOwner(): string | null {
  return adoptNewerSave() && owner;
}

export function useOwner(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => ensureLoaded() && owner,
    () => null,
  );
}

/** Shows someone's progress from now on, in every tab. Null is the guest. */
export function switchOwner(who: string | null) {
  if (who === null) {
    window.localStorage.removeItem(OWNER_KEY);
  } else {
    window.localStorage.setItem(OWNER_KEY, who);
  }

  reload();
}

/** Takes one account's progress off this device. The account keeps its own copy. */
export function forgetAccount(who: string) {
  if (storedOwner() === who) {
    switchOwner(null);
  }

  for (const key of [progressKey(who), `${progressKey(who)}-backup`, syncKey(who)]) {
    window.localStorage.removeItem(key);
  }
}

/** Progress made on this device without an account. */
export function readGuestStore(): ProgressStore {
  const stored = window.localStorage.getItem(progressKey(null));

  return stored ? readStoredProgress(stored) : createInitialStore();
}

/** Once the account has it. Otherwise the next person here would be offered it. */
export function clearGuestStore() {
  window.localStorage.removeItem(progressKey(null));
}

/** What the sync remembers for an account. Its shape belongs to `account-sync`. */
export function readSyncNotes(who: string): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(syncKey(who)) ?? "null");
  } catch {
    return null;
  }
}

export function writeSyncNotes(who: string, notes: unknown) {
  window.localStorage.setItem(syncKey(who), JSON.stringify(notes));
}

export type SyncNotes = {
  since: string | null;
  courses: Record<string, unknown>;
  /** Courses reset here, each with a mark of its own, until the account knows. */
  replaced: Record<string, string>;
  /** They chose to leave this device's guest progress where it is. */
  leftGuest: boolean;
};

/** Notes that the account must take on these courses as they now are. */
function markReplaced(courseIds: readonly CurriculumId[]) {
  if (owner === null) {
    return;
  }

  const notes = (readSyncNotes(owner) ?? {}) as Partial<SyncNotes>;

  try {
    writeSyncNotes(owner, {
      ...notes,
      replaced: {
        ...notes.replaced,
        ...Object.fromEntries(courseIds.map((id) => [id, crypto.randomUUID()])),
      },
    });
  } catch {
    // Blocked storage keeps nothing else either.
  }
}

/** Puts one course's synced progress in place. Silent when nothing changed. */
export function writeSyncedCourse(courseId: CurriculumId, progress: ProgressState) {
  const current = adoptNewerSave();
  const next = dropCompletionForMissingLessons(courseId, normalizeProgress(progress));

  if (JSON.stringify(current.byCurriculum[courseId]) === JSON.stringify(next)) {
    return;
  }

  saveStore({ ...current, byCurriculum: { ...current.byCurriculum, [courseId]: next } });
}

/** Opens the course they used last, on a device that has just received it. */
export function showCourse(courseId: CurriculumId) {
  updateStore((current) => ({ ...current, activeCurriculumId: courseId }));
}

/** Tells the sync when something here changed. */
export const onProgressChange = (listener: () => void) => subscribe(listener);


function updateCurriculumProgress(
  curriculumId: CurriculumId,
  updater: (current: ProgressState) => ProgressState,
) {
  updateStore((current) => ({
    ...current,
    byCurriculum: {
      ...current.byCurriculum,
      [curriculumId]: updater(
        current.byCurriculum[curriculumId] ?? emptyProgress(),
      ),
    },
  }));
}

/**
 * Mark today as practiced and roll the streak forward.
 *
 * Day keys are the learner's **local** calendar day (see `@/lib/date-keys`).
 * A stored key in the future is treated as "already practiced today": that only
 * happens for progress saved under the old UTC-based keys, and resetting those
 * learners' streaks to 1 would be a worse outcome than an extra grace day.
 */
export function applyPracticeDay(
  progress: ProgressState,
  today = localDayKey(),
): ProgressState {
  const relation = relateDayKey(progress.lastPracticeDate, today);

  if (relation === "today" || relation === "future") {
    return progress;
  }

  const continuesStreak = relation === "yesterday";
  const missedWithStreak = relation === "older" && progress.streak > 0;

  return {
    ...progress,
    streak: continuesStreak ? progress.streak + 1 : 1,
    streakRestoreAvailable: missedWithStreak
      ? true
      : progress.streakRestoreAvailable,
    lastStreakBeforeMiss: missedWithStreak
      ? progress.streak
      : progress.lastStreakBeforeMiss,
    lastPracticeDate: today,
    practiceDays: appendPracticeDay(progress.practiceDays, today),
  };
}

/** Keep a rolling window of practice days; enough for any activity view. */
const PRACTICE_DAY_HISTORY = 120;

/** Both sets of practice days, oldest first, trimmed to the same window. */
export function appendPracticeDays(first: string[], second: string[]): string[] {
  return [...new Set([...first, ...second])].sort().slice(-PRACTICE_DAY_HISTORY);
}

function appendPracticeDay(days: string[] | undefined, today: string): string[] {
  const existing = days ?? [];

  if (existing.includes(today)) {
    return existing;
  }

  return [...existing, today].slice(-PRACTICE_DAY_HISTORY);
}

function subscribe(listener: () => void) {
  ensureLoaded();
  if (listeners.size === 0) {
    window.addEventListener("storage", onStorage);
  }
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("storage", onStorage);
    }
  };
}

function getClientSnapshot() {
  return ensureLoaded();
}

const serverStore = createInitialStore();

function getServerSnapshot() {
  return serverStore;
}

export function useProgress() {
  const store = useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    getServerSnapshot,
  );
  const activeCurriculumId = store.activeCurriculumId;
  const progress =
    store.byCurriculum[activeCurriculumId] ?? emptyProgress();

  const activeMistakes = useMemo(() => {
    const currentLessonIds = getCourseLessonIds(activeCurriculumId);
    const frequency = new Map<string, number>();

    progress.mistakes.forEach((mistake) => {
      if (!mistake.resolved && currentLessonIds.has(mistake.lessonId)) {
        frequency.set(
          mistake.exerciseId,
          (frequency.get(mistake.exerciseId) ?? 0) + 1,
        );
      }
    });

    return progress.mistakes
      .filter(
        (mistake) =>
          !mistake.resolved && currentLessonIds.has(mistake.lessonId),
      )
      .sort((first, second) => {
        const frequencyDelta =
          (frequency.get(second.exerciseId) ?? 0) -
          (frequency.get(first.exerciseId) ?? 0);

        if (frequencyDelta !== 0) {
          return frequencyDelta;
        }

        return (
          new Date(second.createdAt).getTime() -
          new Date(first.createdAt).getTime()
        );
      });
  }, [activeCurriculumId, progress.mistakes]);

  const activeSkippedListening = useMemo(() => {
    const currentLessonIds = getCourseLessonIds(activeCurriculumId);

    return progress.skippedListening
      .filter((skipped) => currentLessonIds.has(skipped.lessonId))
      .sort(
        (first, second) =>
          new Date(second.createdAt).getTime() -
          new Date(first.createdAt).getTime(),
      );
  }, [activeCurriculumId, progress.skippedListening]);

  const setActiveCurriculumId = useCallback(function setActiveCurriculumId(
    curriculumId: CurriculumId,
  ) {
    updateStore((current) => ({
      ...current,
      activeCurriculumId: toCourseId(curriculumId),
    }));
  }, []);

  const completeLesson = useCallback(function completeLesson(
    lessonId: string,
    unitNumber: number,
    correctCount: number,
    curriculumId = activeCurriculumId,
  ) {
    updateCurriculumProgress(curriculumId, (current) => {
      const practiced = applyPracticeDay(current);
      const isNewCompletion = !practiced.completedLessons.includes(lessonId);
      const earnedXp = 10 + correctCount * 5;
      const earnedGems = isNewCompletion ? 25 : 0;

      return {
        ...practiced,
        completedLessons: isNewCompletion
            ? [...practiced.completedLessons, lessonId]
            : practiced.completedLessons,
        xp: practiced.xp + earnedXp,
        gems: practiced.gems + earnedGems,
        currentUnit: Math.max(practiced.currentUnit, unitNumber),
        lastLessonId: lessonId,
        lastStepIndex: 0,
        lastCorrectCount: 0,
        lastActiveAt: new Date().toISOString(),
      };
    });
  }, [activeCurriculumId]);

  const recordLessonPosition = useCallback(function recordLessonPosition(
    lessonId: string,
    stepIndex: number,
    curriculumId = activeCurriculumId,
    correctCount = 0,
  ) {
    updateCurriculumProgress(curriculumId, (current) => ({
      ...current,
      lastLessonId: lessonId,
      lastStepIndex: Math.max(0, stepIndex),
      lastCorrectCount: correctCount,
      lastActiveAt: new Date().toISOString(),
    }));
  }, [activeCurriculumId]);

  const recordEncounteredPhrase = useCallback(function recordEncounteredPhrase(
    phraseId: string,
    curriculumId = activeCurriculumId,
  ) {
    updateCurriculumProgress(curriculumId, (current) => {
      if (current.encounteredPhraseIds.includes(phraseId)) {
        return current;
      }

      return {
        ...current,
        encounteredPhraseIds: [...current.encounteredPhraseIds, phraseId],
      };
    });
  }, [activeCurriculumId]);

  const recordMistake = useCallback(function recordMistake(
    mistake: Omit<Mistake, "id" | "createdAt" | "resolved">,
    curriculumId = activeCurriculumId,
  ) {
    updateCurriculumProgress(curriculumId, (current) => {
      const duplicate = current.mistakes.some(
        (item) =>
          !item.resolved &&
          item.exerciseId === mistake.exerciseId &&
          item.wrongAnswer === mistake.wrongAnswer,
      );

      if (duplicate) {
        return applyPracticeDay(current);
      }

      return applyPracticeDay({
        ...current,
        mistakes: [
          {
            ...mistake,
            id: `${mistake.exerciseId}-${Date.now()}`,
            createdAt: new Date().toISOString(),
            resolved: false,
          },
          ...current.mistakes,
        ],
      });
    });
  }, [activeCurriculumId]);

  const recordSkippedListening = useCallback(function recordSkippedListening(
    skipped: Omit<ProgressState["skippedListening"][number], "id" | "createdAt">,
    curriculumId = activeCurriculumId,
  ) {
    updateCurriculumProgress(curriculumId, (current) => {
      const duplicate = current.skippedListening.some(
        (item) =>
          item.exerciseId === skipped.exerciseId &&
          item.lessonId === skipped.lessonId,
      );

      if (duplicate) {
        return applyPracticeDay(current);
      }

      return applyPracticeDay({
        ...current,
        skippedListening: [
          {
            ...skipped,
            id: `${skipped.exerciseId}-skipped-${Date.now()}`,
            createdAt: new Date().toISOString(),
          },
          ...current.skippedListening,
        ],
      });
    });
  }, [activeCurriculumId]);

  const resolveMistake = useCallback(function resolveMistake(mistakeId: string) {
    updateCurriculumProgress(activeCurriculumId, (current) =>
      applyPracticeDay({
        ...current,
        xp: current.xp + 5,
        mistakes: current.mistakes.map((mistake) =>
          mistake.id === mistakeId ? { ...mistake, resolved: true } : mistake,
        ),
      }),
    );
  }, [activeCurriculumId]);

  const resolveSkippedListening = useCallback(function resolveSkippedListening(
    skippedId: string,
  ) {
    updateCurriculumProgress(activeCurriculumId, (current) =>
      applyPracticeDay({
        ...current,
        skippedListening: current.skippedListening.filter(
          (skipped) => skipped.id !== skippedId,
        ),
      }),
    );
  }, [activeCurriculumId]);

  /**
   * Count a graded answer. Separate from phrase memory because not every graded
   * step maps to a phrase, and Progress needs a true denominator for accuracy.
   */
  const recordAnswer = useCallback(function recordAnswer(
    isCorrect: boolean,
    curriculumId = activeCurriculumId,
  ) {
    updateCurriculumProgress(curriculumId, (current) => ({
      ...current,
      answeredTotal: current.answeredTotal + 1,
      answeredCorrect: current.answeredCorrect + (isCorrect ? 1 : 0),
    }));
  }, [activeCurriculumId]);

  // Spaced repetition: the schedule itself lives in @/lib/review-policy so the
  // Leitner ladder has exactly one definition.
  /**
   * `produced` marks answers the learner had to *make* the Spanish for, rather
   * than pick the meaning of. The Leitner box already says how well an item is
   * remembered; this is the one thing it cannot say, and it is what
   * `@/lib/learning-state` uses to stop asking "what does hola mean?" forever.
   */
  const recordPhraseResult = useCallback(function recordPhraseResult(
    phraseId: string,
    isCorrect: boolean,
    curriculumId = activeCurriculumId,
    { produced = false }: { produced?: boolean } = {},
  ) {
    updateCurriculumProgress(curriculumId, (current) => {
      const previous = current.phraseMemory[phraseId];
      const next = applyResult(previous, isCorrect);
      const productions = previous?.produced ?? 0;

      return {
        ...current,
        phraseMemory: {
          ...current.phraseMemory,
          [phraseId]:
            produced && isCorrect
              ? { ...next, produced: productions + 1 }
              : productions > 0
                ? { ...next, produced: productions }
                : next,
        },
      };
    });
  }, [activeCurriculumId]);

  /**
   * Count an answer against the grammar concepts the question exercised.
   *
   * Separate from `recordPhraseResult` because a concept is not a phrase: the
   * same "adjective agreement" skill shows up across dozens of sentences, and
   * what matters is the running accuracy, not a review interval.
   */
  const recordConceptResult = useCallback(function recordConceptResult(
    conceptIds: readonly string[],
    isCorrect: boolean,
    curriculumId = activeCurriculumId,
  ) {
    if (conceptIds.length === 0) {
      return;
    }

    updateCurriculumProgress(curriculumId, (current) => {
      const conceptMemory = { ...current.conceptMemory };
      const now = new Date().toISOString();

      for (const conceptId of conceptIds) {
        const previous = conceptMemory[conceptId];

        conceptMemory[conceptId] = {
          correct: (previous?.correct ?? 0) + (isCorrect ? 1 : 0),
          total: (previous?.total ?? 0) + 1,
          lastSeenAt: now,
        };
      }

      return { ...current, conceptMemory };
    });
  }, [activeCurriculumId]);

  // Finishing a practice/review session earns XP and counts toward the daily
  // streak, but does not mark any lesson complete.
  const completeReview = useCallback(function completeReview(
    xpEarned: number,
    curriculumId = activeCurriculumId,
  ) {
    updateCurriculumProgress(curriculumId, (current) =>
      applyPracticeDay({
        ...current,
        xp: current.xp + Math.max(0, xpEarned),
        lastActiveAt: new Date().toISOString(),
      }),
    );
  }, [activeCurriculumId]);

  // Placement: open the path at an estimated unit by marking every lesson in
  // earlier units complete and seeding their phrases into spaced-repetition
  // memory. Additive and reversible — nothing is hidden or deleted.
  const applyPlacement = useCallback(function applyPlacement(
    estimatedUnitNumber: number,
    phrasesByUnitNumber: Map<number, { lessonIds: string[]; phraseIds: string[] }>,
    curriculumId = activeCurriculumId,
  ) {
    updateCurriculumProgress(curriculumId, (current) => {
      const completed = new Set(current.completedLessons);
      const phraseMemory = { ...current.phraseMemory };

      phrasesByUnitNumber.forEach((unit, unitNumber) => {
        if (unitNumber >= estimatedUnitNumber) {
          return;
        }

        unit.lessonIds.forEach((lessonId) => completed.add(lessonId));
        unit.phraseIds.forEach((phraseId) => {
          phraseMemory[phraseId] ??= seedKnownMemory();
        });
      });

      return applyPracticeDay({
        ...current,
        completedLessons: [...completed],
        phraseMemory,
        currentUnit: Math.max(current.currentUnit, estimatedUnitNumber),
        xp: current.xp + 20,
        lastActiveAt: new Date().toISOString(),
      });
    });
  }, [activeCurriculumId]);

  const reviewPhraseIds = useMemo(
    () => selectReviewPhraseIds(progress.phraseMemory),
    [progress.phraseMemory],
  );

  const duePhraseCount = useMemo(
    () => countDue(progress.phraseMemory),
    [progress.phraseMemory],
  );

  const memorySummary = useMemo(
    () => summarizeMemory(progress.phraseMemory),
    [progress.phraseMemory],
  );

  /** Wipe this course's progress. Destructive — always confirm first. */
  const resetProgress = useCallback(function resetProgress(
    curriculumId = activeCurriculumId,
  ) {
    updateCurriculumProgress(curriculumId, () => emptyProgress());
    markReplaced([curriculumId]);
  }, [activeCurriculumId]);

  /** Wipe every course. Destructive — always confirm first. */
  const resetAllProgress = useCallback(function resetAllProgress() {
    updateStore((current) => ({
      ...current,
      byCurriculum: mapCourses(emptyProgress),
    }));
    markReplaced(COURSE_IDS);
  }, []);

  const restoreStreak = useCallback(function restoreStreak() {
    let restored = false;

    updateCurriculumProgress(activeCurriculumId, (current) => {
      if (
        !current.streakRestoreAvailable ||
        current.gems < 400 ||
        current.lastStreakBeforeMiss <= 0
      ) {
        return current;
      }

      restored = true;

      return {
        ...current,
        gems: current.gems - 400,
        streak: Math.max(current.streak, current.lastStreakBeforeMiss + 1),
        streakRestoreAvailable: false,
        lastStreakBeforeMiss: 0,
      };
    });

    return restored;
  }, [activeCurriculumId]);

  return {
    activeCurriculumId,
    activeMistakes,
    activeSkippedListening,
    applyPlacement,
    completeLesson,
    completeReview,
    duePhraseCount,
    memorySummary,
    progress,
    recordAnswer,
    recordConceptResult,
    recordEncounteredPhrase,
    recordLessonPosition,
    recordMistake,
    recordPhraseResult,
    recordSkippedListening,
    resetAllProgress,
    resetProgress,
    restoreStreak,
    resolveMistake,
    resolveSkippedListening,
    reviewPhraseIds,
    setActiveCurriculumId,
    store,
  };
}

/** Every registered course id, for callers iterating all progress buckets. */
export { COURSE_IDS };
