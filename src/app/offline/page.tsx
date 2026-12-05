import { getT } from "@/lib/i18n/server";
import { RetryButton } from "@/components/Pwa";

export const metadata = { title: "Offline", robots: { index: false } };

/** Cached by the service worker at install, in the member's language, and shown when there's no connection. */
export default async function Offline() {
  const t = await getT();
  return (
    <div className="mx-auto max-w-md space-y-4 pt-10 text-center">
      <div className="text-6xl">📡</div>
      <h1 className="font-display text-3xl font-bold">{t("offline.title")}</h1>
      <p className="text-muted">{t("offline.body")}</p>
      <RetryButton label={t("offline.retry")} />
    </div>
  );
}
