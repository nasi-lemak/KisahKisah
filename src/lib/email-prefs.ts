import "server-only";
import { one, run } from "./db";
import { webhookSecret } from "./cinema";
import { parsePrefs, unsubscribeSig, type EmailKind, type EmailPrefs } from "./email-prefs-core";

export function emailPrefs(userId: number): EmailPrefs {
  return parsePrefs(one<{ p: string }>("SELECT email_prefs p FROM users WHERE id = ?", userId)?.p);
}

export function setEmailPref(userId: number, kind: EmailKind, on: boolean) {
  const prefs = { ...emailPrefs(userId), [kind]: on };
  run("UPDATE users SET email_prefs = ? WHERE id = ?", JSON.stringify(prefs), userId);
}

const secret = () => process.env.UNSUBSCRIBE_SECRET || webhookSecret();

/** The footer line and headers every optional email carries (RFC 8058 one-click unsubscribe). */
export function unsubscribe(base: string, userId: number, kind: EmailKind) {
  const q = `u=${userId}&k=${kind}&s=${unsubscribeSig(secret(), userId, kind)}`;
  return {
    footer: `\n—\nDon't want these? Unsubscribe in one click: ${base}/unsubscribe?${q}\nOr choose what you get in Settings: ${base}/settings#email`,
    headers: { "List-Unsubscribe": `<${base}/api/unsubscribe?${q}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}

export { secret as unsubscribeSecret };
