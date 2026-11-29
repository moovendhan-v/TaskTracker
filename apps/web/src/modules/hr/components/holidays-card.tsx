import { CalendarOffIcon, PlusIcon, TrashIcon } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/sonner';
import { getErrorMessage } from '@/lib/errors';
import { useHolidayMutations, useHolidays } from '../hooks/use-hr';
import { formatDay } from '../lib/hr-labels';

/**
 * A5: the organization's holiday calendar, shared by all its workspaces. Leave doesn't count
 * these days. Its owners and admins change it (the server checks); everyone sees it.
 */
export function HolidaysCard({ workspaceId, canEdit }: { workspaceId: string; canEdit: boolean }) {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const holidays = useHolidays(workspaceId, year);
  const mutations = useHolidayMutations(workspaceId);
  const [day, setDay] = useState('');
  const [name, setName] = useState('');
  const onError = (error: unknown) => toast.error(getErrorMessage(error));

  return (
    <section aria-labelledby="holidays-title" className="grid gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <CalendarOffIcon className="size-4 text-muted-foreground" />
        <h2 id="holidays-title" className="font-medium">
          Holidays
        </h2>
        <span className="text-xs text-muted-foreground">Shared by your whole organization; time off doesn’t count them.</span>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => setYear(year - 1)} aria-label="Previous year">
            ‹
          </Button>
          <span className="text-sm tabular-nums">{year}</span>
          <Button variant="ghost" size="sm" onClick={() => setYear(year + 1)} aria-label="Next year">
            ›
          </Button>
        </div>
      </div>
      {holidays.data?.length ? (
        <ul aria-label={`Holidays in ${year}`} className="divide-y">
          {holidays.data.map((holiday) => (
            <li key={holiday.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="w-28 shrink-0 tabular-nums text-muted-foreground">{formatDay(holiday.day)}</span>
              <span className="min-w-0 flex-1 truncate">{holiday.name}</span>
              {canEdit ? (
                <ConfirmDialog
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label={`Remove ${holiday.name}`}>
                      <TrashIcon />
                    </Button>
                  }
                  title={`Remove ${holiday.name}?`}
                  description="Time off already booked keeps its count."
                  confirmLabel="Remove"
                  onConfirm={() => mutations.remove.mutateAsync(holiday.id).catch(onError)}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : holidays.isLoading ? null : (
        <p className="text-sm text-muted-foreground">No holidays in {year}.</p>
      )}
      {canEdit ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!day || !name.trim()) return;
            mutations.create.mutate(
              { day, name: name.trim() },
              {
                onSuccess: () => {
                  setDay('');
                  setName('');
                },
                onError,
              },
            );
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="holiday-day">Holiday date</Label>
            <Input id="holiday-day" type="date" value={day} onChange={(event) => setDay(event.target.value)} className="w-40" />
          </div>
          <div className="grid min-w-48 flex-1 gap-1.5">
            <Label htmlFor="holiday-name">Holiday</Label>
            <Input id="holiday-name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="New Year’s Day" />
          </div>
          <Button type="submit" variant="outline" disabled={!day || !name.trim() || mutations.create.isPending}>
            <PlusIcon /> Add holiday
          </Button>
        </form>
      ) : null}
    </section>
  );
}
