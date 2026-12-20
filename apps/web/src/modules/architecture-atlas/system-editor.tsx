import { DOC_TITLE_MAX } from '@taskflow/shared-types';
import { useState } from 'react';
import { Modal } from '@/components/kit/modal';
import { Button } from '@/components/ui/button';
import { ATLAS_PREFIX, newService, SERVICE_LIMIT, validLink, type Service } from './atlas-model';

export function SystemEditor({
  name,
  services,
  busy,
  close,
  save,
}: {
  name: string;
  services: Service[];
  busy: boolean;
  close: () => void;
  save: (name: string, services: Service[]) => void;
}) {
  const [title, setTitle] = useState(name);
  const [items, setItems] = useState(() => (services.length ? services : [newService()]));
  const [current, setCurrent] = useState(0);
  const [error, setError] = useState('');
  const item = items[current]!;
  const change = (patch: Partial<Service>) => setItems(items.map((s) => (s.id === item.id ? { ...s, ...patch } : s)));
  const fields = [
    ['name', 'Service name', 80],
    ['owner', 'Owner or team', 100],
    ['repository', 'Repository URL', 500],
    ['decision', 'Design decision', 800],
    ['decisionUrl', 'Decision record URL', 500],
  ] as const;
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
      title={name ? 'Edit system' : 'New system'}
      size="lg"
    >
      <form
        className="grid gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return setError('Enter a system name.');
          const invalid = items.findIndex((s) => !s.name.trim() || !validLink(s.repository) || !validLink(s.decisionUrl));
          if (invalid >= 0) {
            setCurrent(invalid);
            setError('Each service needs a name. Links must use HTTPS.');
            return;
          }
          save(
            title.trim(),
            items.map((s) => ({ ...s, name: s.name.trim() })),
          );
        }}
      >
        <label>
          System name
          <input
            className="atlas-input"
            required
            maxLength={DOC_TITLE_MAX - ATLAS_PREFIX.length}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2 border-y py-3">
          {items.map((s, i) => (
            <Button type="button" key={s.id} variant={i === current ? 'secondary' : 'ghost'} size="sm" onClick={() => setCurrent(i)}>
              {s.name || 'Unnamed service'}
            </Button>
          ))}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={items.length >= SERVICE_LIMIT}
            onClick={() => {
              setItems([...items, newService()]);
              setCurrent(items.length);
            }}
          >
            Add service
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map(([key, label, max]) => (
            <label key={key}>
              {label}
              <input className="atlas-input" maxLength={max} value={item[key]} onChange={(e) => change({ [key]: e.target.value })} />
            </label>
          ))}
        </div>
        {items.length > 1 && (
          <fieldset>
            <legend>Depends on</legend>
            <div className="flex flex-wrap gap-4 py-2">
              {items
                .filter((s) => s.id !== item.id)
                .map((s) => (
                  <label key={s.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={item.dependencies.includes(s.id)}
                      onChange={(e) =>
                        change({
                          dependencies: e.target.checked ? [...item.dependencies, s.id] : item.dependencies.filter((id) => id !== s.id),
                        })
                      }
                    />
                    {s.name || 'Unnamed service'}
                  </label>
                ))}
            </div>
          </fieldset>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-between border-t pt-3">
          <Button
            type="button"
            variant="ghost"
            disabled={items.length < 2 || busy}
            onClick={() => {
              setItems(
                items.filter((s) => s.id !== item.id).map((s) => ({ ...s, dependencies: s.dependencies.filter((id) => id !== item.id) })),
              );
              setCurrent(0);
            }}
          >
            Remove service
          </Button>
          <Button type="submit" disabled={busy}>
            Save system
          </Button>
        </div>
      </form>
    </Modal>
  );
}
