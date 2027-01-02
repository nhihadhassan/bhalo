"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@clerk/react";
import { getSyncStatus, setSyncStatus, syncNow } from "@/lib/account-sync";
import { onProgressChange, useOwner } from "@/lib/progress-store";

/** Long enough to gather several answers into one save. */
const QUIET_MS = 10_000;
/** A lesson without a pause is still saved this often. */
const LONGEST_MS = 60_000;

/** Saves and fetches in the background while someone is signed in. */
export function SyncRunner() {
  const owner = useOwner();
  const { getToken, isLoaded, isSignedIn, userId } = useAuth();
  const token = useRef(getToken);
  const isTheirs = Boolean(owner) && isSignedIn === true && userId === owner;

  useEffect(() => {
    token.current = getToken;
  }, [getToken]);

  useEffect(() => {
    if (isLoaded && owner && !isTheirs) {
      setSyncStatus({
        state: "signed-out",
        message: "Sign in again to keep saving to your account.",
      });
    }
  }, [isLoaded, isTheirs, owner]);

  useEffect(() => {
    if (!isTheirs || !owner) {
      return;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    let waitingSince: number | null = null;
    let isSyncing = false;
    let stopped = false;

    const sync = async () => {
      clearTimeout(timer);
      waitingSince = null;

      if (stopped || isSyncing || getSyncStatus().state === "gone") {
        return;
      }

      isSyncing = true;
      const isSaved = await syncNow(owner, () => token.current());
      isSyncing = false;

      if (!isSaved && !stopped) {
        clearTimeout(timer);
        timer = setTimeout(sync, LONGEST_MS);
      }
    };

    const soon = () => {
      const now = Date.now();
      waitingSince ??= now;
      clearTimeout(timer);
      timer = setTimeout(
        sync,
        Math.max(0, Math.min(QUIET_MS, waitingSince + LONGEST_MS - now)),
      );
    };

    const onVisibility = () => {
      const savedAt = getSyncStatus().savedAt ?? 0;

      // Leaving: save what is waiting. Coming back: fetch what others did.
      if (
        document.visibilityState === "hidden"
          ? waitingSince !== null
          : Date.now() - savedAt > LONGEST_MS
      ) {
        void sync();
      }
    };

    void sync();
    const stopWatching = onProgressChange(soon);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", sync);

    return () => {
      stopped = true;
      clearTimeout(timer);
      stopWatching();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", sync);
    };
  }, [isTheirs, owner]);

  return null;
}
