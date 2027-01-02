/**
 * What saved progress may contain. Used in the browser and on the server, so
 * nothing here may depend on either. Every value is checked before it is used,
 * because progress can arrive from a file, a link or an account.
 */
import { MAX_BOX } from "@/lib/review-policy";
import type {
  ConceptMemory,
  Mistake,
  PhraseMemory,
  ProgressState,
  SkippedListeningExercise,
} from "@/types/learning";

export const emptyProgress = (): ProgressState => ({
  completedLessons: [],
  encounteredPhraseIds: [],
  xp: 0,
  gems: 0,
  streak: 0,
  streakRestoreAvailable: false,
  lastStreakBeforeMiss: 0,
  currentUnit: 1,
  lastPracticeDate: null,
  lastLessonId: null,
  lastStepIndex: 0,
  lastCorrectCount: 0,
  lastActiveAt: null,
  mistakes: [],
  skippedListening: [],
  phraseMemory: {},
  conceptMemory: {},
  practiceDays: [],
  answeredTotal: 0,
  answeredCorrect: 0,
});

type JsonObject = Record<string, unknown>;

export const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

export const isText = (value: unknown): value is string => typeof value === "string";

const isTime = (value: unknown): value is string =>
  isText(value) && Number.isFinite(Date.parse(value));

const isDay = (value: unknown): value is string =>
  isText(value) &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value));

const count = (value: unknown, fallback = 0) =>
  isCount(value) ? value : fallback;

const list = <T>(value: unknown, clean: (item: unknown) => T | null): T[] =>
  Array.isArray(value)
    ? value.map(clean).filter((item): item is NonNullable<typeof item> => item !== null)
    : [];

const texts = (value: unknown) => [
  ...new Set(list(value, (item) => (isText(item) ? item : null))),
];

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const record = <T>(
  value: unknown,
  clean: (item: unknown) => T | null,
): Record<string, T> =>
  Object.fromEntries(
    Object.entries(isObject(value) ? value : {}).flatMap(([key, item]) => {
      const cleaned = UNSAFE_KEYS.has(key) ? null : clean(item);

      return cleaned === null ? [] : [[key, cleaned]];
    }),
  );

const cleanMistake = (value: unknown): Mistake | null => {
  if (!isObject(value)) {
    return null;
  }

  const { id, exerciseId, lessonId, phraseId, prompt, correctAnswer, wrongAnswer, createdAt } = value;

  if (
    !isText(id) ||
    !isText(exerciseId) ||
    !isText(lessonId) ||
    !isText(prompt) ||
    !isText(correctAnswer) ||
    !isText(wrongAnswer) ||
    !isTime(createdAt)
  ) {
    return null;
  }

  return {
    id,
    exerciseId,
    lessonId,
    ...(isText(phraseId) ? { phraseId } : {}),
    prompt,
    correctAnswer,
    wrongAnswer,
    resolved: value.resolved === true,
    createdAt,
  };
};

const cleanSkipped = (value: unknown): SkippedListeningExercise | null => {
  if (!isObject(value)) {
    return null;
  }

  const { id, exerciseId, kind, lessonId, prompt, createdAt } = value;

  if (
    !isText(id) ||
    !isText(exerciseId) ||
    !isText(lessonId) ||
    !isText(prompt) ||
    !isTime(createdAt)
  ) {
    return null;
  }

  return {
    id,
    exerciseId,
    ...(kind === "listening" || kind === "speaking" ? { kind } : {}),
    lessonId,
    prompt,
    createdAt,
  };
};

const cleanPhrase = (value: unknown): PhraseMemory | null =>
  isObject(value) &&
  isCount(value.box) &&
  isTime(value.dueAt) &&
  isTime(value.lastSeenAt)
    ? {
        box: Math.min(value.box, MAX_BOX),
        dueAt: value.dueAt,
        lastSeenAt: value.lastSeenAt,
        ...(isCount(value.produced) ? { produced: value.produced } : {}),
      }
    : null;

const cleanConcept = (value: unknown): ConceptMemory | null =>
  isObject(value) &&
  isCount(value.correct) &&
  isCount(value.total) &&
  value.correct <= value.total &&
  isTime(value.lastSeenAt)
    ? { correct: value.correct, total: value.total, lastSeenAt: value.lastSeenAt }
    : null;

export const cleanProgress = (value: unknown): ProgressState | null => {
  if (!isObject(value)) {
    return null;
  }

  const answeredTotal = count(value.answeredTotal);

  return {
    completedLessons: texts(value.completedLessons),
    encounteredPhraseIds: texts(value.encounteredPhraseIds),
    xp: count(value.xp),
    gems: count(value.gems),
    streak: count(value.streak),
    streakRestoreAvailable: value.streakRestoreAvailable === true,
    lastStreakBeforeMiss: count(value.lastStreakBeforeMiss),
    currentUnit: Math.max(1, count(value.currentUnit, 1)),
    lastPracticeDate: isDay(value.lastPracticeDate) ? value.lastPracticeDate : null,
    lastLessonId: isText(value.lastLessonId) ? value.lastLessonId : null,
    lastStepIndex: count(value.lastStepIndex),
    lastCorrectCount: count(value.lastCorrectCount),
    lastActiveAt: isTime(value.lastActiveAt) ? value.lastActiveAt : null,
    mistakes: list(value.mistakes, cleanMistake),
    skippedListening: list(value.skippedListening, cleanSkipped),
    phraseMemory: record(value.phraseMemory, cleanPhrase),
    conceptMemory: record(value.conceptMemory, cleanConcept),
    practiceDays: list(value.practiceDays, (day) => (isDay(day) ? day : null)),
    answeredTotal,
    answeredCorrect: Math.min(count(value.answeredCorrect), answeredTotal),
  };
};
