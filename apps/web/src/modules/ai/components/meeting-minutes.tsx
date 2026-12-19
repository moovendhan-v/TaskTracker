import { toast } from '@/components/ui/sonner';
import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DOC_CONTENT_MAX, TASK_PRIORITIES, type TaskPriority } from '@taskflow/shared-types';
import { aiApi } from '../api/ai.api';
import { Button } from '@/components/ui/button';
import { getErrorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { useDocumentMutations } from '@/modules/documents';
import { useMembers } from '@/modules/members';
import { useSpaces } from '@/modules/spaces';
import { tasksApi } from '@/modules/tasks';

interface Row {
  title: string;
  assigneeId: string;
  suggestedOwner: string;
  priority: TaskPriority;
  due: string;
  selected: boolean;
  created: boolean;
}

const field = 'rounded-md border bg-background px-2 py-1.5 text-sm';
const section = 'rounded-xl border bg-card p-5 space-y-4';

export function MeetingMinutesPage({ workspaceId, spaceId }: { workspaceId: string; spaceId: string }) {
  const cache = useQueryClient();
  const [transcript, setTranscript] = useState('');

  const [rows, setRows] = useState<Row[]>([]);
  const { create: save } = useDocumentMutations(workspaceId);
  const members = useMembers(workspaceId);
  const projects = useSpaces(workspaceId);
  const summarize = useMutation({
    mutationFn: (text: string) => aiApi.meetingMinutes(workspaceId, text),
    onSuccess: (minutes) => {
      save.reset();
      setRows(
        minutes.actionItems.map((item) => {
          const matches = members.data?.filter((member) => member.name.toLowerCase() === item.owner?.toLowerCase());
          return {
            title: item.text,
            suggestedOwner: matches?.length === 1 ? '' : item.owner ?? '',
            priority: TASK_PRIORITIES.find((p) => p === item.priority) ?? 'none',
            due: item.due ?? '',
            assigneeId: matches?.length === 1 ? matches[0]!.userId : '',
            selected: false,
            created: false,
          };
        }),
      );
    },
  });
  const generate = summarize.mutate;
  useEffect(() => {
    function receive(event: Event) {
      const text: unknown = (event as CustomEvent<unknown>).detail;
      if (typeof text !== 'string' || !text.trim()) return;
      event.preventDefault();
      setTranscript(text);
    }
    window.addEventListener('taskflow:captions', receive);
    return () => window.removeEventListener('taskflow:captions', receive);
  }, []);
  const minutes = summarize.data;
  const update = (index: number, values: Partial<Row>) => setRows((current) => current.map((row, i) => (i === index ? { ...row, ...values } : row)));
  const selected = rows.filter((row) => row.selected && !row.created);
  const create = useMutation({
    mutationFn: async () => {
      for (const [index, row] of rows.entries()) {
        if (!row.selected || row.created) continue;
        await tasksApi.createInSpace(workspaceId, spaceId, {
          title: row.title.trim(),
          assigneeId: row.assigneeId || null,
          priority: row.priority,
          dueDate: row.due || null,
        });
        update(index, { created: true, selected: false });
      }
    },
    onSettled: () => cache.invalidateQueries({ queryKey: queryKeys.workspace(workspaceId) }),
  });
  function saveMinutes() {
    if (!minutes) return;
    const actions = rows.map((row) => {
      const owner = members.data?.find((member) => member.userId === row.assigneeId)?.name;
      return '- ' + [row.title, owner, row.priority === 'none' ? '' : row.priority, row.due].filter(Boolean).join(' · ');
    });
    const content = [minutes.summary, '## Decisions', ...minutes.decisions.map((d) => '- ' + d), '## Action items', ...actions].join('\n');
    const withTranscript = content + '\n\n## Transcript\n' + transcript;
    if (withTranscript.length > DOC_CONTENT_MAX) toast.info('The transcript exceeds the document limit. Download it to keep the full text.');
    save.mutate({ title: 'Meeting minutes', spaceId, content: withTranscript.length <= DOC_CONTENT_MAX ? withTranscript : content });
  }
  const busy = summarize.isPending || create.isPending || save.isPending;
  const error = summarize.error ?? create.error ?? save.error;
  return (
    <main data-meeting-review className="mx-auto w-full max-w-5xl space-y-5 overflow-auto p-6">
      <p className="text-sm text-muted-foreground">{projects.data?.find((space) => space.id === spaceId)?.name}</p>
      <h1 className="text-2xl font-semibold">Meeting minutes</h1>
      <section className={section}>
        <label className="block font-medium" htmlFor="transcript">
          Meeting transcript
        </label>
        <textarea
          id="transcript"
          className={field + ' w-full min-h-24'}
          value={transcript}
          disabled={busy}
          placeholder="Paste your meeting captions…"
          onChange={(e) => {
            setTranscript(e.target.value);
            summarize.reset();
            create.reset();
            save.reset();
          }}
        />
        {transcript && (
          <Button
            variant="outline"
            onClick={() => {
              const url = URL.createObjectURL(new Blob([transcript], { type: 'text/plain;charset=utf-8' }));
              const link = document.createElement('a');
              link.href = url;
              link.download = 'meeting-transcript.txt';
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 10000);
            }}
          >
            Download transcript
          </Button>
        )}
        <Button disabled={busy || !transcript.trim()} onClick={() => generate(transcript)}>
          {summarize.isPending ? 'Preparing minutes…' : 'Generate minutes'}
        </Button>
      </section>
      {error != null && <p role="alert">{getErrorMessage(error)}</p>}
      {minutes && (
        <>
          <section className={section}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Minutes</h2>
              <Button variant="outline" disabled={busy || save.isSuccess} onClick={saveMinutes}>
                {save.isSuccess ? 'Document saved' : 'Save minutes as doc'}
              </Button>
            </div>
            <p>{minutes.summary}</p>
            {!!minutes.decisions.length && (
              <>
                <h3 className="font-medium">Decisions</h3>
                <ul className="list-disc pl-5">
                  {minutes.decisions.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </>
            )}
          </section>
          <section className={section}>
            <h2 className="text-lg font-semibold">Review action items</h2>
            {rows.length === 0 && <p>No action items identified.</p>}
            {rows.map((row, i) => (
              <fieldset key={i} disabled={busy || row.created} className="flex flex-wrap items-center gap-2 border-b pb-3">
                <input
                  aria-label={'Select ' + row.title}
                  type="checkbox"
                  checked={row.selected}
                  onChange={(e) => update(i, { selected: e.target.checked })}
                />
                <input
                  className={field + ' min-w-48 flex-1'}
                  aria-label="Task title"
                  value={row.title}
                  maxLength={200}
                  onChange={(e) => update(i, { title: e.target.value })}
                />
                <select className={field} aria-label="Owner" value={row.assigneeId} onChange={(e) => update(i, { assigneeId: e.target.value })}>
                  <option value="">{row.suggestedOwner ? `Unassigned · suggested: ${row.suggestedOwner}` : 'Unassigned'}</option>
                  {members.data?.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <select
                  className={field}
                  aria-label="Priority"
                  value={row.priority}
                  onChange={(e) => update(i, { priority: e.target.value as TaskPriority })}
                >
                  {TASK_PRIORITIES.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
                <input className={field} aria-label="Due date" type="date" value={row.due} onChange={(e) => update(i, { due: e.target.value })} />
                {row.created && <span role="status">Created</span>}
              </fieldset>
            ))}
            <div className="flex items-center gap-3">
              <Button disabled={busy || !selected.length || selected.some((row) => !row.title.trim())} onClick={() => create.mutate()}>
                Create {selected.length} {selected.length === 1 ? 'task' : 'tasks'}
              </Button>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
