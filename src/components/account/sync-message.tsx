"use client";

import { useSyncExternalStore } from "react";
import { getStartStatus, getSyncStatus, watchSyncStatus } from "@/lib/account-sync";

export const useSyncStatus = () =>
  useSyncExternalStore(watchSyncStatus, getSyncStatus, getStartStatus);

/** Whether their progress is in their account, in one line. */
export function SyncMessage() {
  const { message, savedAt, state } = useSyncStatus();
  const time = savedAt
    ? new Date(savedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : null;

  return (
    <p role="status" className="text-sm font-semibold leading-6 text-slate-600 dark:text-slate-300">
      {state === "saving"
        ? "Saving…"
        : (message ?? (time ? `Saved to your account at ${time}.` : "Connecting to your account…"))}
    </p>
  );
}
