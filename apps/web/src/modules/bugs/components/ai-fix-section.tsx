import { useQuery } from '@tanstack/react-query';
import { BotIcon, CheckIcon, CopyIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { bugsApi } from '../api/bugs.api';

/**
 * "Fix with AI": the report turned into a brief an AI coding assistant can act on (what's wrong,
 * steps, errors with stacks, failed requests, recorded clicks, environment), built on the server
 * from the redacted capture. The same brief is the `bugFixContext` tool for agents over MCP/UTCP.
 */
export function AiFixSection({ workspaceId, taskId }: { workspaceId: string; taskId: string }) {
  const context = useQuery({ queryKey: ['bug-fix-context', workspaceId, taskId], queryFn: () => bugsApi.fixContext(workspaceId, taskId), staleTime: 30_000 });
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const text = context.data ?? (await context.refetch()).data;
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success('Prompt copied: paste it into your AI assistant');
    window.setTimeout(() => setCopied(false), 2000);
  };
  const lines = context.data ? context.data.split('\n').length : 0;
  return (
    <section aria-label="Fix with AI" className="grid gap-2 rounded-lg border bg-muted/30 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <BotIcon className="size-4 text-primary" aria-hidden />
        <h3 className="text-sm font-semibold">Fix with AI</h3>
        <span className="text-xs text-muted-foreground">Everything an assistant needs to find the cause, already redacted.</span>
        <Button size="sm" className="ml-auto" onClick={() => void copy()} disabled={context.isLoading}>
          {copied ? <CheckIcon className="mr-1 size-4" /> : <CopyIcon className="mr-1 size-4" />}
          {copied ? 'Copied' : 'Copy prompt for AI'}
        </Button>
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground select-none">
          Preview{lines ? ` (${lines} lines)` : ''} · agents connected over MCP read it with the <code className="rounded bg-muted px-1">bugFixContext</code> tool
        </summary>
        <pre className="mt-2 max-h-80 overflow-auto rounded-md border bg-background p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap" data-testid="ai-fix-prompt">
          {context.isLoading ? 'Building the prompt…' : context.isError ? 'The prompt couldn’t be built. Try again.' : context.data}
        </pre>
      </details>
    </section>
  );
}
