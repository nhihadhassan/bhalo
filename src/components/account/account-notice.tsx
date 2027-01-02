"use client";

import Link from "next/link";
import { useSyncStatus } from "@/components/account/sync-message";
import { useOwner } from "@/lib/progress-store";

/** Shown only when progress has stopped reaching the account. */
export function AccountNotice() {
  const owner = useOwner();
  const { state } = useSyncStatus();

  if (!owner || (state !== "signed-out" && state !== "gone")) {
    return null;
  }

  return (
    <p
      role="status"
      className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 dark:border-amber-300/25 dark:bg-amber-400/10 dark:text-amber-100"
    >
      {state === "gone"
        ? "This account was deleted, so your progress is only on this device."
        : "You are signed out, so your progress is only on this device."}{" "}
      <Link href="/account" className="inline-flex min-h-11 items-center font-black underline underline-offset-4">
        {state === "gone" ? "See your choices" : "Sign in again"}
      </Link>
    </p>
  );
}
