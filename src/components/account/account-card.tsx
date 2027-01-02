"use client";

import Link from "next/link";
import { SyncMessage } from "@/components/account/sync-message";
import { useOwner } from "@/lib/progress-store";

/** The account section of Settings. */
export function AccountCard() {
  const owner = useOwner();

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0 flex-1 basis-56">
        {owner ? (
          <SyncMessage />
        ) : (
          <p className="text-sm font-semibold leading-6 text-slate-600 dark:text-slate-300">
            Optional. A free account keeps your progress the same on your phone
            and computer.
          </p>
        )}
      </div>
      <Link
        href="/account"
        className="inline-flex min-h-11 items-center rounded-xl bg-slate-900 px-4 text-sm font-black text-white transition hover:bg-slate-700 dark:bg-white/15 dark:hover:bg-white/25"
      >
        {owner ? "Manage account" : "Sign in or sign up"}
      </Link>
    </div>
  );
}
