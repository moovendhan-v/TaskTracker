import { useEffect, useState, type RefObject } from 'react';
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
  /** Start presenting from the first slide once the studio has loaded; onPresented clears it. */
  presentPending: boolean;
  onPresented: () => void;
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
export default function DocSlideStudio({ presentPending, onPresented, onShare, onOpenInMd2Slides, ...props }: DocSlideStudioProps) {
  const [studio, setStudio] = useState<SlideStudioHandle | null>(null);
  const [editMode, setEditMode] = useState<EditMode>(readMode);
  // Presents once the studio has loaded. Not from onReady itself: in development StrictMode
  // unmounts the new studio once, which stops presenting.
  useEffect(() => {
    if (!studio || !presentPending) return;
    studio.present(0);
    onPresented();
  }, [studio, presentPending, onPresented]);

  return (
    <SlideStudio
      {...props}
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
      onReady={setStudio}
      onShare={() => onShare()}
      onExport={(format) => {
        if (format !== 'md2slides') return false;
        onOpenInMd2Slides();
        return true;
      }}
    />
  );
}
