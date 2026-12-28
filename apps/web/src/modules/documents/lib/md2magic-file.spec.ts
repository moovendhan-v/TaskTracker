import { describe, expect, it } from 'vitest';
import { md2magicFile as read } from './md2magic-file';

const md2magicFile = (title: string, content: string) => read(title, content).file;

describe('md2magicFile', () => {
  it('puts the title above a page that has none, and keeps one that is there', () => {
    expect(md2magicFile('Plan', 'Text')).toEqual({ type: 'md2magic:file', text: '# Plan\n\nText', name: 'Plan', app: 'docs' });
    expect(md2magicFile('Plan', '# The plan\n\nText').text).toBe('# The plan\n\nText');
    expect(md2magicFile('  ', '').text).toBe('# Untitled\n\n');
  });

  it('shows a page with deck settings as slides', () => {
    const deck = '---\ntheme: dark\n---\n# One\n\n---\n\n# Two';
    expect(md2magicFile('Talk', deck)).toMatchObject({ app: 'slides', text: deck });
    expect(md2magicFile('Page', '---\napp: md2docs\n---\n# One').app).toBe('docs');
    // A line between two parts is not the start of a deck.
    expect(md2magicFile('Page', 'One\n\n---\n\nTwo').app).toBe('docs');
  });

  it('links task blocks to their cards, says which tasks it names, and sends no ids of people', () => {
    const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
    const { file, embeds, mentions } = read('Plan', `# Plan\n\n:::task 7\n:::\n\n:::tasks overdue limit=3\n:::\n\nAsk @{${id}} about #12 and \`#13\``);
    expect(file.text.replace(/\n{2,}/g, '\n\n')).toBe('# Plan\n\n[Task #7](#card-task-7)\n\n[Overdue tasks](#card-tasks-overdue-3)\n\nAsk @someone about #12 and `#13`');
    expect(embeds).toEqual([{ kind: 'task', number: 7 }, { kind: 'tasks', preset: 'overdue', limit: 3 }]);
    expect(mentions).toEqual([12]);
  });

  it('writes task blocks on slides in words, because md2slides has no cards', () => {
    const { file, embeds, mentions } = read('Talk', '---\ntheme: dark\n---\n# One\n:::task 7\n:::\n:::tasks mine\n:::\n#12');
    expect(file.text).toBe('---\ntheme: dark\n---\n# One\nTask #7\nMy open tasks: see this page in TaskFlow\n#12');
    expect([...embeds, ...mentions]).toEqual([]);
  });

  it('leaves code and diagrams alone', () => {
    const page = '# Plan\n\n```arch\nA => B: HTTPS\n```\n\n````md\n```\n:::task 7\n:::\n```\n````';
    expect(md2magicFile('Plan', page).text).toBe(page);
  });
});
