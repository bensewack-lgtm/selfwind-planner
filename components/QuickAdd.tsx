"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { confirmQuickAdd, previewQuickAdd, previewUpload, type QuickAddState } from "@/app/actions/planner";
import { describeWhen, MAX_INPUT_CHARS, type QuickItem } from "@/lib/quick-add";
import { formatDuration } from "@/lib/time";

const EXAMPLES = [
  "Dentist Thursday at 3pm, then my history essay is due Friday night",
  "BIOL midterm next Wednesday at 10am, it's a big one",
  "I work at the campus café every Tuesday and Thursday 5 to 9",
  "Mom's birthday Saturday, and a basketball game Sunday at 7 in the rec center",
  "No bio lecture tomorrow, it's canceled",
];

const KIND_LABEL: Record<QuickItem["kind"], string> = {
  event: "Event",
  task: "Assignment",
  commitment: "Every week",
  cancel: "Cancel",
};

const MAX_PDF_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_EDGE = 1600; // px: plenty for the AI to read a syllabus, small enough to upload fast

/** Shrink a photo in the browser (phone photos can be 5-10 MB) and re-encode it as JPEG. */
async function shrinkImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.fillStyle = "#fff"; // transparent PNGs become white, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
}

type Preview = Extract<NonNullable<QuickAddState>, { stage: "preview" }> & { from: "text" | "file" };

