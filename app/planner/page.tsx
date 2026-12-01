import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { completeTask, deleteEvent, deleteTask, setBlockStatus } from "@/app/actions/planner";
import CreateDialog from "@/components/CreateDialog";
import SiteHeader from "@/components/SiteHeader";
import FocusProvider, { StartFocusButton } from "@/components/FocusTimer";
import ItemDialogProvider from "@/components/ItemDialog";
import MonthView from "@/components/MonthView";
import WeekView from "@/components/WeekView";
import { colorVars, type ColorKey } from "@/lib/colors";
import { FREE_TASK_LIMIT, loadMonth, loadPlanner, sundayOf, type PlannerData, type TaskView } from "@/lib/planner";
import { getCurrentUser } from "@/lib/session";
import { DAY, DAY_NAMES, formatDay, formatDue, formatDuration, formatRange, startOfDay, toLocalString } from "@/lib/time";

export const metadata: Metadata = { title: "Calendar · Selfwind Planner" };

const PERIOD_LABEL = { morning: "morning", afternoon: "afternoon", evening: "evening", any: "any time" } as const;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const dateKey = (lm: number) => toLocalString(lm).slice(0, 10); // YYYY-MM-DD
const monthKey = (lm: number) => toLocalString(lm).slice(0, 7); // YYYY-MM
const weekHref = (lm: number) => `/planner?week=${dateKey(lm)}`;
const monthHref = (key: string) => `/planner?view=month&month=${key}`;
const utc = (lm: number) => new Date(lm * 60000);
const fmt = (lm: number, opts: Intl.DateTimeFormatOptions) => utc(lm).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });

