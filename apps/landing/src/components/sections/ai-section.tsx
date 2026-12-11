import { Bot, KeyRound, ScrollText, ShieldCheck } from 'lucide-react';
import { SectionHeading } from '@/components/common/section-heading';

const steps = [
  { icon: KeyRound, title: 'Turn it on', text: 'Security → AI assistants. One click creates a temporary token: read only, or read and change, for 30, 90 or 365 days.' },
  { icon: Bot, title: 'Connect any assistant', text: 'Claude Code, Cursor, VS Code or any MCP client. UTCP clients work too. One line in a terminal.' },
  { icon: ShieldCheck, title: 'Only what you may do', text: 'The assistant acts as you, limited by your role. It never deletes, and never touches members, roles or security.' },
  { icon: ScrollText, title: 'Every call recorded', text: 'Changes are marked “AI” in task history, and every call is in the audit log, reads included.' },
];

/** A real exchange with Claude Code through TaskFlow's MCP server (answer shortened). */
const tools = ['spaces', 'sprints', 'sprintTasks'];
const answer = [
  'Sprint 14 · Checkout & onboarding ends Dec 20. 9 of 12 tasks are still open, 33 of 38 points.',
  '- Blocked: #16 Accessibility audit: checkout screens. It is waiting on the new payment sheet.',
  '- In progress: #7 Apple Pay / Google Pay checkout (urgent, due Dec 16), #9 Onboarding redesign.',
  '- Watch #7: the sprint goal depends on it, and so does the blocked audit.',
];

export function AiSection() {
  return (
    <section id="ai" className="scroll-mt-20 border-y bg-sidebar py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="MCP server built in" title="Ask your AI about your work, and get real answers">
          TaskFlow speaks the Model Context Protocol. Every feature of the API becomes a tool your assistant can use, safely, as you.
        </SectionHeading>
        <div className="mt-14 grid items-start gap-10 lg:grid-cols-[1fr_1.15fr]">
          <ol className="grid gap-6">
            {steps.map(({ icon: Icon, title, text }, index) => (
              <li key={title} className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg border bg-card text-primary shadow-sm">
                  <Icon className="size-5" aria-hidden />
                </span>
                <div>
                  <h3 className="font-semibold">
                    <span className="mr-2 font-mono text-xs text-muted-foreground">0{index + 1}</span>
                    {title}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <figure className="overflow-hidden rounded-xl bg-[#161a23] font-mono text-[13px] leading-relaxed text-[#d7dbe3] shadow-2xl ring-1 ring-black/10">
            <div className="flex h-9 items-center gap-2 bg-[#1d2230] px-4" aria-hidden>
              <span className="size-3 rounded-full bg-[#3a4152]" />
              <span className="size-3 rounded-full bg-[#3a4152]" />
              <span className="size-3 rounded-full bg-[#3a4152]" />
              <span className="mx-auto font-sans text-xs text-[#7d8597]">northwind-app — zsh</span>
            </div>
            <div className="grid gap-3 overflow-x-auto p-5">
              <p className="break-all">
                <span className="text-sky-300">~/northwind-app</span> <span className="text-orange-400">❯</span> claude mcp add --transport http taskflow https://taskflow.cybertechmind.com/api/mcp --header &quot;Authorization: Bearer tfx_••••••••&quot;
              </p>
              <p className="text-[#7d8597]">Added HTTP MCP server taskflow to local config</p>
              <p>
                <span className="text-sky-300">~/northwind-app</span> <span className="text-orange-400">❯</span> claude &quot;What&apos;s left in the current sprint, and is anything blocked?&quot;
              </p>
              <ul>
                {tools.map((tool) => (
                  <li key={tool}>
                    <span className="text-orange-400">●</span> <span className="text-orange-400">taskflow</span> - {tool} (MCP)
                  </li>
                ))}
              </ul>
              <div className="text-[#eef1f6]">
                {answer.map((line, i) => (
                  <p key={line} className="pl-[4ch] -indent-[2ch]">
                    {i === 0 ? '● ' : ''}
                    {line}
                  </p>
                ))}
              </div>
            </div>
            <figcaption className="border-t border-white/5 px-5 py-2 font-sans text-xs text-[#7d8597]">A real answer from Claude Code through TaskFlow&apos;s MCP server, shortened.</figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}
