import type { DocKind } from '@taskflow/shared-types';

/** Architecture diagrams in docs: a ```arch block, written as text and drawn by md2slides. */

export const ARCH_LANGUAGE = 'arch';

/** What a new diagram starts with: small, and it shows each part of the syntax once. */
export const ARCH_STARTER = `Users => Web app: HTTPS
Cloud {
  Web app [react] | frontend
  API [nodejs] | backend
  Postgres | data
  Redis | cache
}
Web app => API
API => Postgres
API -> Redis
GitHub Actions --> Web app, API: deploys`;

/** What can be added to Docs. A diagram is a page that holds one architecture diagram. */
export type NewDocKind = DocKind | 'diagram';

export const isArchLanguage = (language: string | undefined) => /^arch(itecture)?$/i.test(language?.trim() ?? '');

/** The diagram as page Markdown. A line of backticks would close the block early, so it can't hold one. */
export const archToMarkdown = (code: string) => `${ARCH_PREFIX}${code.replace(/^(\s*)`{3,}/gm, '$1')}\n\`\`\``;

/** What comes before the diagram's text in archToMarkdown, for telling a caret in one from the other. */
export const ARCH_PREFIX = '```arch\n';

/** The diagram's text when a page is one diagram and nothing else, or null. */
export function archPage(markdown: string): string | null {
  const text = markdown.trim();
  const match = /^```arch(?:itecture)?[ \t]*\n([\s\S]*?)(?:^|\n)```$/i.exec(text);
  const code = match?.[1];
  return code === undefined || /^\s*```/m.test(code) ? null : code;
}
