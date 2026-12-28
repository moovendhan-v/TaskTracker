import { describe, expect, it } from 'vitest';
import { drawing, drawingAppOf, fenced } from './md2magic-blocks';

describe('blocks that Md2Magic draws', () => {
  it('knows the languages, and leaves all other code alone', () => {
    expect(['md2arch', 'md2slides', 'dbml', 'openapi', 'Swagger', 'yaml', 'arch', 'constructor', undefined].map(drawingAppOf)).toEqual(['arch', 'slides', 'db', 'api', 'api', undefined, undefined, undefined, undefined]);
  });

  it('writes a code block that its content cannot close', () => {
    expect(fenced('dbml', 'Table a {}')).toBe('```dbml\nTable a {}\n```');
    expect(fenced('md2slides', '# One\n\n```ts\na();\n```')).toBe('````md2slides\n# One\n\n```ts\na();\n```\n````');
  });

  it('says what to show, in the page and large', () => {
    expect(drawing('db', 'Table a {}')).toEqual({ type: 'md2magic:show', name: 'Database', md: 'Table a {}', mode: 'view' });
    expect(drawing('db', 'Table a {}', {})).toMatchObject({ name: 'database.dbml', mode: 'present', whole: true });
    expect(drawing('api', 'openapi: 3.1.0', { index: 2 })).toMatchObject({ name: 'openapi.yaml', whole: true, index: 2 });
    expect(drawing('arch', 'a -> b', {})).toEqual({ type: 'md2magic:show', name: 'Diagram', md: '## Diagram\n\n```md2arch\na -> b\n```', mode: 'present' });
  });
});
