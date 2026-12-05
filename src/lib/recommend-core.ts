/** Pure recommendation scoring, unit-tested. */

export type Meta = { id: number; director: string; genres: string; country: string; year: number; kind: string };
export type Reason = { kind: "fans" | "director" | "genre"; detail?: string };
export type Scored = { id: number; score: number; reason: Reason };

/** Co-occurrence normalised by both titles' popularity (cosine on binary "liked" vectors), so blockbusters don't win everything. */
export function cooccurrence(co: number, nA: number, nB: number): number {
  return nA > 0 && nB > 0 ? co / Math.sqrt(nA * nB) : 0;
}

const people = (s: string) => s.split(/\s*&\s*/).map((x) => x.trim().toLowerCase()).filter(Boolean);
const genreSet = (s: string) => new Set(s.split(",").map((g) => g.trim()).filter(Boolean));

/** 0..1 content similarity: shared director dominates, then genres, country, era and format. */
export function contentSimilarity(a: Meta, b: Meta): { score: number; reason: Reason | null } {
  const sameDirector = people(a.director).some((d) => d !== "unknown" && people(b.director).includes(d));
  const ga = genreSet(a.genres), gb = genreSet(b.genres);
  const shared = [...ga].filter((g) => gb.has(g));
  const jaccard = shared.length / Math.max(1, new Set([...ga, ...gb]).size);
  const score = Math.min(1,
    (sameDirector ? 0.55 : 0) + 0.3 * jaccard + (a.country === b.country ? 0.1 : 0) + (Math.abs(a.year - b.year) <= 6 ? 0.03 : 0) + (a.kind === b.kind ? 0.02 : 0),
  );
  const reason: Reason | null = sameDirector ? { kind: "director", detail: b.director } : shared.length ? { kind: "genre", detail: shared[0] } : null;
  return { score, reason };
}

/**
 * Blend "fans also loved" with content similarity. With few ratings the content signal leads;
 * with plenty the fans signal does. Returns the best `limit`, never the seed itself.
 */
export function blend(seed: Meta, fans: Map<number, number>, candidates: Meta[], support: number, limit = 8): Scored[] {
  const w = Math.min(0.8, support / (support + 15)); // 0 ratings → content only; ~60 → 0.8 fans
  const out: Scored[] = [];
  for (const c of candidates) {
    if (c.id === seed.id) continue;
    const f = fans.get(c.id) ?? 0;
    const cs = contentSimilarity(seed, c);
    const score = w * f + (1 - w) * cs.score;
    if (score <= 0.02) continue;
    const reason: Reason = f > 0 && w * f >= (1 - w) * cs.score ? { kind: "fans" } : cs.reason ?? { kind: "fans" };
    out.push({ id: c.id, score, reason });
  }
  return out.sort((a, b) => b.score - a.score || a.id - b.id).slice(0, limit);
}

/**
 * "For you": add up each loved title's neighbours (weighted by how much it was loved),
 * drop anything already seen, and remember the strongest contributing title as the reason.
 */
export function aggregate(seeds: { id: number; weight: number; title: string }[], neighbours: Map<number, Scored[]>, exclude: Set<number>, limit = 12): { id: number; score: number; because: string }[] {
  const acc = new Map<number, { score: number; best: number; because: string }>();
  for (const s of seeds) {
    for (const n of neighbours.get(s.id) ?? []) {
      if (exclude.has(n.id)) continue;
      const add = n.score * s.weight;
      const cur = acc.get(n.id) ?? { score: 0, best: 0, because: s.title };
      cur.score += add;
      if (add > cur.best) { cur.best = add; cur.because = s.title; }
      acc.set(n.id, cur);
    }
  }
  return [...acc.entries()].map(([id, v]) => ({ id, score: v.score, because: v.because })).sort((a, b) => b.score - a.score || a.id - b.id).slice(0, limit);
}
