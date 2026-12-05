import { currentUser } from "@/lib/auth";

/** Staff-only: throws on purpose so you can check error reporting works on a new deployment. */
export async function POST() {
  const u = await currentUser();
  if (!u || (u.role !== "staff" && u.role !== "admin")) return Response.json({ error: "Staff only" }, { status: 403 });
  throw new Error("Test error from /admin/errors (sent on purpose)");
}
