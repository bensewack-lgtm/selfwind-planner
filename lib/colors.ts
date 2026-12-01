// Class colours: every class/commitment gets a colour by subject ("CHEM 110
// Lecture" and "Chem lab" are both CHEM), and assignments, study sessions and
// deadlines pick up their class's colour from the course name in their title.
// Pure functions, used on the server and in the calendars.

export type ColorKey = "blue" | "green" | "purple" | "amber" | "rose" | "slate" | "olive" | "brown";

/** bg = class block fill, soft = study session fill, border = accents, text = readable text on bg. */
export const PALETTE: Record<ColorKey, { label: string; bg: string; soft: string; border: string; text: string }> = {
  blue: { label: "Blue", bg: "#dce7f8", soft: "#f0f5fc", border: "#3b6fc4", text: "#1d3d70" },
  green: { label: "Green", bg: "#dcefdd", soft: "#f0f8f0", border: "#3f8f4a", text: "#1f4f29" },
  purple: { label: "Purple", bg: "#e9e5f4", soft: "#f5f3fa", border: "#7f72b8", text: "#3d3560" },
  amber: { label: "Amber", bg: "#fbe8cc", soft: "#fdf5ea", border: "#c9801f", text: "#673f0c" },
  rose: { label: "Rose", bg: "#f8dee7", soft: "#fcf1f5", border: "#c24e78", text: "#6c223f" },
  slate: { label: "Slate", bg: "#e2e7ed", soft: "#f2f4f7", border: "#66778b", text: "#2c3846" },
  olive: { label: "Olive", bg: "#efedcd", soft: "#f8f7e8", border: "#9b912a", text: "#4c460e" },
  brown: { label: "Brown", bg: "#eee2d6", soft: "#f8f2ec", border: "#956643", text: "#4d321e" },
};
export const COLOR_KEYS = Object.keys(PALETTE) as ColorKey[];
export const isColorKey = (k: unknown): k is ColorKey => typeof k === "string" && k in PALETTE;

/** Words that describe the kind of work, not the class, so they never pick a colour. */
const NOT_SUBJECTS = new Set([
  "study", "for", "the", "and", "read", "reading", "readings", "quiz", "exam", "final", "midterm", "test", "essay",
  "paper", "review", "problem", "set", "lab", "report", "draft", "project", "homework", "due", "presentation",
  "presentations", "assignment", "worksheet", "chapter", "notes", "prep", "finish", "start", "submit", "my",
]);

/**
 * The subject of a class or commitment title: the letters of its course code
 * ("BIOL 110 Lecture" -> "BIOL"), or its first word ("Chem lab" -> "CHEM",
 * "Work: campus café" -> "WORK").
 */
export function subjectOfClass(title: string): string | null {
  const code = /\b([A-Za-z]{2,5})\s*-?\s*\d{1,3}[A-Za-z]?\b/.exec(title);
  if (code) return code[1].toUpperCase();
  const first = title.split(/[^\p{L}]+/u).find((w) => w.length >= 2);
  return first ? first.toUpperCase() : null;
}

/** Which of the student's subjects an assignment title belongs to, if any ("Study for BIOL 110 quiz" -> "BIOL"). */
export function subjectOfTitle(title: string, subjects: readonly string[]): string | null {
  const words = title.split(/[^\p{L}]+/u).filter((w) => w.length >= 3 && !NOT_SUBJECTS.has(w.toLowerCase()));
  for (const w of words) {
    const word = w.toUpperCase();
    const hit = subjects.find((s) => s === word || (s.length >= 3 && (word.startsWith(s) || s.startsWith(word))));
    if (hit) return hit;
  }
  return null;
}

/** Subjects in the order the student added their classes, each with its colour (their pick, else the next free one). */
export function subjectColors(classTitles: readonly string[], overrides: Readonly<Record<string, string>>): Record<string, ColorKey> {
  const subjects: string[] = [];
  for (const t of classTitles) {
    const s = subjectOfClass(t);
    if (s && !subjects.includes(s)) subjects.push(s);
  }
  // Every subject has a default colour by position, so picking one class's
  // colour never reshuffles the others...
  const result: Record<string, ColorKey> = {};
  subjects.forEach((s, i) => (result[s] = COLOR_KEYS[i % COLOR_KEYS.length]));
  const picked = new Map<string, ColorKey>();
  for (const s of subjects) {
    const pick = overrides[s];
    if (isColorKey(pick)) {
      result[s] = pick;
      picked.set(s, pick);
    }
  }
  // ...except a class whose default the student gave to another class: it moves to an unused colour.
  const pickedColors = new Set(picked.values());
  for (const s of subjects) {
    if (picked.has(s) || !pickedColors.has(result[s])) continue;
    const inUse = new Set(Object.values(result));
    result[s] = COLOR_KEYS.find((k) => !inUse.has(k)) ?? result[s];
  }
  return result;
}

/** CSS custom properties for an item in a subject's colour (none = the default look). */
export function colorVars(color: ColorKey | null | undefined): Record<string, string> {
  if (!color) return {};
  const p = PALETTE[color];
  return { "--c-bg": p.bg, "--c-soft": p.soft, "--c-bd": p.border, "--c-tx": p.text };
}
