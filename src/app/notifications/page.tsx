import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { inbox, type InboxItem } from "@/lib/queries";
import { one } from "@/lib/db";
import { getI18n } from "@/lib/i18n/server";
import { LocalTime, MarkRead } from "@/components/Inbox";

export const metadata = { title: "Notifications", robots: { index: false } };

const PAGE = 40;

export default async function Notifications({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  const user = await requireUser("/notifications");
  const { before } = await searchParams;
  const cursor = Number(before) > 0 ? Number(before) : null;
  const { t, date } = await getI18n();
  const items = inbox(user.id, cursor, PAGE + 1);
  const more = items.length > PAGE;
  const shown = items.slice(0, PAGE);
  const readUpTo = one<{ r: number }>("SELECT notif_read_id r FROM users WHERE id = ?", user.id)?.r ?? 0;

  // Group by day, newest first: Today, Yesterday, then dates.
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
  const groups = new Map<string, InboxItem[]>();
  for (const n of shown) {
    const d = n.created_at.slice(0, 10);
    const label = d === today ? t("notif.today") : d === yesterday ? t("notif.yesterday") : date(d);
    groups.set(label, [...(groups.get(label) ?? []), n]);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="font-display text-3xl font-bold">{t("notif.title")}</h1>
      {!cursor && <MarkRead upTo={shown[0]?.id ?? 0} />}
      {shown.length === 0 && <p className="card p-6 text-muted">{t("notif.empty")}</p>}
      {[...groups].map(([label, list]) => (
        <section key={label} aria-label={label} className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</h2>
          <ul className="card divide-y divide-line overflow-hidden">
            {list.map((n) => {
              const unread = n.id > readUpTo;
              const inner = (
                <>
                  <span className="text-xl leading-none" aria-hidden>{n.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">
                      {n.title}
                      {unread && " "}
                      {unread && <span className="ml-2 rounded-full bg-saffron px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase text-ink">{t("notif.new")}</span>}
                    </span>
                    {n.body && <span className="block text-sm text-muted">{n.body}</span>}
                  </span>
                  <LocalTime utc={n.created_at} />
                </>
              );
              return (
                <li key={n.id} className={unread ? "bg-saffron/5" : undefined}>
                  {n.url ? (
                    <Link href={n.url} className="flex items-start gap-3 px-4 py-3 hover:bg-raised">{inner}</Link>
                  ) : (
                    <div className="flex items-start gap-3 px-4 py-3">{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <nav aria-label={t("notif.title")} className="flex justify-between text-sm">
        {cursor ? <Link href="/notifications" className="text-saffron">← {t("notif.newest")}</Link> : <span />}
        {more && <Link href={`/notifications?before=${shown.at(-1)!.id}`} className="text-saffron">{t("notif.older")} →</Link>}
      </nav>
    </div>
  );
}
