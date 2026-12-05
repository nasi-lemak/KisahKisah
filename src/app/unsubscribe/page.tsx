import Link from "next/link";
import { redirect } from "next/navigation";
import { isEmailKind, verifyUnsubscribe } from "@/lib/email-prefs-core";
import { setEmailPref, unsubscribeSecret } from "@/lib/email-prefs";
import { getT } from "@/lib/i18n/server";

export const metadata = { title: "Unsubscribe", robots: { index: false } };

/** Signed link from an email footer. Asks for a click (link scanners only GET) and works without signing in. */
export default async function Unsubscribe({ searchParams }: { searchParams: Promise<{ u?: string; k?: string; s?: string; done?: string }> }) {
  const { u, k, s = "", done } = await searchParams;
  const t = await getT();
  const userId = Number(u);
  const kind = isEmailKind(k) ? k : null;
  const ok = !!kind && Number.isInteger(userId) && verifyUnsubscribe(unsubscribeSecret(), userId, kind, s);
  async function confirm() {
    "use server";
    if (ok && kind) setEmailPref(userId, kind, false);
    redirect(`/unsubscribe?u=${encodeURIComponent(u ?? "")}&k=${encodeURIComponent(k ?? "")}&s=${encodeURIComponent(s)}&done=1`);
  }
  const what = kind ? t(`unsub.kind.${kind}`) : "";
  const settings = <Link href="/settings#email" className="text-saffron">{t("unsub.settings")}</Link>;
  return (
    <div className="mx-auto max-w-md space-y-4 pt-10 text-center">
      <div className="text-5xl" aria-hidden>📭</div>
      {!ok ? (
        <>
          <h1 className="font-display text-2xl font-bold">{t("unsub.invalid")}</h1>
          <p>{settings}</p>
        </>
      ) : done ? (
        <>
          <h1 className="font-display text-2xl font-bold">{t("unsub.done")}</h1>
          <p className="text-muted">{t("unsub.doneCopy", { what })}</p>
          <p>{settings}</p>
        </>
      ) : (
        <>
          <h1 className="font-display text-2xl font-bold">{t("unsub.ask", { what })}</h1>
          <form action={confirm}><button className="btn btn-primary">{t("unsub.button")}</button></form>
        </>
      )}
    </div>
  );
}
