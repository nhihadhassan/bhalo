import { NEW_SITE_URL } from "./site-metadata";

/** A publishable key is `pk_<env>_` and then Clerk's address in base64, ending in `$`. */
export function clerkHost(publishableKey: string): string | null {
  const encoded = /^pk_(?:test|live)_([A-Za-z0-9+/=_-]+)$/.exec(publishableKey)?.[1];

  if (!encoded) {
    return null;
  }

  try {
    return /^([a-z0-9.-]+)\$$/.exec(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")))?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * Accounts are on only where this public key is set. Without it Bhalo works as
 * it always has: no account pages, and nothing loaded from or sent to Clerk.
 */
const key = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() ?? "";

export const CLERK_KEY = clerkHost(key) ? key : null;

/** Live sign-ins belong to the new address. The old one keeps guests only. */
export const accountsWorkAt = (origin: string | null) =>
  CLERK_KEY !== null &&
  origin !== null &&
  (origin === NEW_SITE_URL || !CLERK_KEY.startsWith("pk_live_"));
