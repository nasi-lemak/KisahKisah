/** A small single-series daily bar chart: one saffron series (no legend; the title names it), hover via native tooltip, table view for screen readers. */
export function DailyBars({ title, data, total }: { title: string; data: { day: string; n: number }[]; total?: string }) {
  const max = Math.max(1, ...data.map((d) => d.n));
  const sum = data.reduce((a, d) => a + d.n, 0);
  const label = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <figure className="glass space-y-2 p-4">
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold">{title}</span>
        <span className="font-display text-xl font-bold">{total ?? sum.toLocaleString()}</span>
      </figcaption>
      <div className="flex h-24 items-end gap-[2px]" role="img" aria-label={`${title}: ${sum} over ${data.length} days, peak ${max}`}>
        {data.map((d) => (
          <div key={d.day} className="group relative flex h-full flex-1 items-end" title={`${label(d.day)}: ${d.n.toLocaleString()}`}>
            <div className="w-full rounded-t bg-saffron/85 group-hover:bg-saffron" style={{ height: `${(d.n / max) * 100}%`, minHeight: d.n ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[0.65rem] text-muted"><span>{data[0] && label(data[0].day)}</span><span>{data.at(-1) && label(data.at(-1)!.day)}</span></div>
      <details className="text-xs text-muted">
        <summary className="cursor-pointer">Table</summary>
        <table className="mt-1 w-full"><tbody>{[...data].reverse().map((d) => <tr key={d.day}><td>{d.day}</td><td className="text-right">{d.n}</td></tr>)}</tbody></table>
      </details>
    </figure>
  );
}
