// Synced from md2-slides by scripts/sync-upstream.mjs. Do not edit here.
// TaskFlow addition: what the TaskFlow doc editor hands the md2slides studio, and the studio
// controls TaskFlow adds (the Markdown / On slides switch and text editing on the slides).
import { createContext, useContext, useEffect, useState } from "react";
import type { Block } from "../engine/types";
import { blockRange } from "../domain/source/blocks";
import { Icon } from "../components/common/icon";
import { cn } from "../lib/utils";
import { useEditor } from "../stores/editor";
import { useWorkspace } from "../stores/workspace";

/** Edit the Markdown beside the slides, or edit on the slides themselves. */
export type EditMode = "markdown" | "slides";

export interface StudioHost {
  editMode: EditMode;
  setEditMode: (mode: EditMode) => void;
}

const HostContext = createContext<StudioHost>({ editMode: "markdown", setEditMode: () => undefined });

export const StudioHostProvider = HostContext.Provider;
export const useStudioHost = () => useContext(HostContext);

const MODES: { id: EditMode; icon: string; label: string; tip: string }[] = [
  { id: "markdown", icon: "code", label: "Markdown", tip: "Edit the Markdown beside the slides" },
  { id: "slides", icon: "cursor-click", label: "On slides", tip: "Edit on the slides: click any title or block" },
];

/** First control in the toolbar. */
export function HostToolbarStart() {
  const { editMode, setEditMode } = useStudioHost();
  return (
    <div className="mr-1 flex rounded-lg bg-zinc-900/60 p-0.5" role="radiogroup" aria-label="Edit mode">
      {MODES.map((m) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          aria-checked={editMode === m.id}
          title={m.tip}
          onClick={() => setEditMode(m.id)}
          className={cn("flex h-7 items-center gap-1.5 rounded-md px-2 text-xs whitespace-nowrap", editMode === m.id ? "bg-blue-600 text-white" : "text-zinc-400 hover:text-zinc-100")}
        >
          <Icon name={m.icon} />
          <span>{m.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Replace lines `start..end` of the open deck. */
function replaceLines(start: number, end: number, text: string) {
  useWorkspace.getState().updateSource((src) => {
    const lines = src.split("\n");
    lines.splice(start, end - start + 1, ...text.split("\n"));
    return lines.join("\n");
  });
}

/**
 * The picked block's Markdown, editable in place: shown at the top of the block dialog, so a
 * block can be rewritten and restyled from the slide without opening the Markdown.
 */
export function HostBlockText({ block }: { block: Block }) {
  const src = useWorkspace((s) => s.files[s.activeKey] ?? "");
  const [range] = useState(() => blockRange(src, block));
  const [text, setText] = useState(range.text);
  const [end, setEnd] = useState(range.end);
  return (
    <label className="flex flex-col gap-1.5 text-xs text-zinc-400">
      Content
      <textarea
        value={text}
        spellCheck
        rows={Math.min(12, Math.max(2, text.split("\n").length + 1))}
        onChange={(e) => {
          const next = e.target.value;
          replaceLines(range.start, end, next);
          setText(next);
          setEnd(range.start + next.split("\n").length - 1);
        }}
        className="resize-y rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-2 font-mono text-[13px] leading-relaxed text-zinc-100 outline-none focus:border-blue-500"
      />
    </label>
  );
}

/**
 * In "On slides" mode a click on a slide title opens this: the title's line, edited in place.
 * (In Markdown mode the same click moves the Markdown caret to the title instead.)
 */
export function HostTitleEditor() {
  const { editMode } = useStudioHost();
  const jump = useEditor((s) => s.jump);
  const [target, setTarget] = useState<{ line: number; text: string } | null>(null);
  useEffect(() => {
    if (editMode !== "slides" || !jump || useEditor.getState().pick) return;
    const lines = (useWorkspace.getState().files[useWorkspace.getState().activeKey] ?? "").split("\n");
    const text = lines[jump.line] ?? "";
    // Only headings and kickers; blocks open the block dialog.
    if (/^\s*(#{1,6}\s|\^\s)/.test(text)) setTarget({ line: jump.line, text });
  }, [jump, editMode]);
  if (!target) return null;
  const prefix = target.text.match(/^\s*(#{1,6}|\^)\s+/)?.[0] ?? "";
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && setTarget(null)}>
      <form
        className="flex w-[min(92vw,520px)] flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-4 shadow-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          setTarget(null);
        }}
      >
        <span className="text-[13px] font-medium text-zinc-200">{prefix.trim() === "^" ? "Kicker" : "Title"}</span>
        <input
          autoFocus
          defaultValue={target.text.slice(prefix.length)}
          aria-label="Title"
          onChange={(e) => replaceLines(target.line, target.line, prefix + e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setTarget(null)}
          className="h-9 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 text-sm text-zinc-100 outline-none focus:border-blue-500"
        />
        <div className="flex justify-end">
          <button type="submit" className="h-8 rounded-md bg-zinc-50 px-3 text-[13px] font-semibold text-zinc-950 hover:bg-zinc-200">
            Done
          </button>
        </div>
      </form>
    </div>
  );
}
