// Synced from md2-slides by scripts/sync-upstream.mjs. Do not edit here.
// TaskFlow override: the deck is the open TaskFlow doc, so there are no repositories to open
// files from. Saving as a template, community submission and download stay; PDF comes from print.
import { useMemo } from "react";
import { toast } from "sonner";
import type { TemplateRecord } from "../engine/types";
import { buildFrontMatter, stripFrontMatter } from "../domain/source/frontmatter";
import { useDeck } from "../app-shell/deck-context";
import { useContribute } from "../stores/contribute";
import { useUi } from "../stores/ui";
import { useWorkspace } from "../stores/workspace";
import { useSaveTemplate } from "./use-queries";

const LOOK_KEYS = ["theme", "mode", "accent", "bg", "glass", "font", "radius", "density"];

export function useFileActions() {
  const active = useDeck();
  const saveTemplate = useSaveTemplate();
  return useMemo(() => {
    const ui = useUi.getState;
    /** Replaces the open deck with a template (the doc keeps its history, so this can be undone). */
    const createFromTemplate = (t: Pick<TemplateRecord, "id" | "name" | "md" | "look">) => {
      const look = Object.fromEntries(Object.entries(t.look ?? {}).map(([k, v]) => [k === "palette" ? "theme" : k, v]));
      useWorkspace.getState().setSource(`${buildFrontMatter({ title: t.name, ...look })}\n${t.md}\n`);
      ui().set({ modal: null });
      toast(`Started from “${t.name}”`);
    };
    return {
      createFromTemplate,
      newDeck: () => createFromTemplate({ id: "untitled", name: "Untitled deck", look: {}, md: "^ Kicker\n# Untitled deck\nStart typing. Type / on an empty line to insert a block." }),
      saveAsTemplate: async () => {
        const m = active.deck.meta;
        const look: TemplateRecord["look"] = {};
        LOOK_KEYS.forEach((k) => m[k] != null && (look[k === "theme" ? "palette" : k] = k === "glass" ? m[k] === "true" : m[k]));
        const t: TemplateRecord = { id: `mine-${Date.now()}`, name: m.title || "My deck", cat: "Engineering", author: "You", md: stripFrontMatter(active.src), stars: 0, community: true, look };
        await saveTemplate.mutateAsync(t);
        toast("Saved to your templates in this browser");
      },
      submitToCommunity: () => {
        if (!active.src.trim()) return toast.error("The deck is empty");
        useContribute.getState().open({ name: active.deck.meta.title || "My deck", md: active.src });
      },
      download: () => {
        const blob = new Blob([active.src], { type: "text/markdown" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${(active.deck.meta.title || "deck").replace(/[^\w.-]+/g, "-")}.md`;
        a.click();
        URL.revokeObjectURL(a.href);
        ui().closeModal();
        toast(`Downloaded ${a.download}`);
      },
    };
  }, [active, saveTemplate]);
}
