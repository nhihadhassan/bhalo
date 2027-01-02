/**
 * Connects this device's progress to the learner's account. The rules for
 * combining the two are in `progress-sync`.
 */
import { COURSE_IDS } from "@/lib/courses";
import { emptyProgress } from "@/lib/progress-check";
import {
  getOwner,
  readLatestStore,
  readSyncNotes,
  writeSyncedCourse,
  writeSyncNotes,
  type SyncNotes,
} from "@/lib/progress-store";
import {
  newCourseSync,
  syncAll,
  type CourseSync,
  type SavedCourse,
  type SaveRequest,
} from "@/lib/progress-sync";
import type { CurriculumId } from "@/types/learning";

export type GetToken = () => Promise<string | null>;

/** A refusal from Bhalo's server, in words meant for the learner. */
export class AccountError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 20_000;

export async function callAccount<T>(
  getToken: GetToken,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const token = await getToken();

  if (!token) {
    throw new AccountError("signed_out", "Sign in again to reach your account.");
  }

  const response = await fetch(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const reply = await response.json().catch(() => null);

  if (!response.ok) {
    throw new AccountError(
      reply?.code ?? "unavailable",
      reply?.error ?? "Bhalo could not reach your account. Try again soon.",
    );
  }

  return reply as T;
}

export type Pulled = {
  since: string;
  courses: Partial<Record<CurriculumId, SavedCourse>>;
};

export function readNotes(who: string): SyncNotes {
  const notes = (readSyncNotes(who) ?? {}) as Partial<SyncNotes>;

  return {
    since: notes.since ?? null,
    courses: notes.courses ?? {},
    replaced: notes.replaced ?? {},
    leftGuest: notes.leftGuest ?? false,
  };
}

export const writeNotes = (who: string, change: Partial<SyncNotes>) =>
  writeSyncNotes(who, { ...readNotes(who), ...change });

/** Stops as soon as the device is showing someone else. */
function stillShowing(who: string) {
  if (getOwner() !== who) {
    throw new AccountError("switched", "Someone else is using Bhalo here now.");
  }
}

async function run(who: string, getToken: GetToken): Promise<void> {
  await syncAll({
    courses: COURSE_IDS,
    pull: async (known) => {
      const query = Object.entries(known)
        .filter(([, revision]) => revision > 0)
        .map(([course, revision]) => `${course}.${revision}`)
        .join(",");
      const pulled = await callAccount<Pulled>(getToken, "GET", `/api/progress?known=${query}`);

      stillShowing(who);

      // Deleted and made again elsewhere: what this device remembers is void.
      if (pulled.since !== readNotes(who).since) {
        throw new AccountError("no_account", "This account was deleted.");
      }

      return pulled.courses;
    },
    save: async (request: SaveRequest) => {
      const result = await callAccount<{ saved: boolean; current: SavedCourse }>(
        getToken,
        "PUT",
        "/api/progress",
        request,
      );

      stillShowing(who);
      return result;
    },
    readProgress: (course) => {
      stillShowing(who);
      return readLatestStore().byCurriculum[course] ?? emptyProgress();
    },
    writeProgress: (course, progress) => {
      stillShowing(who);
      writeSyncedCourse(course, progress);
    },
    readSync: (course) => {
      const notes = readNotes(who);

      return {
        ...newCourseSync(),
        ...(notes.courses[course] as CourseSync | undefined),
        replace: notes.replaced[course] ?? null,
      };
    },
    writeSync: (course, { replace, ...sync }) => {
      const notes = readNotes(who);
      const replaced = { ...notes.replaced };

      if (replace === null) {
        delete replaced[course];
      } else {
        replaced[course] = replace;
      }

      writeNotes(who, { courses: { ...notes.courses, [course]: sync }, replaced });
    },
    newId: () => crypto.randomUUID(),
  });
}

// --- What the learner is told ----------------------------------------------

export type SyncStatus = {
  state: "idle" | "saving" | "saved" | "waiting" | "signed-out" | "gone";
  savedAt: number | null;
  message: string | null;
};

const START: SyncStatus = { state: "idle", savedAt: null, message: null };
let status = START;
const watchers = new Set<() => void>();

export const getSyncStatus = () => status;
export const getStartStatus = () => START;

export function watchSyncStatus(watcher: () => void) {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
}

export function setSyncStatus(next: Partial<SyncStatus>) {
  status = { ...status, ...next };
  watchers.forEach((watcher) => watcher());
}

let running: Promise<boolean> | null = null;

/**
 * Syncs once, in one tab at a time. True when everything here is in the
 * account. Called while it is already running, it waits and then runs again,
 * because the change that asked for it may have been too late for that one.
 */
export async function syncNow(who: string, getToken: GetToken): Promise<boolean> {
  while (running) {
    await running;
  }

  running = attempt(who, getToken).finally(() => {
    running = null;
  });

  return running;
}

async function attempt(who: string, getToken: GetToken): Promise<boolean> {
  setSyncStatus({ state: "saving", message: null });

  try {
    await (navigator.locks
      ? navigator.locks.request("bhalo-sync", () => run(who, getToken))
      : run(who, getToken));
    setSyncStatus({ state: "saved", savedAt: Date.now() });
    return true;
  } catch (error) {
    const code = error instanceof AccountError ? error.code : "offline";

    setSyncStatus({
      state: code === "signed_out" ? "signed-out" : code === "no_account" ? "gone" : "waiting",
      message:
        error instanceof AccountError
          ? error.message
          : "Not saved to your account yet. Your progress is safe on this device.",
    });
    return false;
  }
}
