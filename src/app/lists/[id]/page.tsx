import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth";
import { listAccess, listById } from "@/lib/queries";
import { ListView } from "@/components/ListView";
import { ReportButton } from "@/components/ReportButton";
import { all, one } from "@/lib/db";
import { JsonLd } from "@/components/JsonLd";
import { absolute } from "@/lib/seo-core";
import { siteUrl } from "@/lib/site";
import { getT } from "@/lib/i18n/server";

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const l = listById(Number((await params).id));
  if (!l || l.visibility !== "public") return { title: "Catalogue" };
  return {
    title: l.title,
    description: l.description || `A catalogue of ${l.item_count} titles by ${l.display_name}`,
    alternates: { canonical: `/lists/${l.id}` },
    openGraph: { images: [`/l/${l.share_token}/opengraph-image`] },
  };
}

export default async function ListPage({ params }: { params: Params }) {
  const id = Number((await params).id);
  const list = Number.isInteger(id) ? listById(id) : undefined;
  if (!list) notFound();
  const user = await currentUser();
  const t = await getT();
  // Unlisted catalogues only open through their share link; private ones only for owner + collaborators.
  if (!listAccess(list, user?.id, false).view) notFound();
  const hidden = one<{ h: string | null }>("SELECT hidden_at h FROM lists WHERE id = ?", list.id)?.h;
  const staff = user?.role === "staff" || user?.role === "admin";
  const base = await siteUrl();
  const items = all<{ slug: string; title: string }>("SELECT f.slug, f.title FROM list_items i JOIN films f ON f.id = i.film_id WHERE i.list_id = ? ORDER BY i.position", list.id);
  if (hidden && user?.id !== list.user_id && !staff) notFound();
  return (
    <>
      {list.visibility === "public" && !hidden && (
        <JsonLd data={{
          "@type": "ItemList",
          name: list.title,
          ...(list.description ? { description: list.description } : {}),
          url: absolute(base, `/lists/${list.id}`),
          author: { "@type": "Person", name: list.display_name },
          itemListOrder: list.ranked ? "https://schema.org/ItemListOrderAscending" : "https://schema.org/ItemListUnordered",
          numberOfItems: items.length,
          itemListElement: items.map((f, i) => ({ "@type": "ListItem", position: i + 1, url: absolute(base, `/film/${f.slug}`), name: f.title })),
        }} />
      )}
      {hidden && <p className="mb-4 rounded-xl border border-chili/40 bg-chili/10 p-3 text-sm">{t("lists.hidden")}</p>}
      <ListView list={list} viewer={user} viaToken={false} />
      {user?.id !== list.user_id && <div className="mt-6 text-right"><ReportButton type="list" id={list.id} signedIn={!!user} label={t("lists.report")} /></div>}
    </>
  );
}
