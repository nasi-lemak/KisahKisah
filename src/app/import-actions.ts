"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { applyImport, resolveBatch, type ImportResult } from "@/lib/importer";

export async function resolveImportStep(id: number): Promise<{ done: number; left: number; error?: string }> {
  const user = await requireUser("/settings/import");
  return resolveBatch(Number(id), user.id);
}

export async function runImport(id: number): Promise<{ result?: ImportResult; error?: string }> {
  const user = await requireUser("/settings/import");
  const result = applyImport(Number(id), user);
  if (!result) return { error: "This import has already been done." };
  revalidatePath(`/settings/import/${id}`);
  return { result };
}
