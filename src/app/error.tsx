"use client";

import Link from "next/link";

export default function ErrorScreen({ reset }: { reset: () => void }) {
  return (
    <section role="alert" className="mx-auto max-w-2xl px-4 py-12 text-center">
      <h1 className="text-3xl font-black text-slate-950 dark:text-slate-50">
        Something went wrong
      </h1>
      <p className="mx-auto mt-3 max-w-md text-slate-600 dark:text-slate-300">
        Your progress is saved on this device. Try this page again, or head back
        to your lessons.
      </p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="inline-flex min-h-12 items-center rounded-2xl bg-violet-600 px-5 py-3 font-black text-white transition hover:bg-violet-500"
        >
          Try again
        </button>
        <Link
          href="/lessons"
          className="inline-flex min-h-12 items-center rounded-2xl border border-slate-200 bg-white px-5 py-3 font-black text-slate-800 dark:border-white/10 dark:bg-white/10 dark:text-slate-100"
        >
          Back to lessons
        </Link>
      </div>
    </section>
  );
}
