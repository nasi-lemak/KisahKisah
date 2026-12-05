import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { filmBySlug, listsContainingFilm, ratingHistogram, reviewsForFilm, viewerFilmState } from "@/lib/queries";
import { country, justWatchLink, platformLinksFor } from "@/lib/regions";
import { Poster, Stars, Flag, Empty } from "@/components/ui";
import { ReviewCard } from "@/components/ReviewCard";
import { ListCard } from "@/components/ListCard";
import { LogForm } from "@/components/LogForm";
import { FavoriteButton, SignInPrompt } from "@/components/forms";
import { addToListForm, toggleWatchlist } from "@/app/actions";
import { ScoresPanel } from "@/components/ScoresPanel";
import { FranchisePanel } from "@/components/FranchisePanel";
import { franchisesFor, positionIn } from "@/lib/franchises";
import { bonusesFor } from "@/lib/events";
import { audience } from "@/lib/geo";
import { formatRuntime, posterUrl } from "@/lib/tmdb-core";
import { JsonLd } from "@/components/JsonLd";
import { absolute, snippet, titleSchema } from "@/lib/seo-core";
import { siteUrl } from "@/lib/site";
import { getI18n } from "@/lib/i18n/server";
import { moreLikeThis, reasonLabel } from "@/lib/recommend";
import { filmsByIds } from "@/lib/queries";
import { NotifyButton } from "@/components/NotifyButton";
import { reminderState } from "@/lib/reminders";
import { canSignUp } from "@/lib/reminders-core";
import { one } from "@/lib/db";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const f = filmBySlug((await params).slug);
  if (!f) return { title: "Film not found" };
  const poster = posterUrl(f.poster_path, "w780");
  return {
    title: `${f.title} (${f.year})`,
    description: snippet(`${f.kind === "series" ? "Series" : "Film"} by ${f.director}. ${f.synopsis}`),
    alternates: { canonical: `/film/${f.slug}` },
    openGraph: { title: `${f.title} (${f.year})`, description: snippet(f.synopsis), type: f.kind === "series" ? "video.tv_show" : "video.movie", ...(poster ? { images: [poster] } : {}) },
  };
}

