/** Next.js calls this for every server error (render, route handler, server action). */
export async function onRequestError(
  err: unknown,
  request: { path: string; method: string },
  context: { routerKind: string; routePath: string; routeType: string },
) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const e = err as Error & { digest?: string };
  // Expected control flow (redirects, notFound) isn't an error.
  if (typeof e?.digest === "string" && /^(NEXT_REDIRECT|NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND)/.test(e.digest)) return;
  const { recordError } = await import("./lib/errorlog");
  recordError({ message: e?.message ?? String(err), stack: e?.stack, route: context.routePath || request.path, kind: context.routeType, method: request.method, digest: e?.digest });
  console.error("[server error]", context.routePath, e?.message);
}
