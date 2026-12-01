"use client";

import { useState } from "react";
import { colorVars, type ColorKey } from "@/lib/colors";
import { formatDay, formatDuration } from "@/lib/time";

const ACCENT = "#c8642c"; // validated: passes lightness, chroma and 3:1 contrast on white
const MUTED_BAR = "#bdb3a7"; // de-emphasised bars; their values are always labelled

/** Column path with a 4px rounded top and a square base. */
function columnPath(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, h, w / 2);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

/** Study time per day, last 14 days. One series, so no legend: the title says what it is. */
export function DailyChart({ days, today }: { days: { day: number; minutes: number }[]; today: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 680;
  const H = 220;
  const pad = { left: 38, right: 8, top: 14, bottom: 40 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const maxMin = Math.max(60, ...days.map((d) => d.minutes));
  const maxH = Math.ceil(maxMin / 60);
  const step = maxH <= 4 ? 1 : maxH <= 8 ? 2 : maxH <= 16 ? 4 : 6;
  const topH = Math.ceil(maxH / step) * step;
  const ticks = Array.from({ length: topH / step + 1 }, (_, i) => i * step);
  const y = (min: number) => pad.top + plotH - (min / (topH * 60)) * plotH;

  const band = plotW / days.length;
  const barW = Math.min(24, band * 0.6);

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="img" aria-label="Hours studied per day over the last 14 days">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={W - pad.right} y1={y(t * 60)} y2={y(t * 60)} className="chart-grid" />
            <text x={pad.left - 8} y={y(t * 60) + 4} className="chart-tick" textAnchor="end">
              {t}h
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const cx = pad.left + band * i + band / 2;
          const h = Math.max(0, pad.top + plotH - y(d.minutes));
          const isToday = d.day === today;
          return (
            <g key={d.day}>
              {h > 0 && (
                <path
                  d={columnPath(cx - barW / 2, y(d.minutes), barW, h)}
                  fill={ACCENT}
                  opacity={hover === null || hover === i ? 1 : 0.45}
                />
              )}
              <text x={cx} y={H - pad.bottom + 16} className={isToday ? "chart-tick strong" : "chart-tick"} textAnchor="middle">
                {isToday ? "Today" : formatDay(d.day, { weekday: "narrow" })}
              </text>
              <text x={cx} y={H - pad.bottom + 30} className="chart-tick faint" textAnchor="middle">
                {formatDay(d.day, { day: "numeric" })}
              </text>
              {/* Hit target: the whole column band, much bigger than the bar. */}
              <rect
                x={pad.left + band * i}
                y={pad.top}
                width={band}
                height={plotH}
                fill="transparent"
                tabIndex={0}
                aria-label={`${formatDay(d.day, { weekday: "long", month: "short", day: "numeric" })}: ${formatDuration(d.minutes)}`}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              />
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div
          className="chart-tooltip"
          style={{
            left: `${((pad.left + band * hover + band / 2) / W) * 100}%`,
            top: `${(Math.max(pad.top, y(days[hover].minutes)) / H) * 100}%`,
          }}
          role="status"
        >
          <strong>{formatDuration(days[hover].minutes)}</strong>
          <span>{formatDay(days[hover].day, { weekday: "short", month: "short", day: "numeric" })}</span>
        </div>
      )}
    </div>
  );
}

/** Horizontal bars with the value at the tip. Identity comes from the label (and a class dot), never from bar colour. */
export function BarList({
  rows,
}: {
  rows: { label: string; value: number; valueLabel: string; highlight?: boolean; dot?: ColorKey | null; detail?: string }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="bar-list">
      {rows.map((r) => (
        <li key={r.label} title={r.detail ? `${r.label}: ${r.valueLabel} (${r.detail})` : `${r.label}: ${r.valueLabel}`}>
          <span className="bar-label">
            {r.dot && <i className="class-dot" style={colorVars(r.dot)} />}
            {r.label}
          </span>
          <span className="bar-track">
            <span
              className="bar-fill"
              // Longest bar fills 75% of the row, leaving room for its value at the tip.
              style={{ width: `${(r.value / max) * 75}%`, background: r.highlight === false ? MUTED_BAR : ACCENT }}
            />
            <span className="bar-value">
              {r.valueLabel}
              {r.detail && <small> {r.detail}</small>}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
