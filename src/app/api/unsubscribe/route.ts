import { isEmailKind, verifyUnsubscribe } from "@/lib/email-prefs-core";
import { setEmailPref, unsubscribeSecret } from "@/lib/email-prefs";

/** RFC 8058 one-click unsubscribe (mail apps POST here from the List-Unsubscribe header). */
export async function POST(req: Request) {
  const u = new URL(req.url);
  const userId = Number(u.searchParams.get("u"));
  const kind = u.searchParams.get("k");
  const sig = u.searchParams.get("s") ?? "";
  if (!Number.isInteger(userId) || !isEmailKind(kind) || !verifyUnsubscribe(unsubscribeSecret(), userId, kind, sig)) return new Response("Invalid link", { status: 400 });
  setEmailPref(userId, kind, false);
  return new Response("Unsubscribed", { status: 200 });
}
