/** Pure helpers for search-engine data. */

export function absolute(base: string, path: string): string {
  return `${base.replace(/\/$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

/** First sentences up to ~160 characters, cut at a word boundary, for meta descriptions. */
export function snippet(text: string, max = 160): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 30)).replace(/[,;:.\-–—\s]+$/, "")}…`;
}

/** schema.org Movie or TVSeries for a catalogue title. Ratings only when there are some. */
export function titleSchema(f: {
  kind: string; title: string; original_title: string | null; year: number; director: string; genres: string; country: string;
  synopsis: string; poster?: string | null; runtime?: number | null; avg_rating?: number | null; rated?: number; cast_names?: string; url: string;
}) {
  const series = f.kind === "series";
  return {
    "@type": series ? "TVSeries" : "Movie",
    name: f.title,
    ...(f.original_title && f.original_title !== f.title ? { alternateName: f.original_title } : {}),
    url: f.url,
    [series ? "startDate" : "datePublished"]: String(f.year),
    [series ? "creator" : "director"]: f.director.split(/\s*&\s*/).filter(Boolean).map((name) => ({ "@type": "Person", name })),
    genre: f.genres.split(",").filter(Boolean),
    countryOfOrigin: { "@type": "Country", name: f.country },
    description: snippet(f.synopsis, 300),
    ...(f.poster ? { image: f.poster } : {}),
    ...(f.runtime && !series ? { duration: `PT${f.runtime}M` } : {}),
    ...(f.cast_names ? { actor: f.cast_names.split(/,\s*/).filter(Boolean).slice(0, 6).map((name) => ({ "@type": "Person", name })) } : {}),
    ...(f.avg_rating && f.rated ? { aggregateRating: { "@type": "AggregateRating", ratingValue: Math.round(f.avg_rating * 10) / 10, bestRating: 5, worstRating: 0.5, ratingCount: f.rated } } : {}),
  };
}
