import { Settings2Icon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { PageHeader } from '@/components/common/page-header';
import { FullPageSpinner } from '@/components/common/full-page-spinner';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/sonner';
import type { PlatformSetting, PlatformSettingChange } from '../api/platform-settings.api';
import { usePlatformSettings, useUpdatePlatformSettings } from '../hooks/use-platform-settings';

const GROUP_TITLES: Record<string, { title: string; note?: string }> = {
  email: { title: 'Email (SMTP)', note: 'Used for password resets and invitations. Applies immediately.' },
  captcha: { title: 'CAPTCHA (Cloudflare Turnstile)', note: 'Protects the sign-in and feedback forms. Changes apply after the API restarts.' },
};

/**
 * Platform configuration the admin can set without editing the environment. Secret values are
 * write-only — the API never returns them, so a secret shows only whether it is set.
 */
export function AdminConfigurationPage() {
  const settings = usePlatformSettings();
  const update = useUpdatePlatformSettings();
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const groups = useMemo(() => {
    const byGroup = new Map<string, PlatformSetting[]>();
    for (const setting of settings.data ?? []) {
      const list = byGroup.get(setting.group) ?? [];
      list.push(setting);
      byGroup.set(setting.group, list);
    }
    return [...byGroup];
  }, [settings.data]);

  if (settings.isLoading) return <FullPageSpinner />;

  const draftFor = (s: PlatformSetting) => drafts[s.key] ?? (s.secret ? '' : s.value ?? '');
  const setDraft = (key: string, value: string) => setDrafts((d) => ({ ...d, [key]: value }));

  const pendingChanges = (): PlatformSettingChange[] => {
    const changes: PlatformSettingChange[] = [];
    for (const s of settings.data ?? []) {
      const draft = drafts[s.key];
      if (draft === undefined) continue;
      // Secrets: only send when the admin typed a new value (blank means "leave as is", not "clear").
      if (s.secret) {
        if (draft !== '') changes.push({ key: s.key, value: draft });
      } else if (draft !== (s.value ?? '')) {
        changes.push({ key: s.key, value: draft });
      }
    }
    return changes;
  };

  const save = () => {
    const changes = pendingChanges();
    if (changes.length === 0) {
      toast.message('No changes to save.');
      return;
    }
    update.mutate(changes, {
      onSuccess: () => {
        setDrafts({});
        toast.success('Settings saved.');
      },
    });
  };

  const clearSecret = (key: string) => update.mutate([{ key, value: '' }], { onSuccess: () => setDrafts((d) => ({ ...d, [key]: '' })) });

  return (
    <div className="flex-1 overflow-y-auto">
      <PageHeader
        title="Configuration"
        description="Optional settings for this instance. Values set here override the environment."
        icon={<Settings2Icon className="size-5 text-muted-foreground" />}
      />
      <div className="mx-auto grid max-w-2xl gap-8 p-6">
        {groups.map(([group, items]) => (
          <section key={group} className="grid gap-4 rounded-xl border bg-card p-5">
            <div>
              <h2 className="text-sm font-semibold">{GROUP_TITLES[group]?.title ?? group}</h2>
              {GROUP_TITLES[group]?.note ? <p className="mt-0.5 text-xs text-muted-foreground">{GROUP_TITLES[group]?.note}</p> : null}
            </div>
            {items.map((s) => (
              <FormField key={s.key} id={s.key} label={s.label} hint={s.description}>
                <div className="flex items-center gap-2">
                  <Input
                    id={s.key}
                    type={s.secret ? 'password' : 'text'}
                    autoComplete="off"
                    placeholder={s.secret ? (s.isSet ? '•••••••• (set — type to replace)' : 'Not set') : s.source === 'environment' ? 'From environment' : ''}
                    value={draftFor(s)}
                    onChange={(event) => setDraft(s.key, event.target.value)}
                  />
                  {s.secret && s.isSet && s.source === 'database' ? (
                    <Button type="button" variant="ghost" onClick={() => clearSecret(s.key)} disabled={update.isPending}>
                      Clear
                    </Button>
                  ) : null}
                </div>
                <SourceNote setting={s} />
              </FormField>
            ))}
          </section>
        ))}
        <div className="flex justify-end">
          <Button type="button" onClick={save} disabled={update.isPending}>
            {update.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      </div>
    </div>
  );
}

function SourceNote({ setting }: { setting: PlatformSetting }) {
  const text = setting.source === 'database' ? 'Set here' : setting.source === 'environment' ? 'Currently from the environment' : 'Not set';
  return <p className="mt-1 text-[11px] text-muted-foreground">{text}</p>;
}
