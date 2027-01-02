/**
 * Carries saved progress from one web address or browser to another.
 *
 * Browsers keep each address's storage private, so the page at the old address
 * packs the progress up and the page at the new one unpacks it. Nothing is
 * sent to a server. Incoming progress may have been made by anyone, so every
 * value is checked before it is used.
 */
import { appendPracticeDays, normalizeStore, type ProgressStore } from "@/lib/progress-store";
import { cleanProgress, isObject, record } from "@/lib/progress-check";
import { parseDayKey } from "@/lib/date-keys";
import type {
  ConceptMemory,
  CurriculumId,
  PhraseMemory,
  ProgressState,
} from "@/types/learning";

export type Theme = "light" | "dark";
export type Transfer = { store: ProgressStore; theme: Theme | null };

/** An error whose message is written for the learner. */
export class TransferError extends Error {}

const APP = "bhalo";
const PACKAGE_VERSION = 1;
const GZIP_PREFIX = "bh1g.";
const PLAIN_PREFIX = "bh1p.";
/** Stops a crafted code filling memory, even one that is tiny when packed. */
export const MAX_TRANSFER_LENGTH = 5_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

const UNREADABLE =
  "That transfer code is incomplete or damaged. Copy the whole code again, or use a backup file.";

// --- Describing ------------------------------------------------------------

const buckets = (store: ProgressStore) =>
  Object.entries(store.byCurriculum) as [CurriculumId, ProgressState][];

export const isStarted = (progress: ProgressState) =>
  progress.xp > 0 ||
  progress.streak > 0 ||
  progress.lastLessonId !== null ||
  progress.completedLessons.length > 0 ||
  progress.encounteredPhraseIds.length > 0 ||
  Object.keys(progress.phraseMemory).length > 0;

export const hasProgress = (store: ProgressStore) =>
  buckets(store).some(([, progress]) => isStarted(progress));

export function summarize(store: ProgressStore) {
  const all = buckets(store);
  const total = (measure: (progress: ProgressState) => number) =>
    all.reduce((sum, [, progress]) => sum + measure(progress), 0);

  return {
    lessons: Object.fromEntries(
      all.map(([id, progress]) => [id, progress.completedLessons.length]),
    ) as Record<string, number>,
    xp: total((progress) => progress.xp),
    phrases: total((progress) => Object.keys(progress.phraseMemory).length),
    streak: Math.max(0, ...all.map(([, progress]) => progress.streak)),
  };
}

// --- Combining -------------------------------------------------------------
// Counters take the higher side rather than the sum, so bringing the same
// progress in twice changes nothing.

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];

const mergeRecord = <T>(
  a: Record<string, T>,
  b: Record<string, T>,
  merge: (first: T, second: T) => T,
): Record<string, T> => ({
  ...a,
  ...Object.fromEntries(
    Object.entries(b).map(([key, item]) => [
      key,
      Object.hasOwn(a, key) ? merge(a[key], item) : item,
    ]),
  ),
});

/** Newest first, which is the order the app keeps these lists in. */
export const mergeById = <T extends { id: string; createdAt: string }>(
  a: T[],
  b: T[],
  merge: (first: T, second: T) => T,
): T[] => {
  const byId = new Map(a.map((item) => [item.id, item]));

  b.forEach((item) => {
    const existing = byId.get(item.id);
    byId.set(item.id, existing ? merge(existing, item) : item);
  });

  return [...byId.values()].sort(
    (first, second) => Date.parse(second.createdAt) - Date.parse(first.createdAt),
  );
};

export const mergePhrase = (a: PhraseMemory, b: PhraseMemory): PhraseMemory => {
  const gap = Date.parse(a.lastSeenAt) - Date.parse(b.lastSeenAt) || a.box - b.box;
  const produced = Math.max(a.produced ?? 0, b.produced ?? 0);

  return { ...(gap >= 0 ? a : b), ...(produced > 0 ? { produced } : {}) };
};

const mergeConcept = (a: ConceptMemory, b: ConceptMemory): ConceptMemory =>
  (a.total - b.total || Date.parse(a.lastSeenAt) - Date.parse(b.lastSeenAt)) >= 0
    ? a
    : b;

const dayNumber = (key: string) => {
  const day = parseDayKey(key);

  return Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / DAY_MS;
};

export type Streak = Pick<
  ProgressState,
  "streak" | "streakRestoreAvailable" | "lastStreakBeforeMiss" | "lastPracticeDate"
>;

export const mergeStreak = (a: ProgressState, b: ProgressState): Streak => {
  const pick = (from: ProgressState): Streak => ({
    streak: from.streak,
    streakRestoreAvailable: from.streakRestoreAvailable,
    lastStreakBeforeMiss: from.lastStreakBeforeMiss,
    lastPracticeDate: from.lastPracticeDate,
  });

  if (!a.lastPracticeDate || !b.lastPracticeDate) {
    return pick(a.lastPracticeDate ? a : b);
  }

  const [earlier, later] =
    a.lastPracticeDate <= b.lastPracticeDate ? [a, b] : [b, a];
  const earlierEnd = dayNumber(earlier.lastPracticeDate!);
  const laterEnd = dayNumber(later.lastPracticeDate!);
  const earlierStart = earlierEnd - earlier.streak + 1;
  const laterStart = laterEnd - later.streak + 1;

  if (laterStart > earlierEnd + 1) {
    return pick(later);
  }

  // Someone who practiced today at the new address before moving yesterday's
  // streak across has not broken it: the two runs of days join up.
  return {
    ...pick(later.streakRestoreAvailable ? later : earlier),
    streak: laterEnd - Math.min(earlierStart, laterStart) + 1,
    lastPracticeDate: later.lastPracticeDate,
  };
};

