"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { moveBlock, moveEvent } from "@/app/actions/planner";
import { NotesMark, useOpenItem } from "@/components/ItemDialog";
import type { BlockView, CommitmentRow, EventView } from "@/lib/planner";
import { colorVars, subjectOfClass, type ColorKey } from "@/lib/colors";
import { skipKey } from "@/lib/scheduler";
import {
  DAY,
  dayOfWeek,
  formatClock,
  formatDay,
  formatDue,
  formatRange,
  minuteOfDay,
  startOfDay,
  toLocalString,
} from "@/lib/time";

type Deadline = { id: string; title: string; due: number; notes: string | null; subject: string | null; subjectOverride: string | null };

const PX_PER_MIN = 1.1; // 66px per hour: room for a two-line title on a 30-minute item
const LINE = 14.5; // px per line of item text
const SNAP = 15; // minutes
const HOLD_MS = 350; // touch: press and hold this long to pick an item up

/** How many lines of title fit in an item this tall, and whether the time line fits too. */
function fit(heightPx: number) {
  const lines = Math.max(1, Math.floor((heightPx - 4) / LINE + 0.02)); // 4px = top + bottom padding
  const showTime = lines >= 3;
  return { showTime, style: { ["--clamp" as string]: String(showTime ? lines - 1 : lines) } };
}

type DragKind = "event" | "block";
type DragInfo = {
  kind: DragKind;
  id: string;
  title: string;
  minutes: number;
  dayIndex: number; // where it started
  startMin: number; // minute of day where it started
  className: string;
  style: Record<string, string>;
};
type Drag = DragInfo & { day: number; at: number; offsetMin: number };

