"use client";

import { createContext, startTransition, useActionState, useCallback, useContext, useEffect, useState } from "react";
import { finishFocus } from "@/app/actions/planner";

// A focus timer for study sessions. Its state lives in localStorage so it
// survives a refresh or leaving the page; finishing logs the real minutes.

type Focus = {
  taskId: string;
  title: string;
  plannedMin: number;
  elapsedMs: number; // time banked before the current run
  runningSince: number | null; // Date.now() when it was last resumed; null = paused
};

const KEY = "selfwind-focus";

function load(): Focus | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const f = JSON.parse(raw) as Focus;
    return typeof f.taskId === "string" && typeof f.plannedMin === "number" ? f : null;
  } catch {
    return null;
  }
}
function save(f: Focus | null) {
  try {
    if (f) localStorage.setItem(KEY, JSON.stringify(f));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode etc.: the timer still works, it just won't survive a refresh */
  }
}

const elapsed = (f: Focus, now: number) => f.elapsedMs + (f.runningSince ? now - f.runningSince : 0);

const fmt = (ms: number) => {
  const s = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};

type StartArgs = { taskId: string; title: string; plannedMin: number };
const FocusContext = createContext<{ start: (a: StartArgs) => void; activeTaskId: string | null }>({
  start: () => {},
  activeTaskId: null,
});

export function useFocus() {
  return useContext(FocusContext);
}

export default function FocusProvider({ children }: { children: React.ReactNode }) {
  const [focus, setFocus] = useState<Focus | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [state, finish, saving] = useActionState(finishFocus, undefined);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => setFocus(load()), []);

  const update = useCallback((f: Focus | null) => {
    setFocus(f);
    save(f);
  }, []);

  // Tick once a second while running, and show the countdown in the tab title.
  useEffect(() => {
    if (!focus?.runningSince) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [focus?.runningSince]);

  const ms = focus ? elapsed(focus, now) : 0;
  const leftMs = focus ? focus.plannedMin * 60000 - ms : 0;
  const timeUp = Boolean(focus) && leftMs <= 0;

  useEffect(() => {
    if (!focus) return;
    const base = document.title.replace(/^(⏰ |▶ |⏸ )?\d+:\d{2}(:\d{2})? · /, "");
    document.title = `${timeUp ? "⏰ " : focus.runningSince ? "▶ " : "⏸ "}${fmt(leftMs)} · ${base}`;
    return () => {
      document.title = base;
    };
  }, [focus, leftMs, timeUp]);

  // After logging: clear the timer and say what was saved.
  useEffect(() => {
    if (state?.ok) {
      update(null);
      setMessage(state.ok);
      const id = setTimeout(() => setMessage(null), 5000);
      return () => clearTimeout(id);
    }
    if (state?.error) setMessage(state.error);
  }, [state, update]);

  const start = useCallback(
    (a: StartArgs) => {
      if (focus && focus.taskId !== a.taskId && elapsed(focus, Date.now()) > 60000) {
        if (!confirm(`You're focusing on “${focus.title}”. Stop that timer without logging it and start this one?`)) return;
      }
      setMessage(null);
      setNow(Date.now());
      update({ ...a, elapsedMs: 0, runningSince: Date.now() });
    },
    [focus, update],
  );

  const pause = () => focus && update({ ...focus, elapsedMs: elapsed(focus, Date.now()), runningSince: null });
  const resume = () => focus && update({ ...focus, runningSince: Date.now() });
  const stop = () => {
    if (focus && elapsed(focus, Date.now()) > 60000 && !confirm("Stop without logging this focus time?")) return;
    update(null);
  };
  const done = () => {
    if (!focus) return;
    const fd = new FormData();
    fd.set("id", focus.taskId);
    fd.set("minutes", String(Math.max(1, Math.round(elapsed(focus, Date.now()) / 60000))));
    startTransition(() => finish(fd));
  };

  const pct = focus ? Math.min(100, (ms / (focus.plannedMin * 60000)) * 100) : 0;

  return (
    <FocusContext.Provider value={{ start, activeTaskId: focus?.taskId ?? null }}>
      {children}
      {(focus || message) && (
        <div className={`focus-bar${timeUp ? " time-up" : ""}`} role="region" aria-label="Focus timer">
          {focus ? (
            <>
              <div className="focus-progress" style={{ width: `${pct}%` }} aria-hidden="true" />
              <div className="focus-info">
                <span className="focus-label">{timeUp ? "Time's up!" : focus.runningSince ? "Focusing on" : "Paused"}</span>
                <strong className="focus-title">{focus.title}</strong>
              </div>
              <div className="focus-clock" aria-live="off">
                {timeUp ? `+${fmt(-leftMs)}` : fmt(leftMs)}
                <small>{timeUp ? "over" : `of ${focus.plannedMin} min`}</small>
              </div>
              <div className="focus-actions">
                {focus.runningSince ? (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={pause}>
                    Pause
                  </button>
                ) : (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={resume}>
                    Resume
                  </button>
                )}
                <button type="button" className="btn btn-sm btn-primary" onClick={done} disabled={saving}>
                  {saving ? "Saving…" : `Finish · log ${Math.max(1, Math.round(ms / 60000))} min`}
                </button>
                <button type="button" className="btn btn-sm btn-text" onClick={stop} aria-label="Stop without logging">
                  ✕
                </button>
              </div>
            </>
          ) : (
            <p className="focus-message" role="status">
              {message}
            </p>
          )}
        </div>
      )}
    </FocusContext.Provider>
  );
}

/** "Start focus" button for a study session; works from server-rendered lists too. */
export function StartFocusButton({
  taskId,
  title,
  plannedMin,
  className,
  onStarted,
}: StartArgs & { className?: string; onStarted?: () => void }) {
  const { start, activeTaskId } = useFocus();
  const active = activeTaskId === taskId;
  return (
    <button
      type="button"
      className={className ?? "btn btn-sm btn-ghost"}
      onClick={() => {
        start({ taskId, title, plannedMin });
        onStarted?.();
      }}
      disabled={active}
    >
      {active ? "Focusing…" : "▶ Start focus"}
    </button>
  );
}