export default async function PlannerPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[]; week?: string | string[]; month?: string | string[]; create?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const params = await searchParams;
  const view = one(params.view) === "month" ? "month" : "week";
  const data = await loadPlanner(user.id, one(params.week));
  if (!data) redirect("/planner/setup");

  const { now, tasks, blocks, weekStart } = data;
  const today = startOfDay(now);
  const month = view === "month" ? await loadMonth(user.id, now, one(params.month), Object.keys(data.colors)) : null;

  // What the toolbar shows and where its arrows go.
  const weekEnd = weekStart + 6 * DAY;
  const sameYear = utc(weekStart).getUTCFullYear() === utc(weekEnd).getUTCFullYear();
  const title = month
    ? fmt(month.first, { month: "long", year: "numeric" })
    : monthKey(weekStart) === monthKey(weekEnd)
      ? fmt(weekStart, { month: "long", year: "numeric" })
      : `${fmt(weekStart, sameYear ? { month: "short" } : { month: "short", year: "numeric" })} – ${fmt(weekEnd, { month: "short", year: "numeric" })}`;
  const prevHref = month ? monthHref(month.prevKey) : weekHref(weekStart - 7 * DAY);
  const nextHref = month ? monthHref(month.nextKey) : weekHref(weekStart + 7 * DAY);
  const isCurrent = month ? month.key === monthKey(today) : weekStart === sundayOf(now);
  const miniKey = month ? month.key : monthKey(weekStart + 3 * DAY);

  const weekPlanned = blocks.filter((b) => b.status === "planned" && b.start >= now && b.start < today + 7 * DAY);
  const plannedMin = weekPlanned.reduce((n, b) => n + (b.end - b.start), 0);
  const atRisk = tasks.filter((t) => t.unscheduledMin > 0 || t.overdue);
  const empty = tasks.length === 0 && data.commitments.length === 0 && data.events.length === 0;
  // Default due date for the add form: two days from now at 11:59 PM.
  const defaultDue = toLocalString(today + 2 * DAY + 23 * 60 + 59);

  return (
    <>
      <SiteHeader wide />
      <FocusProvider>
        <ItemDialogProvider now={now} colors={data.colors}>
          <main className="app">
            <div className="cal-toolbar">
              <CreateDialog defaultDue={defaultDue} defaultDate={dateKey(today + DAY)} openOnLoad={one(params.create) === "1"} />
              <Link href={month ? "/planner?view=month" : "/planner"} className="btn btn-ghost btn-sm tb-today" aria-disabled={isCurrent}>
                Today
              </Link>
              <nav className="tb-arrows" aria-label={month ? "Change month" : "Change week"}>
                <Link href={prevHref} className="icon-btn" aria-label={month ? "Previous month" : "Previous week"}>
                  ‹
                </Link>
                <Link href={nextHref} className="icon-btn" aria-label={month ? "Next month" : "Next week"}>
                  ›
                </Link>
              </nav>
              <h1 className="cal-title">{title}</h1>
              <div className="tb-spacer" />
              <div className="view-switch" role="group" aria-label="Calendar view">
                <Link
                  href={month && !isCurrent ? weekHref(month.first) : "/planner"}
                  className={month ? "" : "on"}
                  aria-current={month ? undefined : "page"}
                >
                  Week
                </Link>
                <Link
                  href={monthHref(month ? month.key : monthKey(weekStart + 3 * DAY))}
                  className={month ? "on" : ""}
                  aria-current={month ? "page" : undefined}
                >
                  Month
                </Link>
              </div>
            </div>

            <div className="app-grid">
              <aside className="app-left" aria-label="Calendar sidebar">
                <MiniMonth monthKeyStr={miniKey} today={today} weekStart={month ? null : weekStart} />

                <section className="side-block">
                  <h2 className="side-title">My classes</h2>
                  {Object.keys(data.colors).length === 0 ? (
                    <p className="muted small">No classes yet.</p>
                  ) : (
                    <ul className="class-list">
                      {Object.entries(data.colors).map(([subject, color]) => (
                        <li key={subject}>
                          <i className="class-swatch" style={colorVars(color)} />
                          {subject}
                        </li>
                      ))}
                    </ul>
                  )}
                  <Link href="/planner/setup" className="side-link">
                    Routine, classes &amp; colours →
                  </Link>
                </section>

                <Insights data={data} plannedMin={plannedMin} sessions={weekPlanned.length} atRisk={atRisk.length} />

                <section className="side-block plan-block">
                  <span className={user.hasPaid ? "plan-pill paid" : "plan-pill"}>
                    {user.hasPaid ? "Paid plan · unlimited" : `Free plan · ${tasks.length}/${FREE_TASK_LIMIT} assignments`}
                  </span>
                  {!user.hasPaid && (
                    <Link href="/premium" className="btn btn-primary btn-sm">
                      Upgrade
                    </Link>
                  )}
                </section>
              </aside>

              <section className="app-main" aria-label={month ? "Month" : "Week"}>
                {month ? (
                  <MonthView month={month} now={now} colors={data.colors} />
                ) : (
                  <div className="panel week-panel">
                    {empty ? (
                      <EmptyWeek />
                    ) : (
                      <WeekView
                        now={now}
                        weekStart={weekStart}
                        dayStart={data.prefs.dayStart}
                        dayEnd={data.prefs.dayEnd}
                        commitments={data.commitments}
                        blocks={blocks}
                        events={data.events}
                        deadlines={tasks.map((t) => ({
                          id: t.id,
                          title: t.title,
                          due: t.due,
                          notes: t.notes,
                          subject: t.subject,
                          subjectOverride: t.subjectOverride,
                        }))}
                        colors={data.colors}
                        skips={data.skips}
                      />
                    )}
                    <div className="legend">
                      <span><i className="sw sw-fixed" />Classes &amp; routine</span>
                      <span><i className="sw sw-task" />Study sessions</span>
                      <span><i className="sw sw-event" />Events</span>
                      <span><i className="sw sw-due" />Due</span>
                      <span><i className="sw sw-missed" />Missed (moved)</span>
                      <span className="muted">Drag sessions and events to move them. Click anything for details.</span>
                    </div>
                  </div>
                )}
              </section>

              <aside className="app-right" aria-label="Today and assignments">
                <TodayPanel data={data} />
                <section className="panel">
                  <h2 className="panel-title">
                    Assignments <span className="count">{tasks.length}</span>
                  </h2>
                  {tasks.length === 0 ? (
                    <p className="muted small">Nothing yet. Press Create to add one and it&apos;ll be planned into your week.</p>
                  ) : (
                    <ul className="task-list">
                      {tasks.map((t) => (
                        <TaskItem key={t.id} task={t} now={now} color={t.subject ? (data.colors[t.subject] ?? null) : null} />
                      ))}
                    </ul>
                  )}
                </section>
                <EventsPanel data={data} />
              </aside>
            </div>
          </main>
        </ItemDialogProvider>
      </FocusProvider>
    </>
  );
}

