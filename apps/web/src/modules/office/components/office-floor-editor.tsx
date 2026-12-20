import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MAX_OFFICE_ZONE_NAME, OFFICE_HEIGHT, OFFICE_WIDTH, OFFICE_ZONE_KINDS, OFFICE_ZONES, validateOfficeZones, type OfficeZone, type OfficeZoneKind } from '@taskflow/shared-types';
import { PlusIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { notify } from '@/components/kit/notify';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { queryKeys } from '@/lib/query-keys';
import { officeApi } from '../api/office.api';

/** One tile, in pixels — smaller than the live floor so the whole plan fits the dialog. */
const TILE = 28;
const KIND_LABEL: Record<OfficeZoneKind, string> = { desks: 'Open desks', focus: 'Focus area', lounge: 'Lounge', meeting: 'Meeting room' };
const ZONE_STYLE: Record<OfficeZoneKind, string> = {
  desks: 'bg-sky-500/15 border-sky-500/40',
  focus: 'bg-violet-500/15 border-violet-500/40',
  lounge: 'bg-amber-500/15 border-amber-500/40',
  meeting: 'bg-emerald-500/15 border-emerald-500/50',
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const clone = (zones: readonly OfficeZone[]) => zones.map((zone) => ({ ...zone }));

/** A free id like "room-3" that isn't taken and matches the server's id rules. */
function nextId(zones: OfficeZone[]): string {
  const taken = new Set(zones.map((zone) => zone.id));
  for (let n = zones.length + 1; ; n++) if (!taken.has(`room-${n}`)) return `room-${n}`;
}

interface Drag {
  id: string;
  mode: 'move' | 'resize';
  // For move: the tile offset between the pointer and the room's top-left when the drag began.
  grabX: number;
  grabY: number;
}

/**
 * The visual floor-plan editor (admin only). Drag rooms to move them, drag the corner handle to
 * resize, add or delete rooms, and set each room's name and type. The server re-checks everything
 * on save; this shows the same checks live so Save is only offered for a valid floor.
 */
export function OfficeFloorEditor({ workspaceId, zones, onClose }: { workspaceId: string; zones: OfficeZone[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<OfficeZone[]>(() => clone(zones));
  const [selectedId, setSelectedId] = useState<string | null>(zones[0]?.id ?? null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);

  const error = validateOfficeZones(draft);
  const selected = draft.find((zone) => zone.id === selectedId) ?? null;

  const save = useMutation({
    mutationFn: () => officeApi.saveFloor(workspaceId, draft),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.workspace(workspaceId), 'office'] });
      notify.success('Office layout saved');
      onClose();
    },
    onError: (err) => notify.error(err),
  });

  // Drag and resize follow the pointer anywhere on the page until it's released.
  useEffect(() => {
    if (!drag) return;
    const tileAt = (event: PointerEvent): [number, number] => {
      const rect = boardRef.current!.getBoundingClientRect();
      return [Math.floor((event.clientX - rect.left) / TILE), Math.floor((event.clientY - rect.top) / TILE)];
    };
    const onMove = (event: PointerEvent) => {
      const [tx, ty] = tileAt(event);
      setDraft((list) =>
        list.map((zone) => {
          if (zone.id !== drag.id) return zone;
          if (drag.mode === 'move') {
            return { ...zone, x: clamp(tx - drag.grabX, 1, OFFICE_WIDTH - 1 - zone.w), y: clamp(ty - drag.grabY, 1, OFFICE_HEIGHT - 1 - zone.h) };
          }
          return { ...zone, w: clamp(tx - zone.x + 1, 1, OFFICE_WIDTH - 1 - zone.x), h: clamp(ty - zone.y + 1, 1, OFFICE_HEIGHT - 1 - zone.y) };
        }),
      );
    };
    const onUp = () => setDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [drag]);

  const startMove = (event: ReactPointerEvent, zone: OfficeZone) => {
    event.preventDefault();
    const rect = boardRef.current!.getBoundingClientRect();
    const tx = Math.floor((event.clientX - rect.left) / TILE);
    const ty = Math.floor((event.clientY - rect.top) / TILE);
    setSelectedId(zone.id);
    setDrag({ id: zone.id, mode: 'move', grabX: tx - zone.x, grabY: ty - zone.y });
  };

  const patch = (id: string, change: Partial<OfficeZone>) => setDraft((list) => list.map((zone) => (zone.id === id ? { ...zone, ...change } : zone)));

  const addRoom = () => {
    const id = nextId(draft);
    // Drop a small room at the first free-looking corner; the admin drags it from there.
    const fresh: OfficeZone = { id, kind: 'meeting', name: 'New room', x: 1, y: 1, w: 4, h: 3 };
    setDraft((list) => [...list, fresh]);
    setSelectedId(id);
  };

  const removeRoom = (id: string) => {
    setDraft((list) => list.filter((zone) => zone.id !== id));
    setSelectedId((current) => (current === id ? null : current));
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[min(96vw,1000px)]">
        <DialogHeader>
          <DialogTitle>Edit the office layout</DialogTitle>
          <DialogDescription>Drag a room to move it, drag its corner to resize. Everyone in this workspace sees this floor.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 lg:flex-row">
          <div className="min-w-0 overflow-auto">
            <div
              ref={boardRef}
              className="relative rounded-xl bg-muted/40"
              style={{
                width: OFFICE_WIDTH * TILE,
                height: OFFICE_HEIGHT * TILE,
                backgroundImage:
                  'linear-gradient(to right, color-mix(in oklab, var(--border) 60%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in oklab, var(--border) 60%, transparent) 1px, transparent 1px)',
                backgroundSize: `${TILE}px ${TILE}px`,
                touchAction: 'none',
              }}
            >
              <div aria-hidden className="pointer-events-none absolute inset-0 rounded-xl border-[5px] border-border" />
              {draft.map((zone) => (
                <div
                  key={zone.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${zone.name}, ${KIND_LABEL[zone.kind]}`}
                  onPointerDown={(event) => startMove(event, zone)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setSelectedId(zone.id);
                    }
                  }}
                  className={cn(
                    'absolute flex cursor-move touch-none items-start justify-between rounded-lg border-2 p-1 outline-none select-none',
                    ZONE_STYLE[zone.kind],
                    zone.id === selectedId && 'ring-2 ring-ring',
                  )}
                  style={{ left: zone.x * TILE, top: zone.y * TILE, width: zone.w * TILE, height: zone.h * TILE }}
                >
                  <span className="pointer-events-none max-w-full truncate text-[11px] font-medium text-foreground/80">{zone.name}</span>
                  <span
                    role="presentation"
                    onPointerDown={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setSelectedId(zone.id);
                      setDrag({ id: zone.id, mode: 'resize', grabX: 0, grabY: 0 });
                    }}
                    className="absolute right-0 bottom-0 size-3 cursor-se-resize rounded-tl border-t-2 border-l-2 border-foreground/40"
                  />
                </div>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Floor is {OFFICE_WIDTH - 2} × {OFFICE_HEIGHT - 2} tiles.
            </p>
          </div>

          <aside className="flex w-full flex-col gap-3 lg:w-64">
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={addRoom} className="flex-1">
                <PlusIcon /> Add room
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setDraft(clone(OFFICE_ZONES))} title="Reset to the default layout">
                <RotateCcwIcon /> Default
              </Button>
            </div>

            {selected ? (
              <div className="grid gap-2 rounded-lg border bg-card p-3">
                <label className="grid gap-1 text-xs text-muted-foreground">
                  Name
                  <Input
                    value={selected.name}
                    maxLength={MAX_OFFICE_ZONE_NAME}
                    onChange={(event) => patch(selected.id, { name: event.target.value })}
                    className="h-8 text-sm text-foreground"
                  />
                </label>
                <label className="grid gap-1 text-xs text-muted-foreground">
                  Type
                  <select
                    aria-label="Room type"
                    value={selected.kind}
                    onChange={(event) => patch(selected.id, { kind: event.target.value as OfficeZoneKind })}
                    className="h-8 rounded-md border bg-background px-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {OFFICE_ZONE_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {KIND_LABEL[kind]}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['x', 'y', 'w', 'h'] as const).map((field) => (
                    <label key={field} className="grid gap-1 text-center text-[10px] tracking-wide text-muted-foreground uppercase">
                      {field}
                      <Input
                        type="number"
                        value={selected[field]}
                        min={1}
                        onChange={(event) => patch(selected.id, { [field]: Math.round(Number(event.target.value)) || 1 } as Partial<OfficeZone>)}
                        className="h-8 px-1 text-center text-sm text-foreground"
                      />
                    </label>
                  ))}
                </div>
                <Button type="button" size="sm" variant="ghost" onClick={() => removeRoom(selected.id)} className="justify-start text-destructive hover:text-destructive">
                  <Trash2Icon /> Delete room
                </Button>
              </div>
            ) : (
              <p className="rounded-lg border border-dashed bg-muted/30 p-3 text-xs text-muted-foreground">Select a room to rename it, change its type, or delete it.</p>
            )}

            <p className="text-xs text-muted-foreground">{draft.length} rooms</p>
          </aside>
        </div>

        {error ? (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!!error || save.isPending} onClick={() => save.mutate()}>
            Save layout
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
