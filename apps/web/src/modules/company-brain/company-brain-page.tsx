import { DecisionActions } from './decision-actions';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowUpRightIcon, BookOpenIcon, BrainCircuitIcon, CornerDownRightIcon, SearchIcon, UserRoundIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useMembers } from '@/modules/members';
import { useSpaces } from '@/modules/spaces';
import { tasksApi } from '@/modules/tasks';
import { usePermissions } from '@/modules/workspaces';
import { findEvidence, keywords } from './evidence';

export function CompanyBrainPage({ workspaceId }: { workspaceId: string }) {
  return <WorkspaceBrain key={workspaceId} workspaceId={workspaceId} />;
}

function WorkspaceBrain({ workspaceId }: { workspaceId: string }) {
  const [draft, setDraft] = useState('');
  const [question, setQuestion] = useState('');
  const { can, canIn } = usePermissions(workspaceId);
  const evidence = useQuery({
    queryKey: ['company-brain', workspaceId, question],
    queryFn: () => findEvidence(workspaceId, question, { can, canIn }),
    enabled: Boolean(question),
    retry: false,
  });
  return (
    <main className="mx-auto grid w-full max-w-5xl gap-6 px-5 py-10 sm:px-10">
      <header className="flex items-center gap-4">
        <span className="rounded-xl bg-primary/10 p-3 text-primary">
          <BrainCircuitIcon className="size-7" />
        </span>
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Company brain</h1>
          <p className="mt-1 text-sm text-muted-foreground">Find the reasoning behind a decision, or ask someone who knows.</p>
        </div>
      </header>
      <form
        className="grid gap-3 rounded-xl border bg-card p-5 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (question === draft.trim()) void evidence.refetch();
          else setQuestion(draft.trim());
        }}
      >
        <label htmlFor="brain-question" className="font-semibold">
          Ask why
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id="brain-question"
            maxLength={180}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Why did we choose this approach?"
            className="min-w-48 flex-1 rounded-md border bg-background px-3 py-2 text-sm"
          />
          <Button type="submit" disabled={!keywords(draft).length || evidence.isFetching}>
            <SearchIcon />
            Find evidence
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Search tasks, their comments, and workspace documents.</p>
      </form>
      {evidence.isFetching && <p role="status">Searching workspace sources…</p>}
      {evidence.isError && <p role="alert">Could not finish searching the workspace. Try again.</p>}
      {question && evidence.isSuccess && !evidence.isFetching && (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <section className="overflow-hidden rounded-xl border bg-card">
            <div className="border-b px-5 py-4">
              <h2 className="flex items-center gap-2 font-semibold">
                <BookOpenIcon className="size-4 text-primary" /> Evidence
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">{question}</p>
            </div>
            {evidence.data.length ? (
              <ul className="divide-y">
                {evidence.data.map((source, index) => (
                  <li key={source.url} className="grid gap-2 p-5">
                    <span className="text-xs font-semibold text-primary">{source.kind}</span>
                    <blockquote className="border-l-2 border-primary/40 pl-3 text-sm leading-relaxed">{source.quote}</blockquote>
                    <a className="flex items-center gap-1 text-xs font-medium hover:underline" href={source.url}>
                      {source.title}
                      <ArrowUpRightIcon className="size-3" />
                    </a>
                    {Boolean(source.history?.length) && (
                      <details className="text-sm">
                        <summary className="cursor-pointer">Previous updates ({source.history?.length})</summary>
                        <ul className="mt-2 grid gap-2">
                          {source.history?.map((entry) => (
                            <li key={entry.url}>
                              {entry.body}{' '}
                              <a className="underline" href={entry.url}>
                                {entry.author}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {source.task && evidence.data.findIndex((row) => row.task?.id === source.task?.id) === index && (
                      <DecisionActions workspaceId={workspaceId} task={source.task} />
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="p-5 text-sm">No matching evidence found. Ask an owner to record the answer.</p>
            )}
          </section>
          <GapForm key={question} workspaceId={workspaceId} question={question} />
        </div>
      )}
    </main>
  );
}

function GapForm({ workspaceId, question }: { workspaceId: string; question: string }) {
  const spaces = useSpaces(workspaceId);
  const members = useMembers(workspaceId);
  const { canIn } = usePermissions(workspaceId);
  const [spaceId, setSpaceId] = useState('');
  const [owner, setOwner] = useState('');
  const create = useMutation({
    mutationFn: () =>
      tasksApi.createInSpace(workspaceId, spaceId, {
        title: question,
        assigneeId: owner,
        metadata: { companyBrainQuestion: true },
      }),
  });
  const field = 'grid gap-1 text-xs font-medium';
  const select = 'w-full rounded-md border bg-background p-2 text-sm';
  return (
    <aside className="grid gap-3 rounded-xl border bg-muted/30 p-5">
      <UserRoundIcon className="size-5 text-primary" />
      <h2 className="font-semibold">Ask an owner</h2>
      {create.data ? (
        <div role="status" className="grid gap-2 text-sm">
          <p>Question assigned. The owner can save their answer in a task comment.</p>
          <a className="text-primary underline" href={'/w/' + workspaceId + '/t/' + create.data.id}>
            Open question
          </a>
        </div>
      ) : (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!create.isPending) create.mutate();
          }}
        >
          <p className="text-sm text-muted-foreground">Create a task for the missing answer. Its replies become searchable evidence.</p>
          <label className={field}>
            Space
            <select aria-label="Space" className={select} value={spaceId} required onChange={(e) => setSpaceId(e.target.value)}>
              <option value="">Choose space</option>
              {spaces.data
                ?.filter((s) => canIn(s.id, 'task.create') && canIn(s.id, 'task.assign'))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
          <label className={field}>
            Owner
            <select aria-label="Owner" className={select} value={owner} required onChange={(e) => setOwner(e.target.value)}>
              <option value="">Choose owner</option>
              {members.data?.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="outline" disabled={!spaceId || !owner || create.isPending}>
            <CornerDownRightIcon />
            Assign question
          </Button>
          {(members.isError || spaces.isError || create.isError) && (
            <p role="alert" className="text-sm text-destructive">
              Unable to assign this question. Check access and try again.
            </p>
          )}
        </form>
      )}
    </aside>
  );
}
