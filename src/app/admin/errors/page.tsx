import { all } from "@/lib/db";
import { resolveError } from "@/app/admin/actions";
import { TestErrorButton } from "@/components/admin/TestErrorButton";

type Row = { fingerprint: string; message: string; stack: string; route: string; kind: string; method: string; digest: string | null; count: number; first_seen: string; last_seen: string; resolved_at: string | null };

export default function Errors() {
  const rows = all<Row>("SELECT * FROM error_log ORDER BY resolved_at IS NOT NULL, last_seen DESC LIMIT 100");
  return (
    <div className="space-y-4">
      <h1 className="font-display text-3xl font-extrabold">Server errors</h1>
      <p className="text-sm text-muted">Grouped by message and route. Members see a generic error page; the <code>digest</code> shown to them matches the one here. No request bodies, headers or query strings are stored. A new occurrence reopens a resolved error.</p>
      <TestErrorButton />
      {rows.length === 0 && <div className="glass p-6 text-sm text-muted">No errors recorded. 🎉</div>}
      {rows.map((r) => (
        <details key={r.fingerprint} className={`glass p-4 ${r.resolved_at ? "opacity-60" : ""}`}>
          <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
            <span className="chip py-0 text-xs">{r.count}×</span>
            <b className="min-w-0 flex-1 truncate">{r.message}</b>
            <span className="text-xs text-muted">{r.method} {r.route} · {r.kind}</span>
            <span className="text-xs text-muted">last {r.last_seen} UTC{r.resolved_at ? " · resolved" : ""}</span>
          </summary>
          <pre className="mt-3 overflow-x-auto whitespace-pre-wrap rounded-lg bg-black/30 p-3 text-xs" tabIndex={0}>{r.stack || "(no stack)"}</pre>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
            <span>first {r.first_seen} UTC</span>{r.digest && <span>digest {r.digest}</span>}
            {!r.resolved_at && <form action={resolveError.bind(null, r.fingerprint)} className="ml-auto"><button className="chip">Mark resolved</button></form>}
          </div>
        </details>
      ))}
    </div>
  );
}
