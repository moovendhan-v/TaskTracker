import { ChevronDown } from 'lucide-react';
import { SectionHeading } from '@/components/common/section-heading';
import { site } from '@/lib/site';

const faqs = [
  { q: 'What do I get from AWS Marketplace?', a: 'TaskFlow deployed into your own AWS account, with every feature included. You subscribe and pay through your AWS bill.' },
  { q: `Why does it cost only ${site.price.amount}?`, a: 'TaskFlow runs on your own AWS infrastructure, so we only charge a small software fee. Your AWS usage (servers, database, storage) is billed by AWS as usual.' },
  { q: 'Is there a limit on users or projects?', a: 'No. Invite your whole team and create as many workspaces, spaces and projects as you need.' },
  { q: 'Which AI assistants can connect?', a: 'Any client that supports MCP over HTTP, such as Claude Code, Claude Desktop, Cursor and VS Code, plus UTCP clients. Each uses its own revocable token.' },
  { q: 'Can the AI delete or change things it should not?', a: 'No. It acts as you, with your role, and destructive, admin and security operations are never offered to it. Read-only tokens cannot change anything at all.' },
  { q: 'How do customers report problems from my website?', a: 'Add the feedback widget script to your site. Reports arrive as tasks in the project you choose, with console errors and failed requests attached.' },
];

export function Faq() {
  return (
    <section id="faq" className="scroll-mt-20 py-20 sm:py-28">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <SectionHeading eyebrow="FAQ" title="Questions, answered" />
        <div className="mt-12 divide-y rounded-xl border bg-card">
          {faqs.map(({ q, a }) => (
            <details key={q} className="group px-6 py-4 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                {q}
                <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
