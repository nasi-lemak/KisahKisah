import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { all, one } from "@/lib/db";
import { GENRES } from "@/lib/catalog";
import { country } from "@/lib/regions";
import { getT } from "@/lib/i18n/server";
import { WelcomeFlow } from "@/components/WelcomeFlow";

export const metadata = { title: "Welcome", robots: { index: false } };

/** First-run setup after sign-up: genres, films you love, people to follow. Can be redone from ?again=1. */
export default async function Welcome({ searchParams }: { searchParams: Promise<{ again?: string }> }) {
  const user = await requireUser("/welcome");
  const { again } = await searchParams;
  const done = one<{ d: string | null; g: string }>("SELECT onboarded_at d, fav_genres g FROM users WHERE id = ?", user.id)!;
  if (done.d && !again) redirect("/");
  const t = await getT();
  // Recognisable starting points: the most-logged titles, with the member's home region first.
  const popular = all<{ id: number; slug: string; title: string; year: number; country: string; genres: string; motif: string; kind: string; poster_path: string | null }>(
    `SELECT f.id, f.slug, f.title, f.year, f.country, f.genres, f.motif, f.kind, f.poster_path FROM films f JOIN film_stats s ON s.film_id = f.id
     ORDER BY (f.country = ?) DESC, s.log_count DESC LIMIT 48`,
    user.home_country,
  );
  const seeds = all<{ film_id: number }>("SELECT film_id FROM taste_seeds WHERE user_id = ?", user.id).map((r) => r.film_id);
  return (
    <WelcomeFlow
      name={user.display_name}
      genres={[...GENRES]}
      initialGenres={done.g.split(",").filter(Boolean)}
      films={popular.map((f) => ({ ...f, flag: country(f.country)?.flag ?? "" }))}
      initialSeeds={seeds}
      title={t("welcome.title", { name: user.display_name })}
    />
  );
}
