/** Pure anti-spam rules for posting. */

/** URLs, bare domains with a path or common TLD, and "www." links. */
export function containsLink(text: string): boolean {
  return /https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(com|net|org|io|co|me|xyz|top|ly|link|site|shop|online|click|biz|info|my|id|sg|ph|th|vn|kr)\b/i.test(text);
}

/** New until 24 hours old, unless the email is confirmed (confirmation lifts it straight away). */
export function isNewAccount(createdAt: string, emailVerifiedAt: string | null, now = Date.now()): boolean {
  if (emailVerifiedAt) return false;
  const t = Date.parse(createdAt.includes("T") ? createdAt : `${createdAt.replace(" ", "T")}Z`);
  return Number.isFinite(t) && now - t < 24 * 3600_000;
}

/** Normalised text for duplicate checks: case, spacing and punctuation don't make spam "new". */
export function fingerprint(text: string): string {
  return text.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export const POST_LIMITS = { review: { n: 20, min: 60 }, comment: { n: 40, min: 60 }, list: { n: 10, min: 60 } } as const;
