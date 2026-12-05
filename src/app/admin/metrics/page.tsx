import { all, one } from "@/lib/db";
import { DailyBars } from "@/components/admin/DailyBars";

const DAYS = 30;

/** Fill missing days with zero so the bars line up. */
function series(rows: { d: string; n: number }[]): { day: string; n: number }[] {
  const by = new Map(rows.map((r) => [r.d, r.n]));
  return Array.from({ length: DAYS }, (_, i) => {
    const day = new Date(Date.now() - (DAYS - 1 - i) * 86400000).toISOString().slice(0, 10);
    return { day, n: by.get(day) ?? 0 };
  });
}
const daily = (table: string, col = "created_at", extra = "") =>
  series(all<{ d: string; n: number }>(`SELECT date(${col}) d, COUNT(*) n FROM ${table} WHERE ${col} >= date('now', '-${DAYS - 1} days') ${extra} GROUP BY d`));

export default function Metrics() {
  const active = series(all<{ d: string; n: number }>(
    `SELECT d, COUNT(DISTINCT user_id) n FROM (
       SELECT date(created_at) d, user_id FROM logs WHERE created_at >= date('now', '-${DAYS - 1} days')
       UNION ALL SELECT date(created_at), user_id FROM reviews WHERE created_at >= date('now', '-${DAYS - 1} days')
       UNION ALL SELECT date(created_at), user_id FROM comments WHERE created_at >= date('now', '-${DAYS - 1} days')
     ) GROUP BY d`,
  ));
  const n = (sql: string) => one<{ n: number }>(sql)?.n ?? 0;
  const activeIn = (days: number) => n(`SELECT COUNT(DISTINCT user_id) n FROM (
    SELECT user_id FROM logs WHERE created_at >= datetime('now', '-${days} days')
    UNION SELECT user_id FROM reviews WHERE created_at >= datetime('now', '-${days} days')
    UNION SELECT user_id FROM comments WHERE created_at >= datetime('now', '-${days} days'))`);
  // Came back: members who joined 8–37 days ago and did something after their first day.
  const cohort = one<{ joined: number; returned: number }>(
    `SELECT COUNT(*) joined, SUM(EXISTS (
       SELECT 1 FROM logs l WHERE l.user_id = u.id AND date(l.created_at) > date(u.created_at)
       UNION ALL SELECT 1 FROM reviews r WHERE r.user_id = u.id AND date(r.created_at) > date(u.created_at))) returned
     FROM users u WHERE u.deleted_at IS NULL AND u.created_at BETWEEN datetime('now', '-37 days') AND datetime('now', '-8 days')`,
  )!;
  const tiles: [string, string, string][] = [
    ["Members", n("SELECT COUNT(*) n FROM users WHERE deleted_at IS NULL").toLocaleString(), `${n("SELECT COUNT(*) n FROM users WHERE created_at >= datetime('now', '-7 days')")} new this week`],
    ["Active today", activeIn(1).toLocaleString(), `${activeIn(7).toLocaleString()} this week · ${activeIn(30).toLocaleString()} this month`],
    ["Came back", cohort.joined ? `${Math.round((100 * (cohort.returned ?? 0)) / cohort.joined)}%` : "–", `of ${cohort.joined} who joined 8–37 days ago returned after day one`],
    ["Titles", n("SELECT COUNT(*) n FROM films").toLocaleString(), `${n("SELECT COUNT(*) n FROM reviews").toLocaleString()} reviews · ${n("SELECT COUNT(*) n FROM lists").toLocaleString()} catalogues`],
    ["Open reports", n("SELECT COUNT(DISTINCT target_type || target_id) n FROM reports WHERE status = 'open'").toLocaleString(), "Admin → Reports"],
    ["Server errors (24 h)", n("SELECT COALESCE(SUM(count), 0) n FROM error_log WHERE last_seen >= datetime('now', '-1 day') AND resolved_at IS NULL").toLocaleString(), "Admin → Errors"],
  ];
  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl font-extrabold">Metrics</h1>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map(([l, v, hint]) => (
          <div key={l} className="glass p-4">
            <div className="text-xs text-muted">{l}</div>
            <div className="font-display text-3xl font-extrabold">{v}</div>
            <div className="text-[0.7rem] text-muted">{hint}</div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">Last {DAYS} days, UTC. Active = logged, reviewed or commented that day.</p>
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        <DailyBars title="New members" data={daily("users", "created_at", "AND deleted_at IS NULL")} />
        <DailyBars title="Active members" data={active} total={`${activeIn(30).toLocaleString()} unique`} />
        <DailyBars title="Diary logs" data={daily("logs")} />
        <DailyBars title="Reviews" data={daily("reviews")} />
        <DailyBars title="Comments" data={daily("comments")} />
        <DailyBars title="Reports" data={daily("reports")} />
      </div>
    </div>
  );
}
