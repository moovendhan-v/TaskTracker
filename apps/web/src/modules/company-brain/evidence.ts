import type { Permission } from '@taskflow/shared-types';
import { commentsApi } from '@/modules/comments';
import { documentsApi } from '@/modules/documents';
import { tasksApi } from '@/modules/tasks';

const stopWords = new Set(
  'a an the why how who what where when is are was were do did does we our have has can would should could for from that this with there about still using use and not'.split(
    ' ',
  ),
);
export function keywords(question: string) {
  return [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])]
    .filter((word) => word.length > 1 && !stopWords.has(word))
    .slice(0, 4);
}

export interface Evidence {
  kind: 'Task' | 'Document' | 'Comment';
  title: string;
  url: string;
  quote: string;
}

export async function findEvidence(
  workspaceId: string,
  question: string,
  access: { can: (p: Permission) => boolean; canIn: (id: string, p: Permission) => boolean },
) {
  const words = keywords(question);
  const score = (text: string) => words.filter((word) => text.toLowerCase().includes(word)).length;
  const groups = await Promise.all(
    words.map(async (search) => {
      const [tasks, docs] = await Promise.all([
        access.can('task.view') ? tasksApi.search(workspaceId, {}, { search, pageSize: 8 }) : { items: [] },
        access.can('doc.view') ? documentsApi.tree(workspaceId, search) : [],
      ]);
      return { tasks: tasks.items, docs };
    }),
  );
  const tasks = new Map(
    groups.flatMap((group) => group.tasks.filter((t) => access.canIn(t.spaceId, 'task.view')).map((task) => [task.id, task] as const)),
  );
  const docs = new Map(
    groups.flatMap((group) =>
      group.docs.filter((d) => !d.spaceId || access.canIn(d.spaceId, 'doc.view')).map((doc) => [doc.id, doc] as const),
    ),
  );
  const sources: Evidence[] = [];
  const base = '/w/' + encodeURIComponent(workspaceId);
  const rankedTasks = [...tasks.values()].sort((a, b) => score(b.title) - score(a.title)).slice(0, 5);
  await Promise.all(
    rankedTasks.map(async (task) => {
      const url = base + '/t/' + task.id;
      if (task.description?.trim()) sources.push({ kind: 'Task', title: task.title, url, quote: task.description });
      const comments = await commentsApi.list(workspaceId, task.id);
      for (const comment of comments) {
        if (score(comment.body) || task.metadata?.companyBrainQuestion === true)
          sources.push({
            kind: 'Comment',
            title: task.title + ' · ' + comment.authorName,
            url: url + '#comment-' + comment.id,
            quote: comment.body,
          });
      }
    }),
  );
  await Promise.all(
    [...docs.values()]
      .sort((a, b) => score(b.title) - score(a.title))
      .slice(0, 4)
      .map(async (doc) => {
        const full = await documentsApi.get({ workspaceId, documentId: doc.id });
        if (full.content.trim()) sources.push({ kind: 'Document', title: full.title, url: base + '/docs/' + doc.id, quote: full.content });
      }),
  );
  return sources
    .map((source) => {
      const passages = source.quote.split(/\n+/).filter((line) => line.trim());
      const quote = passages.sort((a, b) => score(b) - score(a))[0] ?? '';
      return { ...source, quote: quote.length > 500 ? quote.slice(0, 497) + '…' : quote, rank: score(source.title) + score(quote) };
    })
    .sort((a, b) => b.rank - a.rank || a.title.localeCompare(b.title) || a.url.localeCompare(b.url))
    .slice(0, 6);
}
