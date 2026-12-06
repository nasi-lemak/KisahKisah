import { currentUser } from "@/lib/auth";
import { createImport, MAX_UPLOAD } from "@/lib/importer";
import { limited, noteAttempt } from "@/lib/security";
import { minutes } from "@/lib/security-core";

/** Upload a Letterboxd export (.zip) or Letterboxd/IMDb CSVs. Returns the job to review. (A route, not an action: exports can be large.) */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD + 64 * 1024) return Response.json({ error: "That file is over 25 MB." }, { status: 413 });
  const key = `import:u:${user.id}`;
  const gate = limited(key, 10, 24 * 60);
  if (gate.blocked) return Response.json({ error: `That's a lot of imports for one day. Try again in ${minutes(gate.retryAfterMs)}.` }, { status: 429 });
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "Choose a file to upload." }, { status: 400 });
  }
  const files = form.getAll("file").filter((f): f is File => typeof f === "object" && "arrayBuffer" in f && f.size > 0);
  if (!files.length) return Response.json({ error: "Choose a file to upload." }, { status: 400 });
  if (files.reduce((n, f) => n + f.size, 0) > MAX_UPLOAD) return Response.json({ error: "That file is over 25 MB." }, { status: 413 });
  noteAttempt(key);
  const r = createImport(user.id, await Promise.all(files.map(async (f) => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()) }))));
  return r.error ? Response.json({ error: r.error }, { status: 422 }) : Response.json({ id: r.id });
}
