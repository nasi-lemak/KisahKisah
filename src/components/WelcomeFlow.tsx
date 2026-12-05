"use client";

import { useState, useTransition } from "react";
import { finishOnboarding, saveGenres, suggestPeople, toggleSeed, type PersonSuggestion } from "@/app/onboarding-actions";
import { toggleFollow } from "@/app/actions";
import { Avatar, Poster } from "./ui";
import { useT } from "./I18n";
import { useFilmSearch } from "./FilmSearch";

type F = { id: number; slug: string; title: string; year: number; country: string; genres: string; motif: string; kind: string; poster_path: string | null; flag: string };

export function WelcomeFlow({ name, genres, initialGenres, films, initialSeeds, title }: { name: string; genres: string[]; initialGenres: string[]; films: F[]; initialSeeds: number[]; title: string }) {
  const t = useT();
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<string[]>(initialGenres);
  const [seeds, setSeeds] = useState<Set<number>>(new Set(initialSeeds));
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<PersonSuggestion[]>([]);
  const [followed, setFollowed] = useState<Set<number>>(new Set());
  const [pending, start] = useTransition();
  const found = useFilmSearch(q, { limit: 12, enabled: q.trim().length >= 2 });
  const shown: F[] = q.trim().length >= 2
    ? found.map((f) => ({ ...f, genres: "", motif: "🎬", poster_path: null }))
    : picked.length ? [...films].sort((a, b) => Number(picked.some((g) => b.genres.includes(g))) - Number(picked.some((g) => a.genres.includes(g)))) : films;

  const toggle = (id: number) => start(async () => {
    const r = await toggleSeed(id);
    setSeeds((s) => { const n = new Set(s); if (r.on) n.add(id); else n.delete(id); return n; });
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <div className="text-xs font-bold uppercase tracking-widest text-saffron">{t("welcome.step", { n: step + 1, total: 3 })}</div>
        <h1 className="font-display text-3xl font-extrabold sm:text-4xl">{title}</h1>
      </div>

      {step === 0 && (
        <section className="glass space-y-4 p-6">
          <h2 className="font-display text-xl font-bold">{t("welcome.genres")}</h2>
          <div className="flex flex-wrap gap-2">
            {genres.map((g) => (
              <button key={g} type="button" aria-pressed={picked.includes(g)} onClick={() => setPicked((p) => (p.includes(g) ? p.filter((x) => x !== g) : [...p, g]))}
                className={`chip px-3 py-1.5 text-sm ${picked.includes(g) ? "border-saffron bg-saffron/15 text-saffron" : ""}`}>{g}</button>
            ))}
          </div>
          <div className="flex justify-between">
            <button type="button" className="text-sm text-muted" onClick={() => start(() => finishOnboarding())}>{t("welcome.skipAll")}</button>
            <button type="button" className="btn btn-primary" disabled={pending} onClick={() => start(async () => { await saveGenres(picked); setStep(1); })}>{t("welcome.next")}</button>
          </div>
        </section>
      )}

      {step === 1 && (
        <section className="glass space-y-4 p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-xl font-bold">{t("welcome.films")}</h2>
            <span className="text-sm text-muted">{t("welcome.picked", { n: seeds.size })}</span>
          </div>
          <input className="input" placeholder={t("welcome.search")} aria-label={t("welcome.search")} value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
            {shown.map((f) => (
              <button key={f.id} type="button" aria-pressed={seeds.has(f.id)} onClick={() => toggle(f.id)} className={`relative rounded-lg text-left transition ${seeds.has(f.id) ? "ring-2 ring-saffron" : "opacity-90 hover:opacity-100"}`}>
                <Poster film={f} link={false} />
                {seeds.has(f.id) && <span className="absolute right-1 top-1 rounded-full bg-saffron px-1.5 text-xs font-bold text-ink">♥</span>}
              </button>
            ))}
          </div>
          <div className="flex justify-between">
            <button type="button" className="text-sm text-muted" onClick={() => setStep(0)}>← {t("welcome.back")}</button>
            <button type="button" className="btn btn-primary" disabled={pending} onClick={() => start(async () => { setPeople(await suggestPeople()); setStep(2); })}>
              {seeds.size ? t("welcome.next") : t("welcome.skip")}
            </button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="glass space-y-4 p-6">
          <h2 className="font-display text-xl font-bold">{t("welcome.people")}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {people.map((p) => (
              <div key={p.id} className="card flex items-center gap-3 p-3">
                <Avatar item={p.avatar_item} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{p.display_name}</div>
                  <div className="text-xs text-muted">{p.overlap > 0 ? t("welcome.overlap", { n: p.overlap }) : t("welcome.reviews", { n: p.reviews })}</div>
                </div>
                <button type="button" className={`btn py-1 text-sm ${followed.has(p.id) ? "btn-ghost" : "btn-primary"}`} aria-pressed={followed.has(p.id)}
                  onClick={() => start(async () => { await toggleFollow(p.id); setFollowed((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; }); })}>
                  {followed.has(p.id) ? t("welcome.following") : t("welcome.follow")}
                </button>
              </div>
            ))}
          </div>
          <div className="flex justify-between">
            <button type="button" className="text-sm text-muted" onClick={() => setStep(1)}>← {t("welcome.back")}</button>
            <button type="button" className="btn btn-primary" disabled={pending} onClick={() => start(() => finishOnboarding())}>{t("welcome.finish", { name })}</button>
          </div>
        </section>
      )}
    </div>
  );
}
