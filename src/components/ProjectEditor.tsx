"use client";

import { useEffect, useRef, useState } from "react";
import { saveProject } from "@/app/actions/projects";

export function ProjectEditor({ id, initialTitle, initialNotes }: { id: string; initialTitle: string; initialNotes: string }) {
  const [title, setTitle] = useState(initialTitle);
  const [notes, setNotes] = useState(initialNotes);
  const [state, setState] = useState<"saved" | "saving" | "error">("saved");
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!title.trim()) return;
    setState("saving");
    const t = setTimeout(async () => {
      const res = await saveProject({ id, title, notes });
      setState(res.ok ? "saved" : "error");
    }, 800);
    return () => clearTimeout(t);
  }, [id, title, notes]);

  return (
    <div className="card space-y-4 p-5">
      <div className="flex items-center justify-between">
        <label className="label !mb-0" htmlFor="title">Project name</label>
        <span className={`text-xs ${state === "error" ? "text-red-300" : "text-zinc-500"}`}>
          {state === "saving" ? "Saving…" : state === "error" ? "Save failed. Retrying on next edit" : "Saved"}
        </span>
      </div>
      <input id="title" className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      <div>
        <label className="label" htmlFor="notes">Script / notes</label>
        <textarea id="notes" rows={10} className="input" value={notes} maxLength={10000} onChange={(e) => setNotes(e.target.value)}
          placeholder="Draft your script or jot down ideas. Changes save automatically." />
      </div>
    </div>
  );
}
