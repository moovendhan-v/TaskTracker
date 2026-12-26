import { CHAT_USER_MENTION } from '@taskflow/shared-types';
import { parseTaskEmbed, TASK_LIST_LABELS } from './task-embeds';

export interface Md2MagicFile {
  type: 'md2magic:file';
  text: string;
  name: string;
  app: 'docs' | 'slides';
  dark: boolean;
}

const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/**
 * A page as Md2Magic shows it. What only TaskFlow knows becomes plain words: Md2Magic can't look up
 * tasks and people, and their ids stay here.
 */
export function md2magicFile(title: string, content: string, dark: boolean): Md2MagicFile {
  const name = title.trim() || 'Untitled';
  const settings = FRONTMATTER.exec(content)?.[1];
  // Settings at the top are how md2slides starts a deck, unless they name another app.
  const app = settings !== undefined && !/^app:\s*["']?md2(?:docs|arch)/m.test(settings) ? 'slides' : 'docs';
  const text = withoutTaskFlow(content);
  // The title is a field of its own in TaskFlow.
  const titled = settings !== undefined || /^\s*#[ \t]/.test(content);
  return { type: 'md2magic:file', text: titled ? text : `# ${name}\n\n${text}`, name, app, dark };
}

function withoutTaskFlow(content: string): string {
  let fence = '';
  let embed = false;
  const lines: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && !fence) fence = mark;
    else if (mark && mark.startsWith(fence) && line.trim() === mark) fence = '';
    if (fence || mark) {
      lines.push(line);
      continue;
    }
    const found = parseTaskEmbed(line);
    if (found) {
      embed = true;
      lines.push(found.kind === 'task' ? `Task #${found.number}` : `${TASK_LIST_LABELS[found.preset]}: see this page in TaskFlow`);
    } else if (embed && line.trim() === ':::') {
      embed = false;
    } else {
      lines.push(line.replace(new RegExp(CHAT_USER_MENTION.source, 'g'), '@someone'));
    }
  }
  return lines.join('\n');
}
