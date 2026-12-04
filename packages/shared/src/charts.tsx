import { useState } from 'react';

export interface SeriesPoint {
  label: string;
  value: number;
  secondaryValue?: number;
  hint?: string;
}

export function BarTrendChart({
  data,
  formatValue,
  emptyLabel,
  height = 210,
}: {
  data: SeriesPoint[];
  formatValue: (v: number) => string;
  emptyLabel: string;
  height?: number;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (data.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center rounded-2xl border border-dashed border-[var(--border-color)] text-sm text-[var(--text-muted)]">
        {emptyLabel}
      </div>
    );
  }
  const max = Math.max(1, ...data.map((d) => d.value));

  return (
    <div className="space-y-3">
      <div
        className="relative flex items-end gap-2 pt-9"
        style={{ height }}
        role="img"
        aria-label="Spending chart"
      >
        {data.map((point, index) => {
          const pct = Math.max(7, Math.round((point.value / max) * 100));
          const active = hovered === index;
          return (
            <div
              key={`${point.label}-${index}`}
              className="group relative flex h-full flex-1 flex-col items-center justify-end gap-2"
              onMouseEnter={() => setHovered(index)}
              onMouseLeave={() => setHovered(null)}
            >
              {active && (
                <div className="pointer-events-none absolute -top-1 z-10 whitespace-nowrap rounded-xl border border-[var(--gold)]/30 bg-[var(--obsidian)] px-2.5 py-1 text-xs font-semibold text-[var(--ivory)] shadow-lg">
                  {point.label}: {formatValue(point.value)}
                </div>
              )}
              <div className="flex h-full w-full items-end">
                <div
                  className="w-full rounded-t-xl transition-all duration-300"
                  style={{
                    height: `${pct}%`,
                    background: active
                      ? 'linear-gradient(180deg, #34D399 0%, #10B981 100%)'
                      : 'linear-gradient(180deg, rgba(16, 185, 129, 0.92) 0%, #065F46 100%)',
                    boxShadow: active ? '0 8px 20px -4px rgba(16, 185, 129, 0.45)' : 'none',
                  }}
                />
              </div>
              <span className="max-w-full truncate text-[11px] font-medium text-[var(--text-muted)]">
                {point.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface DonutSlice {
  label: string;
  value: number;
  color: string;
}

export function DonutChart({
  slices,
  centerLabel,
  centerValue,
  formatValue,
}: {
  slices: DonutSlice[];
  centerLabel: string;
  centerValue: string;
  formatValue: (v: number) => string;
}) {
  const total = slices.reduce((acc, s) => acc + s.value, 0);
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 150 150" className="h-full w-full -rotate-90">
          <circle
            cx="75"
            cy="75"
            r={radius}
            fill="none"
            stroke="var(--border-color)"
            strokeWidth="16"
          />
          {total > 0 &&
            slices.map((slice) => {
              const dash = (slice.value / total) * circumference;
              const currentOffset = offset;
              offset += dash;
              return (
                <circle
                  key={slice.label}
                  cx="75"
                  cy="75"
                  r={radius}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth="16"
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={-currentOffset}
                  strokeLinecap="butt"
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
          <span className="text-[11px] font-medium text-[var(--text-muted)]">{centerLabel}</span>
          <span className="tabular-nums truncate max-w-full text-xs font-bold text-[var(--text-primary)]">{centerValue}</span>
        </div>
      </div>

      <ul className="w-full space-y-2.5 text-sm">
        {slices.map((slice) => {
          const pct = total > 0 ? Math.round((slice.value / total) * 100) : 0;
          return (
            <li key={slice.label} className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} />
                <span className="truncate font-medium text-[var(--text-primary)]">{slice.label}</span>
              </span>
              <span className="tabular-nums shrink-0 text-xs font-semibold text-[var(--text-secondary)]">
                {formatValue(slice.value)} ({pct}%)
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
