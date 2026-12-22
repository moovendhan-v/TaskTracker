import { useEffect, useRef, useState, type RefObject } from 'react';
import { SlideStudio, type EditMode, type SlideStudioHandle } from '@cybertechmind/md2slides-react';
import '@cybertechmind/md2slides-react/styles.css';

const MODE_KEY = 'taskflow:slides-edit-mode';

export interface DocSlideStudioProps {
  value: string;
  onChange: (next: string) => void;
  readOnly: boolean;
  title: string;
  /** The studio's Markdown textarea while it has focus, so live edits keep your caret. */
  sourceRef: RefObject<HTMLTextAreaElement | null>;
  /** Changes (a counter) to start presenting from the first slide. */
  presentRequest: number;
  onShare: () => void;
  onOpenInMd2Slides: () => void;
}

function readMode(): EditMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'slides' ? 'slides' : 'markdown';
  } catch {
    return 'markdown';
  }
}

/**
 * A doc as slides, in md2slides' studio (@cybertechmind/md2slides-react). It follows TaskFlow's theme and
 * colours; Share and "More on md2slides" use TaskFlow's md2slides link. Loaded only when a doc
 * is opened as slides.
 */
export default function DocSlideStudio({ presentRequest, onShare, onOpenInMd2Slides, ...props }: DocSlideStudioProps) {
  const studio = useRef<SlideStudioHandle | null>(null);
  const [editMode, setEditMode] = useState<EditMode>(readMode);
  // A request made before the engine has loaded waits for the studio.
  const pending = useRef(presentRequest);
  useEffect(() => {
    if (!presentRequest) return;
    if (studio.current) studio.current.present(0);
    else pending.current = presentRequest;
  }, [presentRequest]);

  return (
    <SlideStudio
      {...props}
      ref={studio}
      toaster={false}
      editMode={editMode}
      onEditModeChange={(mode) => {
        setEditMode(mode);
        try {
          localStorage.setItem(MODE_KEY, mode);
        } catch {
          // Storage blocked: the choice lasts until the page closes.
        }
      }}
      onReady={(handle) => {
        studio.current = handle;
        if (pending.current) handle.present(0);
        pending.current = 0;
      }}
      onShare={() => onShare()}
      onExport={(format) => {
        if (format !== 'md2slides') return false;
        onOpenInMd2Slides();
        return true;
      }}
    />
  );
}
