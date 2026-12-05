import { requireUser } from "@/lib/auth";
import { filmById } from "@/lib/queries";
import { country } from "@/lib/regions";
import { ListBuilder } from "@/components/forms";
import { getT } from "@/lib/i18n/server";

export const metadata = { title: "New catalogue" };

export default async function NewListPage({ searchParams }: { searchParams: Promise<{ film?: string }> }) {
  await requireUser("/lists/new");
  const { film } = await searchParams;
  const t = await getT();
  const pre = film ? filmById(Number(film)) : undefined;
  const preselect = pre ? { id: pre.id, title: pre.title, year: pre.year, country: pre.country, flag: country(pre.country)?.flag ?? "" } : undefined;
  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl font-bold">{t("lists.newTitle")}</h1>
      <ListBuilder preselect={preselect} />
    </div>
  );
}
