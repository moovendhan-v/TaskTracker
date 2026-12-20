import { useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { ArrowUpRightIcon, BoxesIcon, NetworkIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCurrentUser } from '@/core/auth/use-current-user';
import { useDocument, useDocumentMutations, useDocumentTree } from '@/modules/documents';
import { usePermissions } from '@/modules/workspaces';
import { ATLAS_PREFIX, decodeSystem, diagramSource, type Service } from './atlas-model';
import { SystemDiagram } from './system-diagram';
import { SystemEditor } from './system-editor';
import './atlas.css';

export function ArchitectureAtlasPage({ workspaceId }: { workspaceId: string }) {
  const { can } = usePermissions(workspaceId);
  if (!can('doc.view')) return <p className="p-6">Document access is required to view the architecture atlas.</p>;
  return <Atlas key={workspaceId} workspaceId={workspaceId} />;
}

function Atlas({ workspaceId }: { workspaceId: string }) {
  const tree = useDocumentTree(workspaceId, ATLAS_PREFIX.trim());
  const systems = (tree.isPlaceholderData ? [] : (tree.data ?? [])).filter((d) => d.kind === 'page' && d.title.startsWith(ATLAS_PREFIX));
  const route = '/w/$workspaceId/architecture-atlas';
  const { system, service: selection } = useSearch({ from: '/app/w/$workspaceId/architecture-atlas' });
  const navigate = useNavigate({ from: route });
  const select = (systemId: string, serviceId?: string) => void navigate({ search: { system: systemId, service: serviceId } });
  const [editing, setEditing] = useState<'create' | 'edit' | null>(null);

  const active = systems.find((d) => d.id === system) ?? systems[0];
  const setSelection = (id: string) => {
    if (active) select(active.id, id);
  };
  const doc = useDocument(workspaceId, active?.id);
  const mutations = useDocumentMutations(workspaceId);
  const { can } = usePermissions(workspaceId);
  const me = useCurrentUser();
  let services: Service[] = [];
  let invalid = false;
  if (doc.data) {
    try {
      services = decodeSystem(doc.data.content);
    } catch {
      invalid = true;
    }
  }
  const selected = services.find((s) => s.id === selection) ?? services[0];
  const canEdit = active && (can('doc.manage') || (active.createdById === me.data?.id && can('doc.create')));
  const serviceButtons = (items: Service[], empty: string) =>
    items.length ? (
      items.map((s) => (
        <button type="button" className="atlas-chip" key={s.id} onClick={() => setSelection(s.id)}>
          {s.name}
        </button>
      ))
    ) : (
      <span className="text-muted-foreground">{empty}</span>
    );
  return (
    <main className="atlas-page flex-1 overflow-auto">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-5">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Architecture Atlas</h1>
          <p className="mt-1 text-sm text-muted-foreground">Explore service dependencies, ownership and design decisions.</p>
        </div>
        {can('doc.create') && <Button onClick={() => setEditing('create')}>New system</Button>}
      </header>
      {tree.isError || doc.isError ? (
        <p role="alert">
          Could not load the atlas.{' '}
          <button
            onClick={() => {
              void tree.refetch();
              if (active) void doc.refetch();
            }}
          >
            Retry
          </button>
        </p>
      ) : tree.isPending || (active && doc.isPending) ? (
        <p role="status">Loading system map…</p>
      ) : !active ? (
        <section className="rounded-xl border border-dashed p-10 text-center">
          <BoxesIcon className="mx-auto mb-3" />
          <h2>No systems mapped yet</h2>
          <p className="text-sm text-muted-foreground">A system groups services and the connections between them.</p>
        </section>
      ) : (
        <section className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <BoxesIcon size={18} /> System
              <select
                className="rounded-md border bg-background px-3 py-2"
                value={active.id}
                onChange={(e) => {
                  select(e.target.value);
                }}
              >
                {systems.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title.slice(ATLAS_PREFIX.length)}
                  </option>
                ))}
              </select>
            </label>
            {canEdit && !invalid && (
              <Button variant="outline" onClick={() => setEditing('edit')}>
                Edit system
              </Button>
            )}
          </div>
          {invalid && <p role="alert">This system document contains an invalid service map. Open it in Docs to repair it.</p>}
          {selected && (
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
              <article className="overflow-hidden rounded-xl border bg-card">
                <div className="flex items-center justify-between border-b p-4">
                  <h2 className="flex items-center gap-2 font-semibold">
                    <NetworkIcon size={18} /> Dependency map
                  </h2>
                  <span className="text-xs text-muted-foreground">{services.length} services</span>
                </div>
                <SystemDiagram services={services} selected={selected.id} onSelect={setSelection} />
                <div className="flex flex-wrap gap-2 border-t p-4">
                  {services.map((s) => (
                    <button
                      type="button"
                      className="atlas-chip"
                      key={s.id}
                      aria-pressed={s.id === selected.id}
                      onClick={() => setSelection(s.id)}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
                <details className="border-t p-4 text-xs">
                  <summary className="cursor-pointer">Mermaid source</summary>
                  <pre className="mt-2 overflow-auto">{diagramSource(services)}</pre>
                </details>
              </article>
              <aside className="grid gap-4 rounded-xl border bg-card p-5 text-sm" aria-label="Service details">
                <div>
                  <div className="text-xs text-muted-foreground">Selected service</div>
                  <h2 className="mt-1 text-xl font-semibold">{selected.name}</h2>
                </div>
                <section>
                  <h3>Owner</h3>
                  {selected.owner || 'Unassigned'}
                </section>
                {selected.repository && (
                  <a href={selected.repository} target="_blank" rel="noreferrer">
                    Open repository <ArrowUpRightIcon size={14} />
                  </a>
                )}
                <section>
                  <h3>Depends on</h3>
                  {serviceButtons(
                    services.filter((s) => selected.dependencies.includes(s.id)),
                    'No dependencies recorded',
                  )}
                </section>
                <section>
                  <h3>Used by</h3>
                  {serviceButtons(
                    services.filter((s) => s.dependencies.includes(selected.id)),
                    'No dependents recorded',
                  )}
                </section>
                <section className="border-t pt-4">
                  <h3>Design decision</h3>
                  <p>{selected.decision || 'No decision recorded'}</p>
                  {selected.decisionUrl && (
                    <a href={selected.decisionUrl} target="_blank" rel="noreferrer">
                      Open decision record <ArrowUpRightIcon size={14} />
                    </a>
                  )}
                </section>
              </aside>
            </div>
          )}
        </section>
      )}
      {editing && (
        <SystemEditor
          name={editing === 'edit' && active ? active.title.slice(ATLAS_PREFIX.length) : ''}
          services={editing === 'edit' ? services : []}
          busy={mutations.create.isPending || mutations.update.isPending}
          close={() => setEditing(null)}
          save={(name, items) => {
            const body = { title: ATLAS_PREFIX + name, content: JSON.stringify({ version: 1, services: items }, null, 2) };
            const onSuccess = (saved: { id: string }) => {
              select(saved.id, editing === 'edit' ? selection : undefined);
              setEditing(null);
            };
            if (editing === 'edit' && active) mutations.update.mutate({ documentId: active.id, body }, { onSuccess });
            else mutations.create.mutate(body, { onSuccess });
          }}
        />
      )}
    </main>
  );
}
