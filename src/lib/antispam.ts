import "server-only";
import { all } from "./db";
import { limited, noteAttempt } from "./security";
import { minutes } from "./security-core";
import { containsLink, fingerprint, isNewAccount, POST_LIMITS } from "./antispam-core";

type Poster = { id: number; created_at: string; email_verified_at: string | null; role: string };
type Kind = keyof typeof POST_LIMITS;

/**
 * Checks before posting a review, comment or catalogue. Returns an error message, or null.
 * Staff are exempt. Call `notePost` after a successful post.
 */
export function postingProblem(user: Poster, kind: Kind, texts: string[]): string | null {
  if (user.role === "staff" || user.role === "admin") return null;
  const { n, min } = POST_LIMITS[kind];
  const gate = limited(`post:${kind}:${user.id}`, n, min);
  if (gate.blocked) return `You're posting very fast. Take a break and try again in ${minutes(gate.retryAfterMs)}.`;
  if (texts.some((t) => t && containsLink(t)) && isNewAccount(user.created_at, user.email_verified_at)) {
    return "New accounts can share links after confirming their email (Settings), or after their first day.";
  }
  if (kind === "comment" && texts[0]) {
    const fp = fingerprint(texts[0]);
    if (fp.length >= 8) {
      const recent = all<{ body: string }>("SELECT body FROM comments WHERE user_id = ? AND created_at >= datetime('now', '-1 hour')", user.id);
      if (recent.filter((c) => fingerprint(c.body) === fp).length >= 2) return "You've already posted that. Try saying something new!";
    }
  }
  return null;
}

export function notePost(userId: number, kind: Kind) {
  noteAttempt(`post:${kind}:${userId}`);
}