export default function WeekView({
  now,
  weekStart,
  dayStart,
  dayEnd,
  commitments,
  blocks,
  events,
  deadlines,
  skips,
  colors,
}: {
  now: number;
  weekStart?: number; // first day shown (local minutes); defaults to today
  dayStart: number;
  dayEnd: number;
  commitments: CommitmentRow[];
  blocks: BlockView[];
  events: EventView[];
  deadlines: Deadline[];
  skips: string[];
  colors: Record<string, ColorKey>;
}) {
  const open = useOpenItem();
  const skipped = new Set(skips);
  const classColor = (title: string) => colors[subjectOfClass(title) ?? ""] ?? null;
  const subjectColor = (subject: string | null) => (subject ? (colors[subject] ?? null) : null);
  const taskById = new Map(deadlines.map((d) => [d.id, d]));
  const today = startOfDay(now);
  const first = weekStart ?? today;
  const days = Array.from({ length: 7 }, (_, i) => first + i * DAY);
  const weekBlocks = blocks.filter((b) => b.start >= first && b.start < first + 7 * DAY);

  // Timed events are drawn per day (split at midnight); all-day ones go in the strip under the dates.
  const allDayFor = (d: number) => events.filter((e) => e.allDay && e.start < d + DAY && e.end > d);
  const timedFor = (d: number) =>
    events
      .filter((e) => !e.allDay && e.start < d + DAY && e.end > d)
      .map((e) => ({ ...e, segStart: Math.max(e.start, d), segEnd: Math.min(e.end, d + DAY) }));
  const hasAllDay = days.some((d) => allDayFor(d).length > 0);

  // Show the student's day, stretched to fit anything scheduled outside it.
  let from = dayStart;
  let to = dayEnd;
  for (const c of commitments) {
    from = Math.min(from, c.start);
    to = Math.max(to, c.end);
  }
  for (const b of weekBlocks) {
    from = Math.min(from, minuteOfDay(b.start));
    to = Math.max(to, minuteOfDay(b.start) + (b.end - b.start));
  }
  for (const d of days) {
    for (const e of timedFor(d)) {
      from = Math.min(from, e.segStart - d);
      to = Math.max(to, e.segEnd - d);
    }
  }
  const weekDeadlines = deadlines.filter((t) => t.due >= first && t.due < first + 7 * DAY);
  for (const t of weekDeadlines) {
    from = Math.min(from, minuteOfDay(t.due));
    to = Math.max(to, minuteOfDay(t.due) + 1);
  }
  from = Math.floor(from / 60) * 60;
  to = Math.min(1440, Math.ceil(to / 60) * 60);
  const height = (to - from) * PX_PER_MIN;
  const hours = Array.from({ length: (to - from) / 60 }, (_, i) => from + i * 60);
  const y = (min: number) => (min - from) * PX_PER_MIN;

  // ---- Drag and drop ----
  const bodyRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // On narrow screens only a few days fit: start scrolled so today is in view.
  const todayIndex = days.indexOf(today);
  useEffect(() => {
    const box = scrollRef.current;
    const col = colRefs.current[todayIndex];
    if (!box || !col || box.scrollWidth <= box.clientWidth) return;
    box.scrollLeft = Math.max(0, col.offsetLeft - 52);
  }, [todayIndex, first]);
  const colRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  // Optimistic positions for items just dropped, until the server's new plan arrives.
  const [moved, setMoved] = useState<Record<string, { day: number; at: number }>>({});
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  useEffect(() => setMoved({}), [blocks, events]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.error ? 5000 : 3000);
    return () => clearTimeout(t);
  }, [notice]);

  const setDragBoth = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };

  /** Which day column and (snapped) minute the pointer is over. */
  function locate(clientX: number, clientY: number, offsetMin: number, minutes: number) {
    const cols = colRefs.current;
    let day = 0;
    let best = Infinity;
    cols.forEach((c, i) => {
      if (!c) return;
      const r = c.getBoundingClientRect();
      const dist = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0;
      if (dist < best) {
        best = dist;
        day = i;
      }
    });
    const top = bodyRef.current?.getBoundingClientRect().top ?? 0;
    const raw = from + (clientY - top) / PX_PER_MIN - offsetMin;
    const at = Math.min(Math.max(Math.round(raw / SNAP) * SNAP, from), Math.max(from, to - minutes));
    return { day, at };
  }

  function commit(d: Drag) {
    if (d.day === d.dayIndex && d.at === d.startMin) return;
    const start = days[d.day] + d.at;
    if (d.kind === "block" && start < now) {
      setNotice({ text: "Study sessions can't be moved into the past.", error: true });
      return;
    }
    const key = `${d.kind}:${d.id}`;
    setMoved((m) => ({ ...m, [key]: { day: d.day, at: d.at } }));
    const fd = new FormData();
    fd.set("id", d.id);
    fd.set("start", toLocalString(start));
    startTransition(async () => {
      const result = d.kind === "block" ? await moveBlock(fd) : await moveEvent(fd);
      if (result?.error) {
        setMoved((m) => {
          const next = { ...m };
          delete next[key];
          return next;
        });
        setNotice({ text: result.error, error: true });
      } else if (result?.ok) {
        setNotice({ text: result.ok, error: false });
      }
    });
  }

  function onItemPointerDown(e: React.PointerEvent<HTMLElement>, info: DragInfo) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const offsetMin = (e.clientY - rect.top) / PX_PER_MIN;
    const startX = e.clientX;
    const startY = e.clientY;
    const touch = e.pointerType === "touch";
    let started = false;
    let holdTimer: ReturnType<typeof setTimeout> | null = null;
    const blockScroll = (ev: TouchEvent) => ev.preventDefault();

    const begin = () => {
      started = true;
      setDragBoth({ ...info, day: info.dayIndex, at: info.startMin, offsetMin });
      if (touch) {
        document.addEventListener("touchmove", blockScroll, { passive: false });
        navigator.vibrate?.(10);
      }
    };
    const onMove = (ev: PointerEvent) => {
      if (!started) {
        const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (touch) {
          if (dist > 8) cleanup(); // they're scrolling, not dragging
          return;
        }
        if (dist < 5) return;
        begin();
      }
      const cur = dragRef.current;
      if (!cur) return;
      const loc = locate(ev.clientX, ev.clientY, cur.offsetMin, cur.minutes);
      if (loc.day !== cur.day || loc.at !== cur.at) setDragBoth({ ...cur, ...loc });
    };
    const onUp = () => {
      const cur = dragRef.current;
      cleanup();
      if (started && cur) {
        suppressClick.current = true;
        setTimeout(() => (suppressClick.current = false), 0);
        commit(cur);
      }
    };
    const cleanup = () => {
      if (holdTimer) clearTimeout(holdTimer);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", cancel);
      document.removeEventListener("touchmove", blockScroll);
      setDragBoth(null);
    };
    const cancel = () => cleanup();

    if (touch) holdTimer = setTimeout(begin, HOLD_MS);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", cancel);
  }

  /** Open the item's details, unless this "click" was the end of a drag. */
  const clickOpen = (fn: () => void) => () => {
    if (suppressClick.current) return;
    fn();
  };

  const openEvent = (e: EventView) =>
    open({ kind: "event", id: e.id, title: e.title, start: e.start, end: e.end, allDay: e.allDay, location: e.location, notes: e.notes });

  return (
    <div className="week-scroll" ref={scrollRef}>
      <div className={drag ? "week dragging" : "week"} style={{ ["--hour" as string]: `${60 * PX_PER_MIN}px` }}>
        <div className="week-head">
          <div />
          {days.map((d) => (
            <div key={d} className={d === today ? "day-head is-today" : d < today ? "day-head is-past" : "day-head"}>
              <span>{formatDay(d, { weekday: "short" })}</span>
              <span className="day-num">{formatDay(d, { day: "numeric" })}</span>
            </div>
          ))}
        </div>
        {hasAllDay && (
          <div className="week-allday">
            <div className="allday-label">All day</div>
            {days.map((d) => (
              <div key={d} className="allday-cell">
                {allDayFor(d).map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    className="allday-chip"
                    title={e.location ? `${e.title} · ${e.location}` : e.title}
                    onClick={() => openEvent(e)}
                  >
                    {e.title}
                    <NotesMark notes={e.notes} />
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
        <div className="week-body" style={{ height }} ref={bodyRef}>
          <div className="hour-labels">
            {hours.map((h) => (
              <span key={h} style={{ top: y(h) }}>
                {formatClock(h)}
              </span>
            ))}
          </div>
          {days.map((d, i) => {
            const dow = dayOfWeek(d);
            const nowY = y(minuteOfDay(now));
            return (
              <div
                key={d}
                ref={(el) => {
                  colRefs.current[i] = el;
                }}
                className={d === today ? "day-col is-today" : "day-col"}
              >
                {commitments
                  .filter((c) => c.day === dow)
                  .map((c) => {
                    const canceled = skipped.has(skipKey(c.id, d));
                    const h = (c.end - c.start) * PX_PER_MIN;
                    const f = fit(h);
                    return (
                      <button
                        key={`c${c.id}`}
                        type="button"
                        className={canceled ? "ev ev-fixed canceled" : "ev ev-fixed"}
                        style={{ top: y(c.start), height: h, ...f.style, ...colorVars(classColor(c.title)) }}
                        title={`${c.title} · ${formatClock(c.start)} – ${formatClock(c.end % 1440)}${canceled ? " · canceled this day" : ""}`}
                        onClick={() =>
                          open({
                            kind: "commitment",
                            id: c.id,
                            title: c.title,
                            // Notes are shared by every day this class meets, so show them all.
                            days: commitments.filter((o) => o.title === c.title && o.start === c.start && o.end === c.end).map((o) => o.day),
                            start: c.start,
                            end: c.end,
                            notes: c.notes,
                            date: d,
                            canceled,
                          })
                        }
                      >
                        <strong>
                          {canceled && <em className="canceled-tag">Canceled </em>}
                          {c.title}
                          <NotesMark notes={c.notes} />
                        </strong>
                        {f.showTime && <span>{formatClock(c.start)}</span>}
                      </button>
                    );
                  })}
                {days
                  .flatMap((src, srcIndex) => timedFor(src).map((e) => ({ e, srcIndex, src })))
                  .filter(({ e, srcIndex, src }) => {
                    const m = moved[`event:${e.id}`];
                    return m ? m.day === i && e.segStart === e.start : srcIndex === i && src === d;
                  })
                  .map(({ e, src, srcIndex }) => {
                    const m = moved[`event:${e.id}`];
                    const single = e.segStart === e.start && e.segEnd === e.end; // only one-day events can be dragged
                    const minutes = e.segEnd - e.segStart;
                    const topMin = m ? m.at : e.segStart - src;
                    const h = Math.max(20, minutes * PX_PER_MIN);
                    const f = fit(h);
                    const isDragged = drag?.kind === "event" && drag.id === e.id;
                    const info: DragInfo = {
                      kind: "event",
                      id: e.id,
                      title: e.title,
                      minutes,
                      dayIndex: srcIndex,
                      startMin: e.segStart - src,
                      className: "ev ev-event",
                      style: {},
                    };
                    return (
                      <button
                        key={`e${e.id}-${src}`}
                        type="button"
                        className={`ev ev-event${single ? " draggable" : ""}${isDragged ? " is-lifted" : ""}`}
                        style={{ top: y(topMin), height: h, ...f.style }}
                        title={`${e.title} · ${formatRange(e.start, e.end)}${e.location ? ` · ${e.location}` : ""}${single ? " · drag to move" : ""}`}
                        onPointerDown={single ? (ev) => onItemPointerDown(ev, info) : undefined}
                        onClick={clickOpen(() => openEvent(e))}
                      >
                        <strong>
                          {e.title}
                          <NotesMark notes={e.notes} />
                        </strong>
                        {f.showTime && (
                          <span>
                            {formatClock(m ? m.at : minuteOfDay(e.start))}
                            {e.location ? ` · ${e.location}` : ""}
                          </span>
                        )}
                      </button>
                    );
                  })}
                {weekBlocks
                  .filter((b) => {
                    const m = moved[`block:${b.id}`];
                    return m ? m.day === i : startOfDay(b.start) === d;
                  })
                  .map((b) => {
                    const m = moved[`block:${b.id}`];
                    const unconfirmed = b.status === "planned" && b.end <= now;
                    const cls = unconfirmed ? "unconfirmed" : b.status;
                    const task = taskById.get(b.taskId);
                    const minutes = b.end - b.start;
                    const h = minutes * PX_PER_MIN;
                    const f = fit(h);
                    const canDrag = b.status === "planned" && b.start >= now; // future planned sessions only
                    const colored = Boolean(task?.subject && colors[task.subject]);
                    const vars = colorVars(subjectColor(task?.subject ?? null));
                    const isDragged = drag?.kind === "block" && drag.id === b.id;
                    const startMin = m ? m.at : minuteOfDay(b.start);
                    const info: DragInfo = {
                      kind: "block",
                      id: b.id,
                      title: b.title,
                      minutes,
                      dayIndex: days.indexOf(startOfDay(b.start)),
                      startMin: minuteOfDay(b.start),
                      className: `ev ev-task ${cls}${colored ? " colored" : ""}`,
                      style: vars,
                    };
                    return (
                      <button
                        key={`b${b.id}`}
                        type="button"
                        className={`ev ev-task ${cls}${colored ? " colored" : ""}${canDrag ? " draggable" : ""}${isDragged ? " is-lifted" : ""}`}
                        style={{ top: y(startMin), height: h, ...f.style, ...vars }}
                        title={`Work session: ${b.title} · ${formatRange(b.start, b.end)}${
                          task ? ` · due ${formatDue(task.due, now)}` : ""
                        }${b.status !== "planned" ? ` · ${b.status}` : ""}${b.pinned ? " · pinned" : ""}${canDrag ? " · drag to move" : ""}`}
                        onPointerDown={canDrag ? (ev) => onItemPointerDown(ev, info) : undefined}
                        onClick={clickOpen(() =>
                          open({
                            kind: "task",
                            id: b.taskId,
                            title: b.title,
                            due: task?.due ?? null,
                            notes: task?.notes ?? null,
                            session: { start: b.start, end: b.end, status: b.status, blockId: b.id, pinned: b.pinned },
                            subject: task?.subject ?? null,
                            subjectOverride: task?.subjectOverride ?? null,
                          }),
                        )}
                      >
                        <strong>
                          {b.pinned && (
                            <span className="pin-mark" aria-label="Pinned">
                              📌
                            </span>
                          )}
                          {b.title}
                          <NotesMark notes={task?.notes ?? null} />
                        </strong>
                        {f.showTime && <span>{m ? `${formatClock(m.at)} – ${formatClock(m.at + minutes)}` : formatRange(b.start, b.end)}</span>}
                      </button>
                    );
                  })}
                {weekDeadlines
                  .filter((t) => startOfDay(t.due) === d)
                  .map((t) => (
                    <div key={`d${t.id}`} className="due-marker" style={{ top: y(minuteOfDay(t.due)) }}>
                      <button
                        type="button"
                        title={`${t.title} is due ${formatClock(minuteOfDay(t.due))}`}
                        onClick={() =>
                          open({ kind: "task", id: t.id, title: t.title, due: t.due, notes: t.notes, subject: t.subject, subjectOverride: t.subjectOverride })
                        }
                      >
                        Due {formatClock(minuteOfDay(t.due))}: {t.title}
                        <NotesMark notes={t.notes} />
                      </button>
                    </div>
                  ))}
                {drag && drag.day === i && (
                  <div
                    className={`${drag.className} drag-ghost`}
                    style={{ top: y(drag.at), height: Math.max(20, drag.minutes * PX_PER_MIN), ...drag.style }}
                    aria-hidden="true"
                  >
                    <strong>{drag.title}</strong>
                    <span>
                      {formatClock(drag.at)} – {formatClock((drag.at + drag.minutes) % 1440)}
                    </span>
                  </div>
                )}
                {d === today && nowY >= 0 && nowY <= height && <div className="now-line" style={{ top: nowY }} />}
              </div>
            );
          })}
        </div>
      </div>
      {notice && (
        <p className={notice.error ? "week-notice error" : "week-notice"} role="status">
          {notice.text}
        </p>
      )}
    </div>
  );
}
