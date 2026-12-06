/** @username: 3–20 lowercase letters, digits or underscores, not part of an email address or a URL path. */
const MENTION = /(^|[^a-z0-9_@/.])@([a-z0-9_]{3,20})(?![a-z0-9_])/gi;

/** Usernames mentioned in a text, lowercased, first occurrence order, at most `max`. */
export function mentionsIn(text: string, max = 10): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(MENTION)) {
    const u = m[2].toLowerCase();
    if (!out.includes(u)) out.push(u);
    if (out.length >= max) break;
  }
  return out;
}

/** Split text into plain strings and mentions, for rendering mentions as links. */
export function splitMentions(text: string): (string | { username: string; raw: string })[] {
  const parts: (string | { username: string; raw: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION)) {
    const start = m.index! + m[1].length;
    if (start > last) parts.push(text.slice(last, start));
    parts.push({ username: m[2].toLowerCase(), raw: `@${m[2]}` });
    last = start + m[2].length + 1;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
