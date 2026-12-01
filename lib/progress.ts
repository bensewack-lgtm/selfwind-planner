import "server-only";
import { sql } from "./db";
import { getClassColors, getCommitments, getPrefs, taskSubject } from "./planner";
import type { ColorKey } from "./colors";
import { learnFocus, type Period } from "./scheduler";
import { DAY, nowLocal, parseLocal, startOfDay, toSqlTimestamp } from "./time";

export type ProgressData = {
  now: number;
  days: { day: number; minutes: number }[]; // last 14 days, oldest first
  weekMinutes: number; // last 7 days
  prevWeekMinutes: number; // the 7 days before that
  done: number; // sessions finished in the last 14 days
  missed: number;
  streak: number; // days in a row with a finished session, ending today (or yesterday)
  finishedAssignments: number; // last 7 days
  periods: { period: Period; done: number; total: number }[]; // last 60 days
  bestPeriod: Period | null;
  classes: { subject: string | null; minutes: number; color: ColorKey | null }[]; // last 14 days, most first
};

const ts = (v: unknown) => parseLocal(String(v));

export async function loadProgress(userId: string): Promise<ProgressData | null> {
  const prefs = await getPrefs(userId);
  if (!prefs) return null;
  const now = nowLocal(prefs.tz);
  const today = startOfDay(now);
  const from14 = toSqlTimestamp(today - 13 * DAY);
  const tomorrow = toSqlTimestamp(today + DAY);
  const db = sql();

  const [commitments, dailyRows, sessionRows, historyRows, finishedRows, streakRows, classRows] = await Promise.all([
    getCommitments(userId),
    db`
      SELECT to_char(date_trunc('day', start_at), 'YYYY-MM-DD HH24:MI') AS day,
             SUM(EXTRACT(EPOCH FROM end_at - start_at) / 60)::int AS minutes
      FROM blocks WHERE user_id = ${userId} AND status = 'done' AND start_at >= ${from14} AND start_at < ${tomorrow}
      GROUP BY 1
    `,
    db`
      SELECT status, count(*)::int AS n FROM blocks
      WHERE user_id = ${userId} AND status IN ('done', 'missed') AND start_at >= ${from14} AND start_at < ${tomorrow}
      GROUP BY status
    `,
    db`
      SELECT to_char(start_at, 'YYYY-MM-DD HH24:MI') AS start, status FROM blocks
      WHERE user_id = ${userId} AND status IN ('done', 'missed') AND start_at > ${toSqlTimestamp(today - 60 * DAY)}
    `,
    db`
      SELECT count(*)::int AS n FROM tasks
      WHERE user_id = ${userId} AND done_at IS NOT NULL AND done_at > now() - interval '7 days'
    `,
    db`
      SELECT DISTINCT to_char(date_trunc('day', start_at), 'YYYY-MM-DD') AS day FROM blocks
      WHERE user_id = ${userId} AND status = 'done' AND start_at > ${toSqlTimestamp(today - 400 * DAY)} AND start_at < ${tomorrow}
    `,
    db`
      SELECT t.title, t.subject, SUM(EXTRACT(EPOCH FROM b.end_at - b.start_at) / 60)::int AS minutes
      FROM blocks b JOIN tasks t ON t.id = b.task_id
      WHERE b.user_id = ${userId} AND b.status = 'done' AND b.start_at >= ${from14} AND b.start_at < ${tomorrow}
      GROUP BY t.id
    `,
  ]);

  // Daily minutes, with zero days filled in.
  const byDay = new Map(dailyRows.map((r) => [ts(r.day), r.minutes as number]));
  const days = Array.from({ length: 14 }, (_, i) => {
    const day = today - (13 - i) * DAY;
    return { day, minutes: byDay.get(day) ?? 0 };
  });
  const weekMinutes = days.slice(7).reduce((n, d) => n + d.minutes, 0);
  const prevWeekMinutes = days.slice(0, 7).reduce((n, d) => n + d.minutes, 0);

  const done = sessionRows.find((r) => r.status === "done")?.n ?? 0;
  const missed = sessionRows.find((r) => r.status === "missed")?.n ?? 0;

  // Streak: count back from today; if nothing is finished yet today, count back from yesterday.
  const studied = new Set(streakRows.map((r) => parseLocal(`${r.day}T00:00`)));
  let streak = 0;
  let cursor = studied.has(today) ? today : today - DAY;
  while (studied.has(cursor)) {
    streak++;
    cursor -= DAY;
  }

  const focus = learnFocus(historyRows.map((r) => ({ start: ts(r.start), status: r.status })), 1);
  const periods = (["morning", "afternoon", "evening"] as Period[]).map((p) => ({
    period: p,
    done: focus.rates[p]?.done ?? 0,
    total: focus.rates[p]?.total ?? 0,
  }));
  // Only call a "best" time once there's enough history to mean something (same bar as the planner uses).
  const bestPeriod = learnFocus(historyRows.map((r) => ({ start: ts(r.start), status: r.status }))).period;

  // Minutes per class.
  const colors = await getClassColors(userId, commitments);
  const subjects = Object.keys(colors);
  const perClass = new Map<string | null, number>();
  for (const r of classRows) {
    const s = taskSubject(r.title, r.subject, subjects);
    perClass.set(s, (perClass.get(s) ?? 0) + (r.minutes as number));
  }
  const classes = [...perClass.entries()]
    .map(([subject, minutes]) => ({ subject, minutes, color: subject ? (colors[subject] ?? null) : null }))
    .sort((a, b) => b.minutes - a.minutes);

  return {
    now,
    days,
    weekMinutes,
    prevWeekMinutes,
    done,
    missed,
    streak,
    finishedAssignments: finishedRows[0]?.n ?? 0,
    periods,
    bestPeriod,
    classes,
  };
}
