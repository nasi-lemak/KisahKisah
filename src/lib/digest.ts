import "server-only";
import { all, one, run } from "./db";
import { sendMail } from "./mail";
import { siteUrl } from "./site";
import { forYou } from "./recommend";
import { activeEvents } from "./events";
import { emailPrefs, unsubscribe } from "./email-prefs";
import { digestDue } from "./email-prefs-core";

/** Notification kinds worth a weekly recap. Account, security and staff notices are excluded. */
const DIGEST_KINDS = ["follow", "comment", "mention", "sticker", "list", "review", "achievement", "points", "cinema", "campaign"];

type Member = { id: number; email: string; name: string; country: string | null; sent: string | null };

/** The plain-text weekly recap for one member, or null when there's nothing new to tell them. */
export function digestFor(userId: number, base: string, country: string | null) {
  const marks = DIGEST_KINDS.map(() => "?").join(",");
  const items = all<{ icon: string; title: string; body: string }>(
    `SELECT icon, title, body FROM notifications WHERE user_id = ? AND kind IN (${marks})
     AND created_at >= datetime('now', '-7 days') ORDER BY id DESC LIMIT 20`,
    userId, ...DIGEST_KINDS,
  );
  if (!items.length) return null;
  const lines = items.slice(0, 8).map((n) => `${n.icon} ${n.title}${n.body ? ` — ${n.body}` : ""}`);
  if (items.length > 8) lines.push(`…and ${items.length - 8} more on KisahKisah: ${base}/`);

  const picks = forYou(userId, 3)
    .map((p) => one<{ title: string; slug: string; year: number | null }>("SELECT title, slug, year FROM films WHERE id = ?", p.id))
    .filter((f): f is { title: string; slug: string; year: number | null } => !!f)
    .map((f) => `• ${f.title}${f.year ? ` (${f.year})` : ""}: ${base}/film/${f.slug}`);
  const events = activeEvents(undefined, country).slice(0, 2).map((e) => `• ${e.name}, ${e.daysLeft} day${e.daysLeft === 1 ? "" : "s"} left: ${base}/events/${e.id}`);

  const parts = [`Your week on KisahKisah:\n\n${lines.join("\n")}`];
  if (picks.length) parts.push(`Picked for you:\n${picks.join("\n")}`);
  if (events.length) parts.push(`On now:\n${events.join("\n")}`);
  return { count: items.length, text: parts.join("\n\n") };
}

/** Weekly recap for members who opted in (on by default) and had something happen. Safe to run often. */
export async function runDigests(limit = 300): Promise<{ sent: number; skipped: number }> {
  const base = await siteUrl();
  const members = all<Member>(
    `SELECT id, email, display_name name, home_country country, digest_sent_at sent FROM users
     WHERE email IS NOT NULL AND email_verified_at IS NOT NULL AND suspended_at IS NULL AND deleted_at IS NULL
       AND (digest_sent_at IS NULL OR digest_sent_at <= datetime('now', '-156 hours'))
     ORDER BY COALESCE(digest_sent_at, '') LIMIT ?`,
    limit,
  );
  let sent = 0, skipped = 0;
  for (const m of members) {
    if (!emailPrefs(m.id).digest) { skipped++; continue; }
    const d = digestFor(m.id, base, m.country);
    if (!d || !digestDue(m.sent, Date.now(), d.count)) { skipped++; continue; }
    // Claim first so overlapping runs never double-send.
    const claimed = run(
      "UPDATE users SET digest_sent_at = datetime('now') WHERE id = ? AND digest_sent_at IS ?", m.id, m.sent,
    );
    if (Number(claimed.changes) !== 1) continue;
    const unsub = unsubscribe(base, m.id, "digest");
    await sendMail({
      to: m.email,
      subject: `Your week on KisahKisah: ${d.count} new`,
      text: `Hi ${m.name},\n\n${d.text}\n\nKisahKisah${unsub.footer}`,
      headers: unsub.headers,
    });
    sent++;
  }
  return { sent, skipped };
}
