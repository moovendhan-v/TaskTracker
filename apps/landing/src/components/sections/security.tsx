import { Database, Fingerprint, KeyRound, Lock, ScrollText, ShieldCheck, type LucideIcon } from 'lucide-react';
import { SectionHeading } from '@/components/common/section-heading';

const items: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Database, title: 'Tenant isolation in the database', text: 'Row level security keeps every workspace’s data apart, underneath the application checks.' },
  { icon: Fingerprint, title: 'Passkeys and two-step sign-in', text: 'Sign in with a fingerprint, face or security key, or add a code from an authenticator app.' },
  { icon: ShieldCheck, title: 'Roles, policies and deny rules', text: 'Fine-grained permissions per workspace and space. A deny always wins.' },
  { icon: ScrollText, title: 'Append-only audit log', text: 'Admin, member, role and AI actions are recorded and cannot be edited.' },
  { icon: Lock, title: 'Private file storage', text: 'Uploads are type-checked by content and served through short-lived signed links.' },
  { icon: KeyRound, title: 'Scoped, expiring tokens', text: 'Extension and AI tokens are shown once, stored hashed, expire, and can be revoked at any time.' },
];

export function SecuritySection() {
  return (
    <section id="security" className="scroll-mt-20 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="Secure by default" title="Built for teams that care where their data goes" />
        <ul className="mt-14 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {items.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-4">
              <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <div>
                <h3 className="font-semibold">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
