import "server-only";
import { all } from "./db";
import { notify } from "./rewards";
import { blockedBetween } from "./moderation";
import { mentionsIn } from "./mention-core";

/** Tell up to 5 mentioned members (not yourself, not people you've blocked or who blocked you, not `skip`). */
export function notifyMentions(author: { id: number; display_name: string }, text: string, where: string, url: string, skip: number[] = []): number {
  const names = mentionsIn(text, 5);
  if (!names.length) return 0;
  const users = all<{ id: number }>(
    `SELECT id FROM users WHERE username IN (${names.map(() => "?").join(",")}) AND deleted_at IS NULL AND suspended_at IS NULL`, ...names,
  );
  let n = 0;
  for (const u of users) {
    if (u.id === author.id || skip.includes(u.id) || blockedBetween(author.id, u.id)) continue;
    notify(u.id, "mention", "📣", `${author.display_name} mentioned you ${where}`, text.replace(/\s+/g, " ").slice(0, 100), url);
    n++;
  }
  return n;
}
