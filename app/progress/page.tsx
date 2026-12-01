import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BarList, DailyChart } from "@/components/ProgressCharts";
import SiteHeader from "@/components/SiteHeader";
import { loadProgress } from "@/lib/progress";
import { getCurrentUser } from "@/lib/session";
import { formatDay, formatDuration } from "@/lib/time";

export const metadata: Metadata = { title: "Your progress · Selfwind Planner" };

const PERIOD_NAME = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" } as const;

export default async function ProgressPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const p = await loadProgress(user.id);
  if (!p) redirect("/planner/setup");

  const delta = p.weekMinutes - p.prevWeekMinutes;
  const rate = p.done + p.missed > 0 ? Math.round((p.done / (p.done + p.missed)) * 100) : null;
  const best = p.bestPeriod ? p.periods.find((x) => x.period === p.bestPeriod) : null;
  const studiedDays = p.days.filter((d) => d.minutes > 0).length;
  const busiest = [...p.days].sort((a, b) => b.minutes - a.minutes)[0];
  const today = p.days[p.days.length - 1].day;

  return (
    <>
      <SiteHeader />
      <main className="wrap-wide progress-page">
        <div className="planner-top">
          <div>
            <h1>Your progress</h1>
            <p className="muted">
              {p.weekMinutes > 0
                ? `You studied ${formatDuration(p.weekMinutes)} in the last 7 days${
                    p.prevWeekMinutes > 0 ? `, ${delta >= 0 ? formatDuration(delta) + " more" : formatDuration(-delta) + " less"} than the week before` : ""
                  }.`
                : "Finish study sessions (or use the focus timer) and your progress shows up here."}
            </p>
          </div>
          <Link href="/planner" className="btn btn-ghost">
            ← Back to your week
          </Link>
        </div>

        <div className="stat-row">
          <div className="stat">
            <span className="stat-label">Studied, last 7 days</span>
            <strong className="stat-value">{formatDuration(p.weekMinutes)}</strong>
            {p.prevWeekMinutes > 0 && (
              <span className={delta >= 0 ? "stat-delta up" : "stat-delta down"}>
                {delta >= 0 ? "▲" : "▼"} {formatDuration(Math.abs(delta))} vs the week before
              </span>
            )}
          </div>
          <div className="stat">
            <span className="stat-label">Sessions finished</span>
            <strong className="stat-value">{rate === null ? "–" : `${rate}%`}</strong>
            <span className="stat-delta">
              {p.done} done, {p.missed} missed (14 days)
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">Study streak</span>
            <strong className="stat-value">
              {p.streak} day{p.streak === 1 ? "" : "s"}
            </strong>
            <span className="stat-delta">{p.streak > 0 ? "in a row with a finished session" : "finish a session to start one"}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Assignments finished</span>
            <strong className="stat-value">{p.finishedAssignments}</strong>
            <span className="stat-delta">in the last 7 days</span>
          </div>
        </div>

        <section className="panel chart-panel" aria-labelledby="daily-title">
          <h2 id="daily-title" className="panel-title">
            Hours studied per day
          </h2>
          <p className="muted small chart-sub">
            Last 14 days · studied on {studiedDays} of 14 days
            {busiest && busiest.minutes > 0
              ? ` · most on ${formatDay(busiest.day, { weekday: "long", month: "short", day: "numeric" })} (${formatDuration(busiest.minutes)})`
              : ""}
          </p>
          <div className="chart-scroll">
            <DailyChart days={p.days} today={today} />
          </div>
          <details className="chart-table">
            <summary>Show as a table</summary>
            <table>
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">Time studied</th>
                </tr>
              </thead>
              <tbody>
                {[...p.days].reverse().map((d) => (
                  <tr key={d.day}>
                    <td>{formatDay(d.day, { weekday: "short", month: "short", day: "numeric" })}</td>
                    <td>{formatDuration(d.minutes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>

        <div className="progress-grid">
          <section className="panel chart-panel" aria-labelledby="period-title">
            <h2 id="period-title" className="panel-title">
              {best ? `You follow through most in the ${p.bestPeriod}` : "When you follow through"}
            </h2>
            <p className="muted small chart-sub">
              {best
                ? `Share of planned sessions you finished, by time of day (last 60 days). Selfwind schedules ${p.bestPeriod}s first.`
                : "Share of planned sessions you finished, by time of day. Mark a few more sessions done or missed to see your best time."}
            </p>
            <BarList
              rows={p.periods.map((x) => ({
                label: PERIOD_NAME[x.period],
                value: x.total ? x.done / x.total : 0,
                valueLabel: x.total ? `${Math.round((x.done / x.total) * 100)}%` : "–",
                detail: x.total ? `${x.done} of ${x.total}` : "no sessions yet",
                highlight: p.bestPeriod ? x.period === p.bestPeriod : undefined,
              }))}
            />
          </section>

          <section className="panel chart-panel" aria-labelledby="class-title">
            <h2 id="class-title" className="panel-title">
              Time per class
            </h2>
            <p className="muted small chart-sub">Study time from finished sessions, last 14 days.</p>
            {p.classes.length === 0 ? (
              <p className="muted small">No finished sessions in the last 14 days yet.</p>
            ) : (
              <BarList
                rows={p.classes.map((c) => ({
                  label: c.subject ?? "No class",
                  value: c.minutes,
                  valueLabel: formatDuration(c.minutes),
                  dot: c.color,
                }))}
              />
            )}
          </section>
        </div>
      </main>
    </>
  );
}