export default function QuickAdd() {
  const [textState, readText, readingText] = useActionState(previewQuickAdd, undefined);
  const [fileState, readFile, readingFile] = useActionState(previewUpload, undefined);
  const [confirmState, confirm, saving] = useActionState(confirmQuickAdd, undefined);
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [kept, setKept] = useState<QuickItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const reading = readingText || readingFile;

  // A result came back from reading text or a file: show its preview or its error.
  useEffect(() => {
    if (textState?.stage === "preview") {
      setPreview({ ...textState, from: "text" });
      setKept(textState.items);
    } else if (textState?.stage === "error") setError(textState.error);
  }, [textState]);
  useEffect(() => {
    if (fileState?.stage === "preview") {
      setPreview({ ...fileState, from: "file" });
      setKept(fileState.items);
    } else if (fileState?.stage === "error") setError(fileState.error);
  }, [fileState]);

  // Saved: clear everything and say what happened.
  useEffect(() => {
    if (confirmState?.stage === "saved") {
      setSaved(confirmState.message);
      setPreview(null);
      setText("");
      setFileName(null);
    }
  }, [confirmState]);

  async function onFileChosen(file: File | undefined) {
    if (!file) return;
    setError(null);
    setSaved(null);
    if (file.type === "application/pdf") {
      if (file.size > MAX_PDF_BYTES) {
        setError("That PDF is over 4 MB. Try a screenshot of the schedule page instead.");
        return;
      }
    } else if (!file.type.startsWith("image/")) {
      setError("Upload a photo or a PDF.");
      return;
    }
    let upload = file;
    if (file.type.startsWith("image/")) {
      try {
        upload = await shrinkImage(file);
      } catch {
        setError("Couldn't open that image. Try a JPG or PNG.");
        return;
      }
    }
    setFileName(file.name);
    const fd = new FormData();
    fd.set("file", upload);
    fd.set("note", text);
    startTransition(() => readFile(fd));
  }

  return (
    <section className="panel quick-add" aria-labelledby="quick-add-title">
      <div className="quick-add-head">
        <h2 id="quick-add-title" className="panel-title">
          Just type it
        </h2>
        <p className="muted small">
          Write what&apos;s going on the way you&apos;d text a friend, or upload a photo of your syllabus. Selfwind turns it into
          events, assignments and weekly plans.
        </p>
      </div>

      {!preview && (
        <form
          action={(fd) => {
            setError(null);
            setSaved(null);
            readText(fd);
          }}
          className="quick-add-form"
        >
          <textarea
            name="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
            }}
            placeholder="e.g. dentist thursday at 3, bio midterm next wednesday 10am, essay due friday night, I work tues and thurs 5-9"
            maxLength={MAX_INPUT_CHARS}
            rows={3}
            aria-label="Describe what you have going on"
            disabled={reading}
          />
          {!text && !reading && (
            <div className="examples" aria-label="Examples">
              {EXAMPLES.map((ex) => (
                <button key={ex} type="button" className="example" onClick={() => setText(ex)}>
                  {ex}
                </button>
              ))}
            </div>
          )}
          <div className="quick-add-actions">
            {error && !saved && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            {saved && (
              <p className="form-ok" role="status">
                {saved}
              </p>
            )}
            <input
              ref={fileInput}
              type="file"
              accept="image/*,application/pdf"
              className="visually-hidden"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                void onFileChosen(e.target.files?.[0]);
                e.target.value = ""; // allow choosing the same file again
              }}
            />
            <button
              type="button"
              className="btn btn-ghost upload-btn"
              disabled={reading}
              onClick={() => fileInput.current?.click()}
              title="Upload a syllabus, schedule, flyer or whiteboard photo (or a PDF)"
            >
              {readingFile ? (
                <>
                  <span className="spinner dark" aria-hidden="true" /> Reading {fileName ?? "your file"}…
                </>
              ) : (
                <>
                  <span aria-hidden="true">📎</span> Upload syllabus or photo
                </>
              )}
            </button>
            <button className="btn btn-primary" type="submit" disabled={reading || !text.trim()}>
              {readingText ? (
                <>
                  <span className="spinner" aria-hidden="true" /> Reading it…
                </>
              ) : (
                "Add to my calendar"
              )}
            </button>
          </div>
          {readingFile && <p className="hint">Reading a whole syllabus can take up to half a minute.</p>}
        </form>
      )}

      {preview && (
        <div className="quick-preview">
          <p className="small">
            <strong>
              {preview.from === "file" ? `Here's what I found in ${fileName ?? "your file"}.` : "Here's what I found."}
            </strong>{" "}
            Remove anything that&apos;s wrong, then add it.
            {preview.source === "basic" && (
              <span className="muted"> (Read with the basic reader. Simple phrasing like “dentist Thursday at 3” works best.)</span>
            )}
          </p>
          <ul className="preview-list">
            {kept.map((item, i) => (
              <li key={`${item.kind}-${item.title}-${i}`} className={`preview-card kind-${item.kind}`}>
                <span className="preview-kind">{KIND_LABEL[item.kind]}</span>
                <div className="preview-body">
                  <strong>{item.title}</strong>
                  <span>{describeWhen(item, preview.now)}</span>
                  {item.kind === "task" && (
                    <span className="muted">
                      About {formatDuration(item.estMin)} of work{item.priority === 3 ? " · high priority" : ""}. Selfwind
                      will schedule it.
                    </span>
                  )}
                  {item.kind === "event" && item.location && <span className="muted">{item.location}</span>}
                </div>
                <button
                  type="button"
                  className="preview-remove"
                  aria-label={`Remove ${item.title}`}
                  onClick={() => setKept(kept.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          {preview.problems.length > 0 && (
            <ul className="preview-problems">
              {preview.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {confirmState?.stage === "error" && (
            <p className="form-error" role="alert">
              {confirmState.error}
            </p>
          )}
          <form action={confirm} className="quick-add-actions">
            <input type="hidden" name="items" value={JSON.stringify(kept)} />
            <button type="button" className="btn btn-ghost" onClick={() => setPreview(null)} disabled={saving}>
              {preview.from === "file" ? "Back" : "Edit text"}
            </button>
            <button className="btn btn-primary" type="submit" disabled={saving || kept.length === 0}>
              {saving
                ? "Saving…"
                : kept.length === 0
                  ? "Nothing to add"
                  : kept.every((i) => i.kind === "cancel")
                    ? kept.length === 1
                      ? "Cancel it"
                      : `Cancel these ${kept.length}`
                    : kept.some((i) => i.kind === "cancel")
                      ? `Make these ${kept.length} changes`
                      : `Add ${kept.length} to my calendar`}
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
