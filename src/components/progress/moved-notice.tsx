"use client";

import Link from "next/link";
import { useOrigin } from "@/lib/use-origin";
import { isHomeScreenApp } from "@/lib/home-screen";
import { useProgress } from "@/lib/progress-store";
import { hasProgress } from "@/lib/progress-transfer";
import { NEW_SITE_URL, OLD_SITE_URL } from "@/lib/site-metadata";

const NEW_HOST = new URL(NEW_SITE_URL).host;
const buttonClass =
  "inline-flex min-h-11 shrink-0 items-center justify-center rounded-2xl bg-violet-600 px-5 text-sm font-black text-white transition hover:bg-violet-500 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-teal-200";

/**
 * Tells learners at the old address about the new one. The old address is
 * never redirected, because their progress is only readable from there.
 */
export function MovedNotice() {
  const origin = useOrigin();
  const { store } = useProgress();

  if (origin !== OLD_SITE_URL) {
    return null;
  }

  const saved = hasProgress(store);

  return (
    <aside
      aria-labelledby="moved-heading"
      className="mb-5 flex flex-col gap-4 rounded-3xl border border-violet-200 bg-violet-50 p-5 sm:flex-row sm:items-center sm:justify-between dark:border-violet-400/30 dark:bg-violet-400/10"
    >
      <div>
        <h2
          id="moved-heading"
          className="text-base font-black text-slate-950 dark:text-slate-50"
        >
          Bhalo has moved
        </h2>
        <p className="mt-1 text-sm font-semibold leading-6 text-slate-600 dark:text-slate-300">
          Learn at{" "}
          {saved && !isHomeScreenApp() ? (
            <a
              href={NEW_SITE_URL}
              className="text-violet-700 underline underline-offset-4 dark:text-violet-300"
            >
              {NEW_HOST}
            </a>
          ) : (
            NEW_HOST
          )}{" "}
          from now on.
          {saved ? " Bring your progress with you. It stays here too." : ""}
        </p>
      </div>
      {saved ? (
        <Link href="/move-progress" className={buttonClass}>
          Move my progress
        </Link>
      ) : (
        <a href={NEW_SITE_URL} className={buttonClass}>
          Go to the new address
        </a>
      )}
    </aside>
  );
}
