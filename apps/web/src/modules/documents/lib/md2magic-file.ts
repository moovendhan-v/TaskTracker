import { CHAT_USER_MENTION } from '@taskflow/shared-types';
import { cardKey } from './md2magic-cards';
import { parseTaskEmbed, splitMentions, TASK_LIST_LABELS, type TaskEmbed } from './task-embeds';

export type Md2MagicFile = {
  type: 'md2magic:file';
  text: string;
  name: string;
  app: 'docs' | 'slides';
};

const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/**
 * A page as Md2Magic shows it, with the tasks that it names. Their blocks become links to cards that
 * are handed over beside the text (use-md2magic-cards). Ids of people stay here.
 */
export function md2magicFile(title: string, content: string): { file: Md2MagicFile; embeds: TaskEmbed[]; mentions: number[] } {
  const name = title.trim() || 'Untitled';
  const settings = FRONTMATTER.exec(content)?.[1];
  // Settings at the top are how md2slides starts a deck, unless they name another app.
  const app = settings !== undefined && !/^app:\s*["']?md2(?:docs|arch)/m.test(settings) ? 'slides' : 'docs';
  const { text, embeds, mentions } = withoutTaskFlow(content, app);
  // The title is a field of its own in TaskFlow.
  const titled = settings !== undefined || /^\s*#[ \t]/.test(content);
  return { file: { type: 'md2magic:file', text: titled ? text : `# ${name}\n\n${text}`, name, app }, embeds, mentions };
}

function withoutTaskFlow(content: string, app: Md2MagicFile['app']) {
  let fence = '';
  let open = false;
  const embeds: TaskEmbed[] = [];
  const mentions: number[] = [];
  const lines: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && !fence) fence = mark;
    else if (mark && mark.startsWith(fence) && line.trim() === mark) fence = '';
    if (fence || mark) {
      lines.push(line);
      continue;
    }
    const embed = parseTaskEmbed(line);
    if (embed) {
      open = true;
      const words = embed.kind === 'task' ? `Task #${embed.number}` : TASK_LIST_LABELS[embed.preset];
      // Slides are drawn by md2slides, which has no cards.
      if (app === 'slides') lines.push(embed.kind === 'task' ? words : `${words}: see this page in TaskFlow`);
      else {
        embeds.push(embed);
        // A line of its own, whatever stands beside the block.
        lines.push('', `[${words}](#card-${cardKey(embed)})`, '');
      }
    } else if (open && line.trim() === ':::') {
      open = false;
    } else {
      if (app === 'docs') mentions.push(...splitMentions(line).flatMap((part) => (part.type === 'mention' ? [part.number] : [])));
      lines.push(line.replace(new RegExp(CHAT_USER_MENTION.source, 'g'), '@someone'));
    }
  }
  return { text: lines.join('\n'), embeds, mentions };
}
