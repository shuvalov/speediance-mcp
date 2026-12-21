export const SERVER_VERSION = "1.1.0";

const textEncoder = new TextEncoder();

type SubtleWithTimingSafeEqual = SubtleCrypto & {
  timingSafeEqual?: (a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView) => boolean;
};

/**
 * Constant-time secret comparison using fixed-length SHA-256 digests so
 * candidate length never leaks via early exit or byte-by-byte timing.
 */
export async function verifyOwnerPassword(
  candidate: string | null,
  expected: string | undefined,
): Promise<boolean> {
  if (!expected || expected.trim().length === 0) return false;
  if (!candidate || candidate.length === 0) return false;

  const [candidateDigest, expectedDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", textEncoder.encode(candidate)),
    crypto.subtle.digest("SHA-256", textEncoder.encode(expected)),
  ]);

  const subtle = crypto.subtle as SubtleWithTimingSafeEqual;
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(candidateDigest, expectedDigest);
  }

  const a = new Uint8Array(candidateDigest);
  const b = new Uint8Array(expectedDigest);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

/** Constant-time check of an `Authorization: Bearer <token>` header. */
export async function verifyBearerToken(
  authHeader: string | null,
  expectedToken: string | undefined,
): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  return verifyOwnerPassword(authHeader.slice("Bearer ".length), expectedToken);
}
