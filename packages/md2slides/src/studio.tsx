import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { DeckProvider, useDeck } from "./upstream/app-shell/deck-context";
import { StudioHostProvider, type EditMode } from "./upstream/app-shell/host";
import { ServicesProvider } from "./upstream/app-shell/services";
import { SlideView } from "./upstream/components/slide/slide-view";
import { TooltipProvider } from "./upstream/components/ui/tooltip";
import { EngineProvider } from "./upstream/engine/provider";
import { EditorView } from "./upstream/features/editor/editor-view";
import { NewSlideDialog } from "./upstream/features/editor/new-slide-dialog";
import { Presenter } from "./upstream/features/present/presenter";
import { PrintRoot } from "./upstream/features/present/print-root";
import { useDeckActions } from "./upstream/hooks/use-deck-actions";
import { usePresenterKeys } from "./upstream/hooks/use-presenter-keys";
import { useEditor } from "./upstream/stores/editor";
import { usePresent } from "./upstream/stores/present";
import { useUi } from "./upstream/stores/ui";
import { useWorkspace } from "./upstream/stores/workspace";
import { ExportDialog, type ExportActions } from "./export-dialog";

/** The studio edits one deck at a time; this is its key in md2slides' workspace store. */
const DECK_KEY = "taskflow::deck.md";
const MODE_KEY = "taskflow:slides-edit-mode";

export interface SlideStudioProps {
  /** The doc's Markdown: the deck. */
  value: string;
  /** Your edits to the deck (shared live by the caller). */
  onChange: (next: string) => void;
  /** Viewers see the slides and can present, but not edit. */
  readOnly?: boolean;
  /** Share the deck: TaskFlow's md2slides link. */
  onShare: () => void;
  /** Open the deck on md2slides (HTML, PDF and PowerPoint export live there). */
  onOpenInMd2Slides: () => void;
  /** Deck title for downloads. */
  title: string;
  /**
   * Set to the studio's Markdown textarea while it has focus, so the caller can keep the caret in
   * place when someone else edits (as it does for its own textarea).
   */
  sourceRef?: RefObject<HTMLTextAreaElement | null>;
  /** Change it (e.g. a counter) to start presenting from the first slide. */
  presentRequest?: number;
}

function readMode(): EditMode {
  try {
    return localStorage.getItem(MODE_KEY) === "slides" ? "slides" : "markdown";
  } catch {
    return "markdown";
  }
}

/** Loads md2slides' engine (WebAssembly) and shares it with everything below. */
function Shell({ children }: { children: ReactNode }) {
  return (
    <EngineProvider
      fallback={
        <div className="grid h-full place-items-center text-sm text-zinc-500" role="status">
          Loading slides…
        </div>
      }
    >
      <ServicesProvider>
        <TooltipProvider delayDuration={300}>
          <DeckProvider>{children}</DeckProvider>
        </TooltipProvider>
      </ServicesProvider>
    </EngineProvider>
  );
}

/**
 * Keeps md2slides' store and the doc in step: the doc's text (yours and other people's edits)
 * goes into the store, and edits made in the studio come back out through `onChange`.
 */
function useDeckBridge(value: string, onChange: (next: string) => void, readOnly: boolean) {
  const latest = useRef(value);
  const change = useRef(onChange);
  change.current = onChange;

  // Before the first render, so the studio never shows an empty deck.
  useState(() => {
    latest.current = value;
    useWorkspace.setState({ files: { [DECK_KEY]: value }, orig: { [DECK_KEY]: value }, activeKey: DECK_KEY });
    useEditor.getState().set({ curLine: 0, caret: 0, pick: null, jump: null, insertOpen: false, syntaxOpen: false });
    useUi.getState().set({ view: "editor", modal: null, pane: "editor", previewMode: "all", printing: false });
    return null;
  });

  useLayoutEffect(() => {
    if (useWorkspace.getState().files[DECK_KEY] === value) return;
    latest.current = value;
    useWorkspace.setState((s) => ({ files: { ...s.files, [DECK_KEY]: value } }));
  }, [value]);

  useEffect(
    () =>
      useWorkspace.subscribe((s, prev) => {
        const next = s.files[DECK_KEY];
        if (next === undefined || next === prev.files[DECK_KEY] || next === latest.current) return;
        if (readOnly) {
          // A viewer's studio never writes: put the doc's text back.
          useWorkspace.setState((st) => ({ files: { ...st.files, [DECK_KEY]: latest.current } }));
          return;
        }
        latest.current = next;
        change.current(next);
      }),
    [readOnly],
  );
}

/** Size md2slides' layout to the space it is given (it switches to one pane when narrow). */
function useWidth(ref: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => {
      const width = el.clientWidth;
      if (width) useUi.getState().set({ width, customOpen: useUi.getState().customOpen && width >= 1180 });
    };
    apply();
    const observer = new ResizeObserver(() => useUi.getState().set({ width: el.clientWidth }));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
}

