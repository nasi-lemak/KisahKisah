import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { currentUser } from "@/lib/auth";
import { countryCounts, feedReviews, filmsByIds, listFilms, popularReviews, recentLists } from "@/lib/queries";
import { forYou } from "@/lib/recommend";
import { COUNTRIES, REGIONS } from "@/lib/regions";
import { CHAINS } from "@/lib/cinema";
import { Poster, KP } from "@/components/ui";
import { ReviewCard } from "@/components/ReviewCard";
import { ListCard } from "@/components/ListCard";
import { CheckinButton } from "@/components/forms";
import { activeEvents, upcomingEvents } from "@/lib/events";
import { audience } from "@/lib/geo";
import { EventCard } from "@/components/EventBanner";

export default async function Home() {
  const t = await getT();
  const user = await currentUser();
  const films = listFilms({ sort: "popular" }, { limit: 40 });
  const sea = listFilms({ region: "sea", sort: "popular" }, { limit: 12 });
  const east = listFilms({ region: "east", sort: "rating" }, { limit: 6 });
  const world = films.filter((f) => COUNTRIES.find((c) => c.code === f.country)?.region !== "sea").slice(0, 6);
  const series = listFilms({ kind: "series", sort: "popular" }, { limit: 6 });
  const fy = user ? forYou(user.id, 6) : [];
  const fyFilms = new Map(filmsByIds(fy.map((x) => x.id)).map((f) => [f.id, f]));
  const picks = fy.filter((x) => fyFilms.has(x.id)).map((x) => ({ f: fyFilms.get(x.id)!, because: x.genre ? t("rec.genre", { genre: x.because }) : t("rec.because", { title: x.because }) }));
  const who = await audience();
  const live = activeEvents(undefined, who);
  const soon = upcomingEvents(undefined, 4 - Math.min(live.length, 4), who);
  const reviews = user ? feedReviews(user.id, 6) : [];
  const popular = popularReviews(6, user?.id ?? 0);
  const lists = recentLists(4);
  const counts = countryCounts();
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-14">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-2xl border border-line bg-gradient-to-br from-[#2a1607] via-surface to-[#062a20] p-8 sm:p-12">
        <div className="pointer-events-none absolute -right-6 -top-6 grid grid-cols-4 gap-2 opacity-25 sm:opacity-40" aria-hidden>
          {films.slice(0, 8).map((f) => (
            <div key={f.id} className="w-20 rotate-6">
              <Poster film={f} size="sm" link={false} />
            </div>
          ))}
        </div>
        <div className="relative max-w-xl">
          {user ? (
            <>
              <p className="text-sm text-muted">{t("home.welcomeBack")}</p>
              <h1 className="font-display text-4xl font-bold sm:text-5xl">{user.display_name} 👋</h1>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <KP n={user.points} className="text-lg" />
                <CheckinButton done={user.last_checkin === today} />
              </div>
              <div className="mt-6 flex flex-wrap gap-2">
                <Link href="/films" className="btn btn-primary">{t("home.logFilm")}</Link>
                <Link href={`/u/${user.username}`} className="btn btn-ghost">{t("home.myProfile")}</Link>
                <Link href="/kedai" className="btn btn-ghost">{t("home.spendKp")}</Link>
              </div>
            </>
          ) : (
            <>
              <h1 className="font-display text-4xl font-bold leading-tight sm:text-6xl">
                {t("home.heroBefore")} <span className="text-saffron">kisah</span>{t("home.heroAfter")}
              </h1>
              <p className="mt-4 text-lg text-muted">
                {t("home.heroBody")}
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                <Link href="/register" className="btn btn-primary">{t("home.joinFree", { kp: 100 })}</Link>
                <Link href="/films" className="btn btn-ghost">{t("home.browse")}</Link>
              </div>
              <p className="mt-3 text-xs text-muted">{t("home.demo", { user: "aisyah", password: "kisah123" })}</p>
            </>
          )}
        </div>
      </section>

      {/* Events */}
      <section>
        <div className="section-title flex items-baseline justify-between">
          <span>{t("home.events")}</span>
          <Link href="/events" className="normal-case tracking-normal hover:text-text">{t("home.calendar")}</Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {live.slice(0, 4).map((e) => (
            <EventCard key={e.id} e={e} note={`Live · ${e.daysLeft}d left`} />
          ))}
          {soon.map((e) => (
            <EventCard key={e.id} e={e} note={`In ${e.daysUntil} days`} />
          ))}
        </div>
      </section>

      {/* Around the world */}
      <section>
        <h2 className="section-title">{t("home.around")}</h2>
        <div className="flex flex-wrap gap-2">
          {COUNTRIES.filter((c) => counts[c.code]).map((c) => (
            <Link key={c.code} href={`/films?country=${c.code}`} className={`chip hover:border-saffron ${c.region === "sea" ? "" : "border-dashed"}`}>
              <span className="text-lg">{c.flag}</span> {c.name}
              <span className="text-muted">{counts[c.code]}</span>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <div className="section-title flex items-baseline justify-between">
          <span>Popular in {REGIONS.sea.name}</span>
          <Link href="/films?region=sea" className="normal-case tracking-normal hover:text-text">{t("home.more")}</Link>
        </div>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
          {sea.map((f) => (
            <Poster key={f.id} film={f} />
          ))}
        </div>
      </section>

      {user && (
        <section>
          <div className="section-title">{t("rec.forYou")}</div>
          {picks.length ? (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              {picks.map(({ f, because }) => (
                <div key={f.id}>
                  <Poster film={f} />
                  <div className="mt-1 line-clamp-1 text-[0.7rem] text-muted" title={because}>{because}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">{t("rec.empty")} <Link href="/films" className="text-saffron">{t("home.browse")} →</Link></p>
          )}
        </section>
      )}

      <section>
        <div className="section-title flex items-baseline justify-between">
          <span>{t("home.trending")}</span>
          <Link href="/films?sort=popular" className="normal-case tracking-normal hover:text-text">{t("home.more")}</Link>
        </div>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {world.map((f) => (
            <Poster key={f.id} film={f} />
          ))}
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div>
          <div className="section-title flex items-baseline justify-between">
            <span>{t("home.series")}</span>
            <Link href="/films?kind=series" className="normal-case tracking-normal hover:text-text">{t("home.allSeries")}</Link>
          </div>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
            {series.map((f) => (
              <Poster key={f.id} film={f} size="sm" />
            ))}
          </div>
        </div>
        <Link href={user ? "/rewind" : "/register"} className="card flex flex-col justify-between overflow-hidden p-5 story-bg-1 transition hover:brightness-110">
          <div>
            <div className="text-3xl">⏪</div>
            <h3 className="mt-1 font-display text-xl font-bold text-white">Kisah Rewind {new Date().getFullYear()}</h3>
            <p className="mt-1 text-sm text-white/85">Your year in films & series, story-style: top genres, countries, your film personality, and a card to share.</p>
          </div>
          <span className="mt-4 font-semibold text-white">{user ? "Play my Rewind →" : "Join to get yours →"}</span>
        </Link>
      </section>

      {reviews.length > 0 && (
        <section>
          <h2 className="section-title">{t("home.following")}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {reviews.map((r) => (
              <ReviewCard key={r.id} r={r} viewerId={user?.id} />
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="section-title">{t("home.popularReviews")}</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {popular.map((r) => (
            <ReviewCard key={r.id} r={r} viewerId={user?.id} />
          ))}
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div>
          <div className="section-title flex items-baseline justify-between">
            <span>Highest rated from {REGIONS.east.name}</span>
            <Link href="/films?region=east&sort=rating" className="normal-case tracking-normal hover:text-text">{t("home.more")}</Link>
          </div>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6 lg:grid-cols-6">
            {east.map((f) => (
              <Poster key={f.id} film={f} size="sm" />
            ))}
          </div>
        </div>
        <div className="card flex flex-col justify-between p-5">
          <div>
            <div className="text-2xl">🎟️</div>
            <h3 className="mt-1 font-display text-xl font-bold">Points at the cinema</h3>
            <p className="mt-1 text-sm text-muted">
              Link your cinema membership or enter your e-ticket code to earn KP. Watch a local film in its home country for <b className="text-saffron">double points</b>.
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {CHAINS.slice(0, 5).map((c) => (
              <span key={c.id} className="chip" style={{ borderColor: c.color }}>{c.name}</span>
            ))}
          </div>
          <Link href="/cinemas" className="btn btn-ghost mt-4 self-start">Link a cinema →</Link>
        </div>
      </section>

      <section>
        <div className="section-title flex items-baseline justify-between">
          <span>{t("home.lists")}</span>
          <Link href="/lists" className="normal-case tracking-normal hover:text-text">{t("home.all")}</Link>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {lists.map((l) => (
            <ListCard key={l.id} l={l} />
          ))}
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {[
          ["🧩", "Mini games on reviews", "Reviewers hide quizzes, emoji riddles and arcade games on their pages. Win KP by playing.", "/community"],
          ["🎭", "Avatars, frames & banners", "Spend KP in the Kedai on Wayang Kulit avatars, Songket frames and more. Some can only be earned.", "/kedai"],
          ["🥚", "Secrets everywhere", "Some achievements are hidden. Some are very hidden. Have you tried clicking things?", "/achievements"],
        ].map(([icon, title, body, href]) => (
          <Link key={title} href={href} className="card p-5 transition hover:border-saffron/60">
            <div className="text-3xl">{icon}</div>
            <div className="mt-2 font-bold">{title}</div>
            <p className="mt-1 text-sm text-muted">{body}</p>
          </Link>
        ))}
      </section>
    </div>
  );
}
