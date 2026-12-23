/**
 * Writes `public/precache-manifest.js`, the list `public/sw.js` saves for
 * offline use. Runs after `next build`, so the list is read from what was
 * actually built and cannot drift from the courses.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

/** Prerendered routes that are not pages a learner opens. */
const NOT_PAGES = new Set(["/robots.txt", "/sitemap.xml", "/opengraph-image"]);

const PUBLIC_FILES = [
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/favicon.svg",
  "/favicon.ico",
  "/favicon-16x16.png",
  "/favicon-32x32.png",
  "/apple-touch-icon.png",
];

export function buildPrecacheUrls(routes, staticFiles) {
  const pages = routes.filter(
    (route) => !route.startsWith("/_") && !NOT_PAGES.has(route),
  );
  const assets = staticFiles.map(
    (file) =>
      `/_next/static/${file.split("/").map(encodeURIComponent).join("/")}`,
  );

  return [...pages.sort(), ...assets.sort(), ...PUBLIC_FILES];
}

function main() {
  const staticDir = join(".next", "static");
  const { routes } = JSON.parse(
    readFileSync(join(".next", "prerender-manifest.json"), "utf8"),
  );
  const staticFiles = readdirSync(staticDir, {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile() && !entry.name.endsWith(".map"))
    .map((entry) =>
      relative(staticDir, join(entry.parentPath, entry.name))
        .split(sep)
        .join("/"),
    );

  const urls = buildPrecacheUrls(Object.keys(routes), staticFiles);
  const missing = PUBLIC_FILES.filter(
    (url) => !existsSync(join("public", url)),
  );

  if (missing.length > 0) {
    throw new Error(`Precache lists missing files: ${missing.join(", ")}`);
  }

  const version = readFileSync(join(".next", "BUILD_ID"), "utf8").trim();
  writeFileSync(
    join("public", "precache-manifest.js"),
    `self.__PRECACHE = ${JSON.stringify({ version, urls })};\n`,
  );
  console.log(`Precache: ${urls.length} files`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
