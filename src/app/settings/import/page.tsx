import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { recentImports } from "@/lib/importer";
import { getI18n } from "@/lib/i18n/server";
import { ImportUpload } from "@/components/ImportFlow";

export const metadata = { title: "Import" };

export default async function ImportPage() {
  const user = await requireUser("/settings/import");
  const { t, date } = await getI18n();
  const jobs = recentImports(user.id);
  return (
    <div className="mx-auto max-w-lg space-y-6">
      <p className="text-sm"><Link href="/settings" className="text-muted hover:text-white">← {t("settings.title")}</Link></p>
      <h1 className="font-display text-3xl font-bold">{t("import.title")}</h1>
      <p className="text-muted">{t("import.intro")}</p>
      <section className="card space-y-4 p-6">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>{t("import.howLb")}</li>
          <li>{t("import.howImdb")}</li>
        </ul>
        <ImportUpload />
        <p className="text-xs text-muted">{t("import.note")}</p>
      </section>
      {jobs.length > 0 && (
        <section className="card space-y-2 p-6">
          <h2 className="font-display text-xl font-bold">{t("import.recent")}</h2>
          <ul className="divide-y divide-line text-sm">
            {jobs.map((j) => (
              <li key={j.id} className="flex items-center justify-between gap-3 py-2">
                <span>{t(`import.source.${j.source as "letterboxd" | "imdb"}`)} · {date(j.created_at)}</span>
                {j.status === "done" ? (
                  <span className="text-muted">{t("import.statusDone")}</span>
                ) : (
                  <Link href={`/settings/import/${j.id}`} className="text-saffron">{t("import.statusReview")} →</Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