export default async function FilmPage({ params, searchParams }: { params: Params; searchParams: Promise<{ logged?: string }> }) {
  const { slug } = await params;
  const film = filmBySlug(slug);
  if (!film) notFound();
  const { logged } = await searchParams;
  const user = await currentUser();
  const c = country(film.country);
  const links = platformLinksFor({ title: film.title, originalTitle: film.original_title, year: film.year, country: film.country });
  const local = links.filter((l) => l.local);
  const global = links.filter((l) => !l.local);
  const jw = justWatchLink(film.title, user?.home_country);
  const reviews = reviewsForFilm(film.id, user?.id ?? 0);
  const hist = ratingHistogram(film.id);
  const maxBucket = Math.max(1, ...hist);
  const state = user ? viewerFilmState(user.id, film.id) : null;
  const myLists = user ? all<{ id: number; title: string }>("SELECT id, title FROM lists WHERE user_id = ? ORDER BY created_at DESC", user.id) : [];
  const inLists = listsContainingFilm(film.id);
  const today = new Date().toISOString().slice(0, 10);
  const bonuses = bonusesFor(film, undefined, await audience());
  const upcoming = canSignUp(film.release_date, today) ? `film:${film.id}` : null;
  const { t, date } = await getI18n();
  const recs = moreLikeThis(film.id, 12);
  const recFilms = new Map(filmsByIds(recs.map((r) => r.id)).map((f) => [f.id, f]));
  const similar = recs.filter((r) => recFilms.has(r.id)).map((r) => ({ f: recFilms.get(r.id)!, why: reasonLabel(r.reason, t) }));
  const ticketCampaign = one<{ id: number; title: string; ticket_bonus_pct: number; markets: string }>(
    `SELECT id, title, ticket_bonus_pct, markets FROM campaigns WHERE film_slug = ? AND status = 'scheduled' AND starts_on <= ? AND ends_on >= ?
       AND (ticket_bonus_pct > 0 OR ticket_item IS NOT NULL) LIMIT 1`, film.slug, today, today,
  );

  return (
    <div className="space-y-10">
      <JsonLd data={titleSchema({ ...film, url: absolute(await siteUrl(), `/film/${film.slug}`), poster: posterUrl(film.poster_path, "w780"), rated: hist.reduce((a, n) => a + n, 0) })} />
      <div className="grid gap-8 md:grid-cols-[240px_1fr_260px]">
        <div className="mx-auto w-48 md:w-full">
          <Poster film={film} size="lg" link={false} />
        </div>

        <div>
          <h1 className="font-display text-4xl font-bold leading-tight">
            {film.title} <span className="font-sans text-2xl font-normal text-muted">{film.year}</span>
          </h1>
          {film.original_title && film.original_title !== film.title && <div className="mt-1 text-lg text-muted">{film.original_title}</div>}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            {film.kind === "series" && <span className="rounded bg-lotus/20 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wider text-lotus">{t("film.tvSeries")}</span>}
            {film.kind === "series" && (film.seasons || film.status) && (
              <span className="text-text">
                {film.seasons ? (film.seasons > 1 ? t("film.seasonsMany", { n: film.seasons }) : t("film.seasonsOne")) : ""}
                {film.seasons && film.status ? " · " : ""}
                {film.status === "ongoing" ? t("film.stillRunning") : film.status === "limited" ? t("film.limited") : film.status === "ended" ? t("film.ended") : ""}
              </span>
            )}
            {franchisesFor(film.slug).map((f) => {
              const pos = positionIn(f, film.slug)!;
              return (
                <a key={f.id} href="#collection" className="rounded bg-saffron/15 px-1.5 py-0.5 text-xs font-bold text-saffron hover:bg-saffron/25">
                  {f.kind === "Trilogy" || f.kind === "Loose trilogy" ? "🎞️ " : "📚 "}
                  {f.name} · {pos.index} of {pos.total}
                </a>
              );
            })}
            {(film.runtime || film.episodes) && (
              <span className="text-text">
                {film.kind === "series" && film.episodes ? `${t("film.episodes", { n: film.episodes })}${film.runtime ? " · " : ""}` : ""}
                {film.runtime ? (film.kind === "series" ? t("film.each", { runtime: formatRuntime(film.runtime)! }) : formatRuntime(film.runtime)) : ""}
              </span>
            )}
            <span>{film.kind === "series" ? t("film.createdBy") : t("film.directedBy")} <span className="text-text">{film.director}</span></span>
            <span>·</span>
            <Flag code={film.country} withName />
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {film.genres.split(",").map((g) => (
              <Link key={g} href={`/films?genre=${encodeURIComponent(g)}`} className="chip hover:border-saffron">{g}</Link>
            ))}
          </div>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed">{film.synopsis}</p>
          {film.cast_names && <p className="mt-2 text-sm text-muted">{t("film.starring")} <span className="text-text">{film.cast_names}</span></p>}
          {upcoming && (
            <div className="mt-4 rounded-xl border border-saffron/40 bg-saffron/10 p-4">
              <div className="mb-2 text-sm"><b>{t("film.coming", { date: date(film.release_date!) })}</b>{film.kind === "series" ? ` · ${t("film.newEpisodes")}` : ""}</div>
              <NotifyButton target={upcoming} date={film.release_date!} initial={reminderState(user?.id ?? null, upcoming)} signedIn={!!user} verified={!!user?.email_verified_at} />
            </div>
          )}
          {ticketCampaign && (
            <Link href={`/events/cmp-${ticketCampaign.id}`} className="mt-3 flex w-fit items-center gap-2 rounded-lg border border-saffron/40 bg-saffron/10 px-3 py-1.5 text-sm">
              <span>🎟️</span>
              <span><b>{ticketCampaign.title}</b> {ticketCampaign.ticket_bonus_pct > 0 ? t("film.launchKp", { pct: ticketCampaign.ticket_bonus_pct }) : t("film.launchItem")}</span>
            </Link>
          )}
          {bonuses.map((e) => (
            <Link key={e.id} href={`/events/${e.id}`} className="mt-3 flex w-fit items-center gap-2 rounded-lg border border-saffron/40 bg-saffron/10 px-3 py-1.5 text-sm">
              <span>{e.icon}</span>
              <span><b>{e.name}</b>: {t("film.logForBonus", { kp: e.bonus!.points })}</span>
            </Link>
          ))}

          {/* Review elsewhere */}
          <div className="mt-8 space-y-4">
            {local.length > 0 && (
              <div>
                <div className="label">{t("film.rateWhere", { country: c?.name ?? t("film.locals") })} {c?.flag}</div>
                <div className="flex flex-wrap gap-2">
                  {local.map((l) => (
                    <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" className="chip py-1.5 hover:border-saffron" style={{ borderColor: `${l.color}aa` }}>
                      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: l.color }} />
                      <b>{l.badge}</b> <span className="text-muted">{l.name}</span> ↗
                    </a>
                  ))}
                </div>
              </div>
            )}
            <div>
              <div className="label">{t("film.elsewhere")}</div>
              <div className="flex flex-wrap gap-2">
                {global.map((l) => (
                  <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" className="chip py-1.5 hover:border-saffron">
                    <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: l.color }} />
                    {l.name} ↗
                  </a>
                ))}
                {jw && (
                  <a href={jw} target="_blank" rel="noopener noreferrer" className="chip py-1.5 hover:border-saffron">
                    {user ? t("film.whereToWatchIn", { flag: country(user.home_country)?.flag ?? "" }) : t("film.whereToWatch")} ↗
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Sidebar: stats + actions */}
        <aside className="space-y-4">
          <div className="card p-4">
            <div className="flex items-baseline justify-between">
              <span className="label mb-0">{t("film.rating")}</span>
              <span className="font-display text-3xl font-bold">{film.avg_rating ? film.avg_rating.toFixed(1) : "–"}</span>
            </div>
            <div className="mt-3 flex h-14 items-end gap-0.5" aria-label={t("film.histogram")}>
              {hist.map((n, i) => (
                <div key={i} className="flex-1 rounded-t bg-saffron/70" style={{ height: `${Math.max(4, (n / maxBucket) * 100)}%`, opacity: n ? 1 : 0.2 }} title={`${(i + 1) / 2}★: ${n}`} />
              ))}
            </div>
            <div className="mt-1 flex justify-between text-xs text-muted">
              <span>½</span>
              <span>{t("film.logsReviews", { logs: film.log_count, reviews: film.review_count })}</span>
              <span>★★★★★</span>
            </div>
          </div>

          {user && state ? (
            <div className="card space-y-2 p-4">
              {state.logged && (
                <div className="text-sm text-muted">
                  {state.timesLogged > 1 ? t("film.watchedTimes", { n: state.timesLogged }) : t("film.watched")}, {t("film.lastOn", { date: date(state.lastWatched!, "medium") })} {state.lastRating ? <Stars rating={state.lastRating} /> : null}
                </div>
              )}
              <a href="#log" className="btn btn-primary w-full justify-center">{state.logged ? t("film.logAgain") : t("film.logOrReview")}</a>
              <form action={toggleWatchlist.bind(null, film.id)}>
                <button className="btn btn-ghost w-full justify-center">{state.inWatchlist ? t("film.onWatchlist") : t("film.addWatchlist")}</button>
              </form>
              <FavoriteButton filmId={film.id} isFavorite={state.isFavorite} />
              {myLists.length > 0 ? (
                <form action={addToListForm} className="flex gap-2">
                  <input type="hidden" name="film_id" value={film.id} />
                  <select name="list_id" className="input py-1.5 text-sm" aria-label={t("film.addToCatalogue")}>
                    {myLists.map((l) => (
                      <option key={l.id} value={l.id}>{l.title}</option>
                    ))}
                  </select>
                  <button className="btn btn-ghost py-1.5">{t("film.add")}</button>
                </form>
              ) : null}
              <Link href={`/lists/new?film=${film.id}`} className="block text-center text-xs text-muted hover:text-text">
                {t("film.newCatalogue")}
              </Link>
            </div>
          ) : (
            <SignInPrompt what={t("film.signInWhat")} next={`/film/${film.slug}`} />
          )}
        </aside>
      </div>

      <div id="collection" className="scroll-mt-24">
        <FranchisePanel slug={film.slug} viewerId={user?.id} />
      </div>

      <ScoresPanel film={film} signedIn={!!user} />

      {similar.length > 0 && (
        <section>
          <h2 className="section-title">{t("rec.moreLikeThis")}</h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
            {similar.map(({ f, why }) => (
              <div key={f.id}>
                <Poster film={f} />
                <div className="mt-1 line-clamp-1 text-[0.7rem] text-muted" title={why}>{why}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {user && (
        <section id="log" className="card scroll-mt-24 p-6">
          {logged && <p className="mb-4 rounded-md border border-jade/40 bg-jade/10 px-3 py-2 text-sm text-emerald-300">{t("film.logged")}</p>}
          <h2 className="mb-4 font-display text-2xl font-bold">{t("film.yourKisah", { title: film.title })}</h2>
          <LogForm film={{ id: film.id, slug: film.slug, title: film.title, year: film.year }} today={today} />
        </section>
      )}

      <section>
        <h2 className="section-title">{t("film.reviews", { n: reviews.length })}</h2>
        {reviews.length === 0 ? (
          <Empty>{t("film.noReviews")}</Empty>
        ) : (
          <div className="space-y-3">
            {reviews.map((r) => (
              <ReviewCard key={r.id} r={r} viewerId={user?.id} showFilm={false} />
            ))}
          </div>
        )}
      </section>

      {inLists.length > 0 && (
        <section>
          <h2 className="section-title">{t("film.inCatalogues")}</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {inLists.map((l) => (
              <ListCard key={l.id} l={l} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