/** Share and Export in md2slides' toolbar open TaskFlow's own share and export. */
function useHostModals(onShare: () => void, setExportOpen: (open: boolean) => void) {
  const modal = useUi((s) => s.modal);
  useEffect(() => {
    if (modal === "share") {
      useUi.getState().closeModal();
      onShare();
    } else if (modal === "export") {
      useUi.getState().closeModal();
      setExportOpen(true);
    }
  }, [modal, onShare, setExportOpen]);
}

/**
 * The keys md2slides' own app shell handles: the presenter's (arrows, Esc, pen, laser…),
 * ⌘/Ctrl+Enter to present from the current slide, and Esc to close the studio's pickers.
 */
function useStudioKeys() {
  const { deck, current } = useDeck();
  usePresenterKeys();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        if (deck.slides.length) usePresent.getState().start(current);
      } else if (e.key === "Escape" && !useUi.getState().modal) {
        useEditor.getState().set({ pick: null, insertOpen: false, syntaxOpen: false, transitionPick: null });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deck, current]);
}

/** Print the deck (one slide per page), which is also how "Save as PDF" works. */
function usePrint() {
  const printing = useUi((s) => s.printing);
  useEffect(() => {
    if (!printing) return;
    const done = () => useUi.getState().set({ printing: false });
    window.addEventListener("afterprint", done, { once: true });
    // Let the print root mount and its images load first.
    const timer = setTimeout(() => window.print(), 400);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("afterprint", done);
    };
  }, [printing]);
  return printing;
}

function download(title: string, src: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([src], { type: "text/markdown" }));
  a.download = `${title.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "deck"}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Viewers: every slide, with Present. */
function ReadOnlySlides() {
  const { deck, look } = useDeck();
  const actions = useDeckActions();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-zinc-800 px-3">
        <span className="font-mono text-xs text-zinc-500">{deck.slides.length} slides · view only</span>
        <div className="flex-1" />
        <button type="button" onClick={() => actions.present(0)} className="flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-[13px] font-semibold text-white hover:bg-blue-500">
          <i className="ph ph-play" aria-hidden /> Present
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        <div className="mx-auto flex max-w-4xl flex-col gap-6">
          {deck.slides.map((slide, i) => (
            <SlideView key={i} slide={slide} index={i} total={deck.slides.length} look={look} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Studio({ readOnly, onShare, onOpenInMd2Slides, title, sourceRef, presentRequest = 0 }: Omit<SlideStudioProps, "value" | "onChange">) {
  const root = useRef<HTMLDivElement>(null);
  const [editMode, setMode] = useState<EditMode>(readMode);
  const [exportOpen, setExportOpen] = useState(false);
  const presenting = usePresent((s) => s.active);
  const printing = usePrint();
  useWidth(root);
  useStudioKeys();
  useHostModals(onShare, setExportOpen);
  useEffect(() => () => usePresent.getState().stop(), []);
  useEffect(() => {
    if (presentRequest) usePresent.getState().start(0);
  }, [presentRequest]);

  const setEditMode = (mode: EditMode) => {
    setMode(mode);
    useEditor.getState().set({ pick: null });
    try {
      localStorage.setItem(MODE_KEY, mode);
    } catch {
      // Storage blocked: the choice lasts until the page closes.
    }
  };

  const exportActions: ExportActions = {
    markdown: () => download(title, useWorkspace.getState().files[DECK_KEY] ?? ""),
    print: () => useUi.getState().set({ printing: true }),
    md2slides: onOpenInMd2Slides,
  };

  return (
    <div
      ref={root}
      className="m2s-studio dark relative flex h-full min-h-0 flex-col overflow-hidden bg-zinc-950 text-zinc-100"
      onFocus={(e) => {
        if (sourceRef && e.target instanceof HTMLTextAreaElement && e.target.hasAttribute("data-m2s-source")) sourceRef.current = e.target;
      }}
    >
      <StudioHostProvider value={{ editMode, setEditMode }}>
        {readOnly ? <ReadOnlySlides /> : <EditorView />}
        {!readOnly && <NewSlideDialog />}
        <ExportDialog open={exportOpen} onOpenChange={setExportOpen} actions={exportActions} />
        {presenting && <Presenter mode={{ notes: true, share: !readOnly }} />}
        {printing && <PrintRoot />}
      </StudioHostProvider>
    </div>
  );
}

/**
 * md2slides' studio, editing a TaskFlow doc as a deck: Markdown beside live slides (or editing
 * on the slides), the customizer, slide strip, layout gallery and presenter.
 */
export function SlideStudio({ value, onChange, readOnly = false, ...rest }: SlideStudioProps) {
  useDeckBridge(value, onChange, readOnly);
  return (
    <Shell>
      <Studio readOnly={readOnly} {...rest} />
    </Shell>
  );
}
