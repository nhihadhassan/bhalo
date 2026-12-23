import type { ReactNode } from "react";

export function PolicyPage({ children }: { children: ReactNode }) {
  return (
    <article className="mx-auto max-w-2xl leading-7 text-slate-700 dark:text-slate-300 [&_a]:font-semibold [&_a]:text-violet-700 [&_a]:underline [&_a]:underline-offset-4 dark:[&_a]:text-violet-300 [&_h1]:text-4xl [&_h1]:font-black [&_h1]:text-slate-950 dark:[&_h1]:text-slate-50 [&_h2]:mt-9 [&_h2]:text-xl [&_h2]:font-black [&_h2]:text-slate-950 dark:[&_h2]:text-slate-50 [&_li]:mt-2 [&_p]:mt-4 [&_ul]:mt-4 [&_ul]:list-disc [&_ul]:pl-5">
      {children}
    </article>
  );
}
