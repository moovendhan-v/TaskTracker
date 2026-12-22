import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./upstream/components/ui/dialog";
import { Icon } from "./upstream/components/common/icon";

export interface ExportActions {
  markdown: () => void;
  print: () => void;
  md2slides: () => void;
}

const OPTIONS: { id: keyof ExportActions; icon: string; label: string; description: string }[] = [
  { id: "print", icon: "file-pdf", label: "PDF", description: "Print one slide per page. Pick “Save as PDF” as the printer." },
  { id: "markdown", icon: "file-md", label: "Markdown", description: "The deck’s .md source, to keep or edit elsewhere." },
  { id: "md2slides", icon: "arrow-square-out", label: "More on md2slides", description: "Open the deck on md2slides for an offline HTML presenter or PowerPoint." },
];

/** TaskFlow's export for a deck (files are made in your browser). */
export function ExportDialog({ open, onOpenChange, actions }: { open: boolean; onOpenChange: (open: boolean) => void; actions: ExportActions }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-zinc-800 bg-zinc-950 text-zinc-100 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Export</DialogTitle>
          <DialogDescription>Files are made in your browser.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => {
                onOpenChange(false);
                actions[o.id]();
              }}
              className="flex items-start gap-3 rounded-lg border border-zinc-800 p-3 text-left hover:border-zinc-600 hover:bg-zinc-900"
            >
              <Icon name={o.icon} className="mt-0.5 text-xl text-zinc-200" />
              <span className="flex flex-col gap-0.5">
                <span className="text-[13px] font-medium">{o.label}</span>
                <span className="text-xs text-zinc-400">{o.description}</span>
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
