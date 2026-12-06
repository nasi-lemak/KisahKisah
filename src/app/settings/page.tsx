import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { COUNTRIES } from "@/lib/regions";
import { SettingsForm } from "@/components/forms";
import { DeleteAccountForm, EmailSettings, PasswordSettings } from "@/components/AccountForms";
import { signOutEverywhere } from "@/app/account-actions";
import { LanguagePicker } from "@/components/LanguagePicker";
import { TwoFactorSettings } from "@/components/TwoFactor";
import { recoveryCodesLeft, requireStaff2fa } from "@/lib/twofactor";
import { getLocale, getT } from "@/lib/i18n/server";
import { EmailPrefsForm } from "@/components/EmailPrefs";
import { emailPrefs } from "@/lib/email-prefs";

export const metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ reset?: string; need2fa?: string }> }) {
  const user = await requireUser("/settings");
  const { reset, need2fa } = await searchParams;
  const staff = user.role === "staff" || user.role === "admin";
  const locale = await getLocale();
  const t = await getT();
  return (
    <div className="mx-auto max-w-lg space-y-6">
      <h1 className="font-display text-3xl font-bold">{t("settings.title")}</h1>
      {reset && <p className="rounded-md border border-jade/40 bg-jade/10 px-3 py-2 text-sm text-emerald-300">{t("settings.resetDone")}</p>}
      <div className="card p-6">
        <SettingsForm user={user} countries={COUNTRIES} />
      </div>
      <section className="card flex flex-wrap items-center justify-between gap-3 p-6">
        <h2 className="font-display text-xl font-bold">{t("lang.label")}</h2>
        <LanguagePicker id="settings-lang" current={locale} label={t("lang.label")} />
      </section>
      <section className="card space-y-4 p-6">
        <h2 className="font-display text-xl font-bold">{t("settings.security")}</h2>
        <EmailSettings email={user.email} verified={!!user.email_verified_at} />
        <hr className="border-line" />
        <PasswordSettings />
        <hr className="border-line" />
        <div id="two-step" className="scroll-mt-24 space-y-2">
          <h3 className="font-bold">{t("twofa.settings.heading")}</h3>
          {need2fa && <p className="rounded-md border border-saffron/40 bg-saffron/10 px-3 py-2 text-sm">{t("twofa.settings.need")}</p>}
          <TwoFactorSettings enabled={!!user.totp_enabled_at} codesLeft={user.totp_enabled_at ? recoveryCodesLeft(user.id) : 0} required={staff && requireStaff2fa()} />
        </div>
        <hr className="border-line" />
        <form action={signOutEverywhere} className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">{t("settings.lost")}</p>
          <button className="btn btn-ghost">{t("settings.signOutAll")}</button>
        </form>
      </section>
      <section id="email" className="card scroll-mt-24 space-y-4 p-6">
        <h2 className="font-display text-xl font-bold">{t("email.title")}</h2>
        <EmailPrefsForm initial={emailPrefs(user.id)} canReceive={!!(user.email && user.email_verified_at)} />
      </section>
      <section className="card space-y-4 p-6">
        <h2 className="font-display text-xl font-bold">{t("data.title")}</h2>
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-muted">{t("data.copy")}</p>
          <a href="/api/me/export" className="btn btn-ghost" download>{t("data.download")}</a>
        </div>
        <div className="space-y-2 rounded-xl border border-line p-3 text-sm">
          <Link href="/settings/import" className="font-semibold text-saffron">{t("import.settingsLink")} →</Link>
          <p className="text-muted">{t("import.exportNote")}</p>
          <div className="flex flex-wrap gap-2">
            <a href="/api/me/export/letterboxd?what=diary" className="chip" download>⬇ {t("import.exportDiary")}</a>
            <a href="/api/me/export/letterboxd?what=watchlist" className="chip" download>⬇ {t("import.exportWatchlist")}</a>
          </div>
        </div>
        <details className="rounded-xl border border-chili/30 p-3">
          <summary className="cursor-pointer text-sm font-semibold text-red-300">{t("data.delete")}</summary>
          <div className="mt-3"><DeleteAccountForm username={user.username} twoFactor={!!user.totp_enabled_at} /></div>
        </details>
      </section>
      <p className="text-sm text-muted">
        {t("settings.studioNote")} <Link href="/studio" className="text-saffron">{t("settings.studio")}</Link>.
      </p>
    </div>
  );
}
