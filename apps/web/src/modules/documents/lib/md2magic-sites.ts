/**
 * Where Md2Magic and its four apps are. They draw a doc's diagrams, slides, databases and APIs in
 * frames. Whoever runs TaskFlow can point them at their own copies, or turn them off
 * (MD2MAGIC_SITES of the web container, which also puts them in the page's frame-src).
 */
export interface Md2MagicSites {
  hub: string;
  arch: string;
  slides: string;
  db: string;
  api: string;
}

const ORDER = ['hub', 'arch', 'slides', 'db', 'api'] as const satisfies readonly (keyof Md2MagicSites)[];

/** The addresses from /md2magic.json, in the order above. Null: turned off, or not five safe addresses. */
export function readMd2MagicSites(settings: unknown): Md2MagicSites | null {
  const text = (settings as { sites?: unknown } | null)?.sites;
  if (typeof text !== 'string') return null;
  const origins = text.trim().split(/\s+/).map(originOf);
  if (origins.length !== ORDER.length || origins.includes(null)) return null;
  return Object.fromEntries(ORDER.map((name, index) => [name, origins[index]])) as unknown as Md2MagicSites;
}

function originOf(address: string): string | null {
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  return url.protocol === 'https:' || (url.protocol === 'http:' && local) ? url.origin : null;
}