const mergeProgress = (a: ProgressState, b: ProgressState): ProgressState => {
  const answers = a.answeredTotal >= b.answeredTotal ? a : b;
  const latest =
    Date.parse(a.lastActiveAt ?? "") >= Date.parse(b.lastActiveAt ?? "") ||
    !b.lastActiveAt
      ? a
      : b;

  return {
    completedLessons: union(a.completedLessons, b.completedLessons),
    encounteredPhraseIds: union(a.encounteredPhraseIds, b.encounteredPhraseIds),
    xp: Math.max(a.xp, b.xp),
    gems: Math.max(a.gems, b.gems),
    ...mergeStreak(a, b),
    currentUnit: Math.max(a.currentUnit, b.currentUnit),
    lastLessonId: latest.lastLessonId,
    lastStepIndex: latest.lastStepIndex,
    lastCorrectCount: latest.lastCorrectCount,
    lastActiveAt: latest.lastActiveAt,
    mistakes: mergeById(a.mistakes, b.mistakes, (first, second) => ({
      ...first,
      resolved: first.resolved || second.resolved,
    })),
    skippedListening: mergeById(a.skippedListening, b.skippedListening, (first) => first),
    phraseMemory: mergeRecord(a.phraseMemory, b.phraseMemory, mergePhrase),
    conceptMemory: mergeRecord(a.conceptMemory, b.conceptMemory, mergeConcept),
    practiceDays: appendPracticeDays(a.practiceDays, b.practiceDays),
    answeredTotal: answers.answeredTotal,
    answeredCorrect: answers.answeredCorrect,
  };
};

export const mergeStores = (
  current: ProgressStore,
  incoming: ProgressStore,
): ProgressStore => ({
  activeCurriculumId: hasProgress(current)
    ? current.activeCurriculumId
    : incoming.activeCurriculumId,
  byCurriculum: mergeRecord(
    current.byCurriculum,
    incoming.byCurriculum,
    (first, second) =>
      !isStarted(first) ? second : isStarted(second) ? mergeProgress(first, second) : first,
  ) as ProgressStore["byCurriculum"],
});

// --- Packing ---------------------------------------------------------------

const toBase64Url = (bytes: Uint8Array) => {
  let binary = "";

  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (character) =>
    character.charCodeAt(0),
  );

/**
 * Runs bytes through gzip or gunzip, giving up once the result is larger than
 * any real progress. Not fed from a Blob: Safari reports those reads as failed
 * when the page moves on.
 */
const transform = async (
  bytes: Uint8Array<ArrayBuffer>,
  through: CompressionStream | DecompressionStream,
) => {
  const reader = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  })
    .pipeThrough(through)
    .getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      const result = new Uint8Array(length);
      let offset = 0;

      for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
      }

      return result;
    }

    length += value.length;

    if (length > MAX_TRANSFER_LENGTH) {
      await reader.cancel();
      throw new Error("too large");
    }

    chunks.push(value);
  }
};

/** The backup file's contents. */
export const toBackup = ({ store, theme }: Transfer) =>
  JSON.stringify({ app: APP, v: PACKAGE_VERSION, data: store, theme });

/** A code to paste, or to ride along in a link. */
export async function toCode(transfer: Transfer): Promise<string> {
  const bytes = new TextEncoder().encode(toBackup(transfer));

  // Missing before Safari 16.4. The longer code still works.
  if (typeof CompressionStream === "undefined") {
    return PLAIN_PREFIX + toBase64Url(bytes);
  }

  // Gzip carries its own checksum, so a cut-off or altered code is rejected.
  return (
    GZIP_PREFIX + toBase64Url(await transform(bytes, new CompressionStream("gzip")))
  );
}

const unpack = async (code: string): Promise<string> => {
  if (code.startsWith(PLAIN_PREFIX)) {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      fromBase64Url(code.slice(PLAIN_PREFIX.length)),
    );
  }

  if (!code.startsWith(GZIP_PREFIX)) {
    throw new Error("not a code");
  }

  if (typeof DecompressionStream === "undefined") {
    throw new TransferError(
      "This browser is too old to read that code. Save a backup file at the old address and choose it here.",
    );
  }

  return new TextDecoder("utf-8", { fatal: true }).decode(
    await transform(
      fromBase64Url(code.slice(GZIP_PREFIX.length)),
      new DecompressionStream("gzip"),
    ),
  );
};

/** Reads a transfer link, a pasted code, or the contents of a backup file. */
export async function fromText(input: string): Promise<Transfer> {
  const text = input.trim();

  if (!text) {
    throw new TransferError("Paste your transfer code first.");
  }

  if (text.length > MAX_TRANSFER_LENGTH) {
    throw new TransferError("That is too large to be Bhalo progress.");
  }

  let content: unknown;

  try {
    // Messaging apps like to wrap long codes over several lines.
    const code = text.slice(text.indexOf("#") + 1).replace(/\s+/g, "");
    content = JSON.parse(text.startsWith("{") ? text : await unpack(code));
  } catch (problem) {
    throw problem instanceof TransferError ? problem : new TransferError(UNREADABLE);
  }

  if (!isObject(content) || content.app !== APP || !isObject(content.data)) {
    throw new TransferError("That is not Bhalo progress.");
  }

  if (content.v !== PACKAGE_VERSION) {
    throw new TransferError(
      "That came from a different version of Bhalo. Reload this page and try again.",
    );
  }

  const store = normalizeStore({
    activeCurriculumId: content.data.activeCurriculumId,
    byCurriculum: record(content.data.byCurriculum, cleanProgress),
  });

  if (!hasProgress(store)) {
    throw new TransferError("There is no saved progress in that.");
  }

  return {
    store,
    theme: content.theme === "light" || content.theme === "dark" ? content.theme : null,
  };
}
