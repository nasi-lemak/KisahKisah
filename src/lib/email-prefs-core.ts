import { createHmac, timingSafeEqual } from "node:crypto";

/** Optional emails a member can turn off. Account and security emails always go out. */
export const EMAIL_KINDS = ["reminders", "digest", "news"] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];
export type EmailPrefs = Record<EmailKind, boolean>;
export const DEFAULT_PREFS: EmailPrefs = { reminders: true, digest: true, news: false }; // news needs opt-in

export function parsePrefs(raw: string | null | undefined): EmailPrefs {
  try {
    const o = JSON.parse(raw ?? "{}") as Partial<EmailPrefs>;
    return Object.fromEntries(EMAIL_KINDS.map((k) => [k, typeof o[k] === "boolean" ? o[k] : DEFAULT_PREFS[k]])) as EmailPrefs;
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export const isEmailKind = (x: unknown): x is EmailKind => typeof x === "string" && (EMAIL_KINDS as readonly string[]).includes(x);

/** Signed, sign-in-free unsubscribe links: the signature ties user + kind together. */
export function unsubscribeSig(secret: string, userId: number, kind: EmailKind): string {
  return createHmac("sha256", `unsub:${secret}`).update(`${userId}:${kind}`).digest("base64url").slice(0, 32);
}

export function verifyUnsubscribe(secret: string, userId: number, kind: EmailKind, sig: string): boolean {
  const want = Buffer.from(unsubscribeSig(secret, userId, kind));
  const got = Buffer.from(sig);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Should this week's digest go out? Only with something worth reading, at most weekly. */
export function digestDue(lastSent: string | null, now: number, items: number): boolean {
  if (items <= 0) return false;
  if (!lastSent) return true;
  const t = Date.parse(lastSent.includes("T") ? lastSent : `${lastSent.replace(" ", "T")}Z`);
  return !Number.isFinite(t) || now - t >= 6.5 * 86400_000;
}
