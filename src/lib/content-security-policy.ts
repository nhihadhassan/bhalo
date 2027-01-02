/**
 * What a page may load and where it may send things. Next puts inline scripts
 * in static pages, so scripts need 'unsafe-inline'; a nonce would force every
 * page to render per request.
 */
export function contentSecurityPolicy(
  development: boolean,
  /** Clerk's address for this site, when accounts are on. */
  clerk: string | null = null,
): string {
  const devOnly = (value: string) => (development ? ` ${value}` : "");
  const forClerk = (value: string) => (clerk ? ` ${value}` : "");
  const protect = "https://*.protect.clerk.com";
  const challenge = "https://challenges.cloudflare.com";

  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${devOnly("'unsafe-eval'")}${forClerk(`https://${clerk} ${challenge} ${protect}`)}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${forClerk("https://img.clerk.com")}`,
    "font-src 'self'",
    `connect-src 'self'${forClerk(`https://${clerk} ${protect}:*`)}`,
    "media-src 'self'",
    `worker-src 'self'${forClerk("blob:")}`,
    `frame-src ${clerk ? `${challenge} ${protect}` : "'none'"}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