/** The small month in the sidebar. Clicking a day opens its week. */
function MiniMonth({ monthKeyStr, today, weekStart }: { monthKeyStr: string; today: number; weekStart: number | null }) {
  const [y, m] = monthKeyStr.split("-").map(Number);
  const first = Date.UTC(y, m - 1, 1) / 60000;
  const gridStart = sundayOf(first);
  const days = Array.from({ length: 42 }, (_, i) => gridStart + i * DAY);
  const label = fmt(first, { month: "long", year: "numeric" });
  return (
    <section className="mini-month" aria-label={`${label} overview`}>
      <div className="mini-head">
        <span>{label}</span>
        <span className="mini-arrows">
          <Link href={weekHref(Date.UTC(y, m - 2, 1) / 60000)} className="icon-btn sm" aria-label="Previous month">
            ‹
          </Link>
          <Link href={weekHref(Date.UTC(y, m, 1) / 60000)} className="icon-btn sm" aria-label="Next month">
            ›
          </Link>
        </span>
      </div>
      <div className="mini-grid">
        {DAY_NAMES.map((d) => (
          <span key={d} className="mini-dow" aria-hidden="true">
            {d[0]}
          </span>
        ))}
        {days.map((d) => {
          const cls = [
            "mini-day",
            monthKey(d) !== monthKeyStr ? "outside" : "",
            d === today ? "is-today" : "",
            weekStart !== null && d >= weekStart && d < weekStart + 7 * DAY ? "in-week" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <Link key={d} href={weekHref(d)} className={cls} aria-label={formatDay(d, { weekday: "long", month: "long", day: "numeric" })}>
              {utc(d).getUTCDate()}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function Insights({ data, plannedMin, sessions, atRisk }: { data: PlannerData; plannedMin: number; sessions: number; atRisk: number }) {
  const { pace, focus, usedFocus, prefs } = data;
  const best = focus.period ? focus.rates[focus.period] : undefined;
  const pct = (n: number, d: number) => Math.round((n / d) * 100);

  return (
    <section className="side-block insights">
      <h2 className="side-title">What Selfwind has learned</h2>
      <div className="insight">
        <span className="insight-label">Next 7 days</span>
        <strong>{formatDuration(plannedMin)} planned</strong>
        <p>
          {sessions} study session{sessions === 1 ? "" : "s"} around your classes.
          {atRisk > 0 && <> <span className="warn-text">{atRisk} assignment{atRisk === 1 ? " needs" : "s need"} attention.</span></>}
        </p>
      </div>
      <div className="insight">
        <span className="insight-label">Your pace</span>
        {pace.samples >= 2 ? (
          <>
            <strong>{pace.multiplier === 1 ? "Spot-on estimates" : `${pace.multiplier}× your estimates`}</strong>
            <p>
              {pace.multiplier > 1
                ? `Work usually takes longer than you guess, so it plans ${pct(pace.multiplier - 1, 1)}% extra.`
                : pace.multiplier < 1
                  ? `You usually finish faster than you guess, so it plans ${pct(1 - pace.multiplier, 1)}% less.`
                  : "Your guesses match reality."}
            </p>
          </>
        ) : (
          <>
            <strong>Still learning ({pace.samples}/2)</strong>
            <p>Finish assignments and say how long they really took.</p>
          </>
        )}
      </div>
      <div className="insight">
        <span className="insight-label">Your focus time</span>
        {focus.period && best ? (
          <>
            <strong>{PERIOD_LABEL[focus.period][0].toUpperCase() + PERIOD_LABEL[focus.period].slice(1)}s</strong>
            <p>
              You finish {pct(best.done, best.total)}% of {focus.period} sessions, so it schedules {focus.period}s first
              {prefs.focus !== "any" && prefs.focus !== focus.period ? ` (instead of the ${prefs.focus}s you picked)` : ""}.
            </p>
          </>
        ) : (
          <>
            <strong>Still learning ({focus.samples}/6)</strong>
            <p>Mark sessions done or missed. For now: {usedFocus === "any" ? "earliest free time" : `${PERIOD_LABEL[usedFocus]}s`}.</p>
          </>
        )}
      </div>
    </section>
  );
}

function TodayPanel({ data }: { data: PlannerData }) {
  const { now, blocks } = data;
  const today = startOfDay(now);
  const unconfirmed = blocks.filter((b) => b.status === "planned" && b.end <= now && b.start < today);
  const todays = blocks.filter((b) => b.start >= today && b.start < today + DAY);
  const items = [...unconfirmed, ...todays];

  return (
    <section className="panel">
      <h2 className="panel-title">Today&apos;s sessions</h2>
      {items.length === 0 ? (
        <p className="muted small">Nothing scheduled today. Enjoy it, or add an assignment to get ahead.</p>
      ) : (
        <ul className="today-list">
          {items.map((b) => {
            const started = b.start <= now;
            return (
              <li key={b.id} className={`today-item ${b.status}`}>
                <div>
                  <span className="today-time">
                    {b.start < today ? `${b.start >= today - DAY ? "Yesterday" : formatDay(b.start)} · ` : ""}
                    {formatRange(b.start, b.end)}
                  </span>
                  <strong>{b.title}</strong>
                </div>
                {b.status === "done" && <span className="tag tag-done">Done</span>}
                {b.status === "missed" && <span className="tag tag-missed">Missed · moved</span>}
                {b.status === "planned" && !started && (
                  <div className="today-actions">
                    <span className="tag">Upcoming</span>
                    <StartFocusButton taskId={b.taskId} title={b.title} plannedMin={b.end - b.start} />
                  </div>
                )}
                {b.status === "planned" && started && (
                  <div className="today-actions">
                    <span className="small muted">{b.end <= now ? "Did you do it?" : "In progress"}</span>
                    {b.end > now && <StartFocusButton taskId={b.taskId} title={b.title} plannedMin={b.end - b.start} />}
                    <form action={setBlockStatus}>
                      <input type="hidden" name="id" value={b.id} />
                      <input type="hidden" name="status" value="done" />
                      <button className="btn btn-sm btn-primary" type="submit">Done</button>
                    </form>
                    <form action={setBlockStatus}>
                      <input type="hidden" name="id" value={b.id} />
                      <input type="hidden" name="status" value="missed" />
                      <button className="btn btn-sm btn-ghost" type="submit">Missed</button>
                    </form>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function EventsPanel({ data }: { data: PlannerData }) {
  const upcoming = data.events.filter((e) => e.end > data.now);
  if (upcoming.length === 0) return null;
  return (
    <section className="panel">
      <h2 className="panel-title">Coming up</h2>
      <ul className="event-list">
        {upcoming.map((e) => (
          <li key={e.id}>
            <div>
              <strong>{e.title}</strong>
              <span className="muted small">
                {formatDay(e.start)} · {e.allDay ? "All day" : formatRange(e.start, e.end)}
                {e.location ? ` · ${e.location}` : ""}
              </span>
              {e.notes && <span className="note-preview" title={e.notes}>✎ {e.notes}</span>}
            </div>
            <form action={deleteEvent}>
              <input type="hidden" name="id" value={e.id} />
              <button className="btn btn-sm btn-text" type="submit" aria-label={`Delete ${e.title}`}>
                Delete
              </button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TaskItem({ task: t, now, color }: { task: TaskView; now: number; color: ColorKey | null }) {
  const progress = Math.min(100, Math.round((t.doneMin / Math.max(1, t.neededMin)) * 100));
  const priority = t.priority === 3 ? "High" : t.priority === 1 ? "Low" : null;
  const guess = (t.doneMin || t.estMin) / 60;

  return (
    <li className="task">
      <div className="task-head">
        <strong>
          {color && <i className="class-dot" style={colorVars(color)} title={t.subject ?? undefined} />}
          {t.title}
        </strong>
        {priority && <span className={t.priority === 3 ? "tag tag-high" : "tag"}>{priority}</span>}
      </div>
      <div className="task-meta">
        <span>Due {formatDue(t.due, now)}</span>
        <span>
          {formatDuration(t.doneMin)} of {formatDuration(t.neededMin)} done
          {t.neededMin !== t.estMin && <> (you guessed {formatDuration(t.estMin)})</>}
        </span>
      </div>
      {t.notes && <p className="note-preview" title={t.notes}>✎ {t.notes}</p>}
      <div className="progress" aria-label={`${progress}% done`}>
        <span style={{ width: `${progress}%` }} />
      </div>
      {t.overdue ? (
        <p className="warn">This was due {formatDue(t.due, now)}. Mark it finished or delete it.</p>
      ) : t.unscheduledMin > 0 ? (
        <p className="warn">
          {formatDuration(t.unscheduledMin)} won&apos;t fit before the deadline. Free up time in your routine or lower
          other priorities.
        </p>
      ) : (
        t.plannedMin > 0 && <p className="ok-text small">On track · {formatDuration(t.plannedMin)} scheduled</p>
      )}
      <div className="task-actions">
        <details>
          <summary className="btn btn-sm btn-ghost">Finished</summary>
          <form action={completeTask} className="finish-form">
            <input type="hidden" name="id" value={t.id} />
            <label>
              How many hours did it really take?
              <input name="actualHours" type="number" min="0.25" max="200" step="0.25" defaultValue={guess.toFixed(2).replace(/\.?0+$/, "")} />
            </label>
            <button className="btn btn-sm btn-primary" type="submit">Mark finished</button>
          </form>
        </details>
        <form action={deleteTask}>
          <input type="hidden" name="id" value={t.id} />
          <button className="btn btn-sm btn-text" type="submit">Delete</button>
        </form>
      </div>
    </li>
  );
}

function EmptyWeek() {
  return (
    <div className="empty-week">
      <h2>Your week is wide open</h2>
      <p className="muted">
        Add your classes and work in <Link href="/planner/setup">Routine &amp; preferences</Link>, then add an assignment.
        Selfwind will find the time for it.
      </p>
    </div>
  );
}
