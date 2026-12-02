"use client";
import * as React from "react";

export type Series = { key: string; label: string; color: string; values: number[] };

/**
 * Dependency-free SVG area chart (keeps the bundle small): soft gradient fills, turquoise lines,
 * keyboard/hover tooltip. Renders only the real series it is given.
 */
export function AreaChart({ days, series, height = 240, emptyText }: { days: string[]; series: Series[]; height?: number; emptyText: string }) {
  const [hover, setHover] = React.useState<number | null>(null);
  const [hidden, setHidden] = React.useState<Set<string>>(new Set());
  const ref = React.useRef<HTMLDivElement>(null);
  const [w, setW] = React.useState(720);
  React.useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const visible = series.filter((s) => !hidden.has(s.key));
  const max = Math.max(1, ...visible.flatMap((s) => s.values));
  const total = series.reduce((a, s) => a + s.values.reduce((x, y) => x + y, 0), 0);
  const pad = { l: 36, r: 12, t: 12, b: 26 };
  const iw = w - pad.l - pad.r, ih = height - pad.t - pad.b;
  const x = (i: number) => pad.l + (days.length <= 1 ? iw / 2 : (i / (days.length - 1)) * iw);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const ticks = [0, 0.5, 1].map((f) => Math.round(max * f));
  const labelEvery = Math.ceil(days.length / Math.max(2, Math.floor(iw / 70)));
  const fmt = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("tr-TR", { day: "2-digit", month: "short" });

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        {series.map((s) => {
          const off = hidden.has(s.key);
          return (
            <button key={s.key} type="button" aria-pressed={!off} onClick={() => setHidden((h) => { const n = new Set(h); if (n.has(s.key)) n.delete(s.key); else n.add(s.key); return n; })}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-opacity duration-150 ${off ? "opacity-45" : ""} border-border hover:bg-muted`}>
              <span className="size-2 rounded-full" style={{ background: s.color }} aria-hidden />{s.label}
              <span className="tabular text-muted-foreground">{s.values.reduce((a, b) => a + b, 0).toLocaleString()}</span>
            </button>
          );
        })}
      </div>
      <div ref={ref} className="relative w-full" style={{ height }}>
        {total === 0 ? (
          <div className="grid h-full place-items-center rounded-[12px] border border-dashed border-border text-sm text-muted-foreground">{emptyText}</div>
        ) : (
          <svg width={w} height={height} role="img" aria-label="Kampanya performans grafiği" className="overflow-visible"
            onMouseLeave={() => setHover(null)}
            onMouseMove={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const rel = (e.clientX - r.left - pad.l) / iw; setHover(Math.min(days.length - 1, Math.max(0, Math.round(rel * (days.length - 1))))); }}>
            <defs>{series.map((s) => (
              <linearGradient key={s.key} id={`g-${s.key}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={s.color} stopOpacity={0.28} /><stop offset="100%" stopColor={s.color} stopOpacity={0} /></linearGradient>))}</defs>
            {ticks.map((t) => <g key={t}><line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeDasharray="3 4" /><text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="10" fill="var(--muted-foreground)">{t}</text></g>)}
            {days.map((d, i) => i % labelEvery === 0 && <text key={d} x={x(i)} y={height - 6} textAnchor="middle" fontSize="10" fill="var(--muted-foreground)">{fmt(d)}</text>)}
            {visible.map((s) => {
              const pts = s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
              return <g key={s.key}>
                <polygon points={`${x(0)},${y(0)} ${pts} ${x(s.values.length - 1)},${y(0)}`} fill={`url(#g-${s.key})`} />
                <polyline points={pts} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              </g>;
            })}
            {hover != null && <g><line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--muted-foreground)" strokeOpacity={0.4} />
              {visible.map((s) => <circle key={s.key} cx={x(hover)} cy={y(s.values[hover])} r={3.5} fill="var(--card)" stroke={s.color} strokeWidth={2} />)}</g>}
          </svg>
        )}
        {hover != null && total > 0 && (
          <div className="pointer-events-none absolute top-1 z-10 min-w-36 rounded-[10px] border border-border bg-popover px-3 py-2 text-xs shadow-pop"
            style={{ left: Math.min(Math.max(0, x(hover) - 70), w - 150) }}>
            <div className="mb-1 font-semibold">{fmt(days[hover])}</div>
            {visible.map((s) => <div key={s.key} className="flex items-center justify-between gap-3"><span className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: s.color }} />{s.label}</span><span className="tabular font-semibold">{s.values[hover]}</span></div>)}
          </div>
        )}
      </div>
    </div>
  );
}
