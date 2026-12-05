import "server-only";
import { createHash } from "node:crypto";
import { run } from "./db";

/** Record a server error. Same message on the same route = one row with a count (a new occurrence reopens it). */
export function recordError(e: { message: string; stack?: string; route: string; kind: string; method: string; digest?: string }) {
  try {
    const message = e.message.slice(0, 500);
    const route = e.route.split("?")[0].slice(0, 200);
    const fingerprint = createHash("sha1").update(`${message}|${route}`).digest("hex");
    // Stack: our own frames first, without absolute paths.
    const stack = (e.stack ?? "").split("\n").slice(1, 9).map((l) => l.replace(/\(?\/[^\s)]*\/(\.next|src)\//, "($1/").trim()).join("\n").slice(0, 2000);
    run(
      `INSERT INTO error_log (fingerprint, message, stack, route, kind, method, digest) VALUES (?,?,?,?,?,?,?)
       ON CONFLICT(fingerprint) DO UPDATE SET count = count + 1, last_seen = datetime('now'), digest = excluded.digest, resolved_at = NULL`,
      fingerprint, message, stack, route, e.kind.slice(0, 40), e.method.slice(0, 10), e.digest ?? null,
    );
  } catch {
    // Never let error logging cause an error.
  }
}
