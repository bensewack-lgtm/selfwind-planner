"use client";

import { useEffect, useRef, useState } from "react";
import { ManualAdd } from "@/components/PlannerForms";
import QuickAdd from "@/components/QuickAdd";

/** The "+ Create" button and the window it opens: type it, upload it, or fill in a form. */
export default function CreateDialog({
  defaultDue,
  defaultDate,
  openOnLoad = false,
}: {
  defaultDue: string;
  defaultDate: string;
  openOnLoad?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<"type" | "form">("type");

  useEffect(() => {
    if (openOnLoad) ref.current?.showModal();
  }, [openOnLoad]);

  return (
    <>
      <button type="button" className="btn btn-primary create-btn" onClick={() => ref.current?.showModal()}>
        <span aria-hidden="true" className="create-plus">
          +
        </span>
        Create
      </button>
      <dialog
        ref={ref}
        className="create-dialog"
        aria-labelledby="create-title"
        onClick={(e) => {
          // Clicking the dimmed backdrop closes it.
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="create-head">
          <h2 id="create-title">Add to your calendar</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={() => ref.current?.close()}>
            ×
          </button>
        </div>
        <div className="create-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "type"} className={tab === "type" ? "on" : ""} onClick={() => setTab("type")}>
            Just type it or upload
          </button>
          <button type="button" role="tab" aria-selected={tab === "form"} className={tab === "form" ? "on" : ""} onClick={() => setTab("form")}>
            Fill in the details
          </button>
        </div>
        <div className="create-body">
          {/* Both stay mounted so switching tabs doesn't lose what was typed. */}
          <div hidden={tab !== "type"}>
            <QuickAdd />
          </div>
          <div hidden={tab !== "form"}>
            <ManualAdd defaultDue={defaultDue} defaultDate={defaultDate} />
          </div>
        </div>
      </dialog>
    </>
  );
}
