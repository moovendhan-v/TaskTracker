import type { Md2MagicSites } from './md2magic-sites';

/** The app that draws a code block. */
export type DrawingApp = Exclude<keyof Md2MagicSites, 'hub'>;

const APP_OF = new Map<string, DrawingApp>(Object.entries({ md2arch: 'arch', md2slides: 'slides', dbml: 'db', openapi: 'api', swagger: 'api' }));

export const DRAWING_LABELS: Record<DrawingApp, string> = { arch: 'Diagram', slides: 'Slides', db: 'Database', api: 'API' };

/** Which app draws a code block in this language, if any. */
export const drawingAppOf = (language: string | undefined): DrawingApp | undefined => APP_OF.get(language?.trim().split(/\s/)[0]?.toLowerCase() ?? '');

/** A code block that its own content can't close: slides have code blocks of their own. */
export function fenced(language: string, code: string): string {
  const longest = Math.max(2, ...[...code.matchAll(/^\s*(`{3,})/gm)].map((match) => match[1]!.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${language}\n${code}\n${fence}`;
}

/** What the app gets to show: a block in the page, or all of it over the whole window, from one slide or endpoint on. */
export function drawing(app: DrawingApp, code: string, large?: { index?: number }) {
  // Databases and APIs open with all their pages, and are told apart by a file name.
  const whole = large && (app === 'db' || app === 'api');
  return {
    type: 'md2magic:show',
    name: whole ? (app === 'db' ? 'database.dbml' : 'openapi.yaml') : DRAWING_LABELS[app],
    md: app === 'arch' ? `## ${DRAWING_LABELS.arch}\n\n${fenced('md2arch', code)}` : code,
    mode: large ? 'present' : 'view',
    ...(large?.index !== undefined && { index: large.index }),
    ...(whole && { whole }),
  };
}

/** The languages that the visual editor can add, each with a small example to start from. */
export const DRAWING_STARTERS = {
  dbml: `// Say why each table is there: that is what people look for.
Table customer {
  id uuid [pk]
  email text [not null, unique]
  Note: 'Someone who has ordered at least once'
}

Table order {
  id uuid [pk]
  customer_id uuid [not null, ref: > customer.id]
  status text [not null, note: 'open, paid or sent']
  Note: 'One purchase. It is never deleted, because invoices point to it'
}`,
  openapi: `openapi: 3.1.0
info:
  title: Orders API
  version: 1.0.0
paths:
  /orders:
    get:
      summary: List orders
      responses:
        "200":
          description: The newest orders first
    post:
      summary: Place an order
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [product]
              properties:
                product: { type: string, example: Notebook }
                quantity: { type: integer, example: 2 }
      responses:
        "201":
          description: The order was placed`,
  md2slides: `# Our plan
What we do next, and why

---

## Three steps

- Talk to five customers
- Build the smallest version
- Measure for two weeks

---

## Thank you
Questions?`,
} as const;
export type DrawingLanguage = keyof typeof DRAWING_STARTERS;
