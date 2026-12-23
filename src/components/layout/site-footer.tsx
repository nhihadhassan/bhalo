import { cn } from "@/lib/utils";

const MORE_PROJECTS = [
  { href: "https://reeltalk.nhihadhassan.ca", label: "Reel Talk, film diary" },
  { href: "https://geomaster.nhihadhassan.ca", label: "GeoMaster, geography game" },
];

const linkClass =
  "inline-flex min-h-11 items-center underline-offset-4 hover:text-violet-700 hover:underline focus-visible:outline-violet-700! dark:hover:text-violet-300 dark:focus-visible:outline-violet-300!";

/** The course picker, Progress and Settings. Never where someone is learning. */
export function showsSiteFooter(pathname: string) {
  return pathname === "/" || pathname === "/progress" || pathname === "/settings";
}

/** Plain links, so nothing here is prefetched or saved for offline use. */
export function SiteFooter() {
  return (
    // The bottom padding on phones clears the fixed tab bar and safe area.
    <footer className="mx-auto max-w-5xl px-4 pb-28 sm:pb-5">
      <div className="mt-2 border-t border-slate-200 pt-3 text-sm sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-8 dark:border-white/10">
        <a
          href="https://www.nhihadhassan.ca"
          className={cn(
            linkClass,
            "font-extrabold text-slate-900 underline decoration-current/45 decoration-1 hover:decoration-current dark:text-slate-100",
          )}
        >
          Made by Nhihad Hassan, Toronto photographer
        </a>
        <div className="mt-1 text-slate-600 sm:mt-0 sm:flex sm:flex-wrap sm:items-center sm:gap-x-5 dark:text-slate-400">
          <p id="more-projects" className="pt-2 font-semibold sm:pt-0">
            More projects
          </p>
          <ul aria-labelledby="more-projects" className="sm:flex sm:flex-wrap sm:gap-x-5">
            {MORE_PROJECTS.map((project) => (
              <li key={project.href}>
                <a href={project.href} className={cn(linkClass, "font-medium")}>
                  {project.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
