import { createRemoteJWKSet, errors, importSPKI, jwtVerify, type JWTVerifyGetKey } from "jose";
import { CLERK_KEY, clerkHost } from "@/lib/account-config";
import { SITE_URL } from "@/lib/site-metadata";
import { Problem } from "@/server/problem";

/**
 * Clerk signs a short-lived pass for each signed-in learner. Checking one needs
 * only Clerk's public keys, so Bhalo holds no Clerk secret at all.
 */
export type Learner = {
  id: string;
  /** Minutes since they last typed a password or a code. */
  provedMinutesAgo: number;
};

const host = CLERK_KEY && clerkHost(CLERK_KEY);
let keys: JWTVerifyGetKey | null = null;

function publicKeys(): JWTVerifyGetKey {
  if (!keys) {
    const pinned = process.env.CLERK_JWT_KEY?.replace(/\\n/g, "\n").trim();

    keys = pinned
      ? () => importSPKI(pinned, "RS256")
      : createRemoteJWKSet(new URL(`https://${host}/.well-known/jwks.json`));
  }

  return keys;
}

const signInAgain = () => new Problem(401, "signed_out", "Sign in again to reach your account.");

/** Passes made for any other address are refused. */
const isOurs = (party: unknown, request: Request) =>
  party === SITE_URL ||
  (process.env.VERCEL_ENV !== "production" && party === new URL(request.url).origin);

export async function requireLearner(request: Request): Promise<Learner> {
  if (!host) {
    throw new Problem(404, "off", "Accounts are not available yet.");
  }

  const pass = /^Bearer (\S{1,8000})$/.exec(request.headers.get("authorization") ?? "")?.[1];

  if (!pass) {
    throw signInAgain();
  }

  try {
    const { payload } = await jwtVerify(pass, publicKeys(), {
      issuer: `https://${host}`,
      algorithms: ["RS256"],
      requiredClaims: ["sub", "sid", "azp", "exp"],
      clockTolerance: 5,
    });

    // "pending" means Clerk still wants something from them before they are in.
    if (!payload.sub || !isOurs(payload.azp, request) || payload.sts === "pending") {
      throw signInAgain();
    }

    const age = Array.isArray(payload.fva) ? Number(payload.fva[0]) : -1;

    return { id: payload.sub, provedMinutesAgo: age >= 0 ? age : Number.POSITIVE_INFINITY };
  } catch (error) {
    // Anything else, such as not reaching Clerk, is not the learner's doing.
    if (
      error instanceof errors.JWTInvalid ||
      error instanceof errors.JWSInvalid ||
      error instanceof errors.JWTExpired ||
      error instanceof errors.JWTClaimValidationFailed ||
      error instanceof errors.JWSSignatureVerificationFailed ||
      error instanceof errors.JWKSNoMatchingKey ||
      error instanceof errors.JOSEAlgNotAllowed ||
      error instanceof errors.JOSENotSupported
    ) {
      throw signInAgain();
    }

    throw error;
  }
}
