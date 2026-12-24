import { lazy, Suspense, useState, type RefObject } from 'react';
import { PencilIcon, WorkflowIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

// The drawing code and the logos load only when a page has a diagram.
const Diagram = lazy(() => import('./arch-studio').then((m) => ({ default: m.ArchDiagram })));
const Editor = lazy(() => import('./arch-studio').then((m) => ({ default: m.ArchEditor })));

const loading = (
  <div className="grid h-full min-h-32 place-items-center text-sm text-muted-foreground" role="status">
    Loading diagram…
  </div>
);

/** An architecture diagram inside a page. */
export function DocArchDiagram({ code }: { code: string }) {
  return (
    <div className="not-prose overflow-hidden rounded-xl border bg-card/40 p-5">
      <Suspense fallback={loading}>
        <Diagram code={code} />
      </Suspense>
    </div>
  );
}

interface DocArchEditorProps {
  value: string;
  onChange: (code: string) => void;
  readOnly: boolean;
  /** The text box while it has focus, so live edits keep your caret. */
  sourceRef?: RefObject<HTMLTextAreaElement | null>;
}

/** The diagram's text beside the diagram, filling its container. */
export function DocArchEditor(props: DocArchEditorProps) {
  return (
    <Suspense fallback={loading}>
      <Editor {...props} />
    </Suspense>
  );
}

/** The diagram as a block of the visual editor: drawn, with its text a click away. */
export function ArchBlock({ code, canEdit, onChange }: { code: string; canEdit: boolean; onChange: (code: string) => void }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <WorkflowIcon className="size-3.5" aria-hidden />
        <span className="flex-1">Architecture diagram</span>
        {canEdit ? (
          <Button variant="ghost" size="sm" className="h-6 gap-1 px-2 text-xs" aria-pressed={editing} onClick={() => setEditing(!editing)}>
            <PencilIcon className="size-3" /> {editing ? 'Done' : 'Edit diagram'}
          </Button>
        ) : null}
      </div>
      {editing && canEdit ? (
        <div className="h-[28rem] overflow-hidden rounded-xl border">
          <DocArchEditor value={code} onChange={onChange} readOnly={false} />
        </div>
      ) : (
        <DocArchDiagram code={code} />
      )}
    </div>
  );
}
