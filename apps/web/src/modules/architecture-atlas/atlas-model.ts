export const ATLAS_PREFIX = 'Architecture Atlas · ';
export const SERVICE_LIMIT = 40;

export interface Service {
  id: string;
  name: string;
  owner: string;
  repository: string;
  decision: string;
  decisionUrl: string;
  dependencies: string[];
}

export function newService(): Service {
  return { id: crypto.randomUUID(), name: '', owner: '', repository: '', decision: '', decisionUrl: '', dependencies: [] };
}

export function validLink(value: string) {
  if (!value) return true;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

export function decodeSystem(content: string): Service[] {
  const data = JSON.parse(content);
  if (data.version !== 1 || !Array.isArray(data.services) || !data.services.length || data.services.length > SERVICE_LIMIT)
    throw Error('Invalid system');
  const services: Service[] = data.services;
  const ids = new Set(services.map((s) => s.id));
  if (
    ids.size !== services.length ||
    services.some(
      (s) =>
        typeof s.id !== 'string' ||
        !s.id ||
        typeof s.name !== 'string' ||
        !s.name.trim() ||
        s.name.length > 80 ||
        [s.owner, s.repository, s.decision, s.decisionUrl].some((v) => typeof v !== 'string') ||
        !validLink(s.repository) ||
        !validLink(s.decisionUrl) ||
        !Array.isArray(s.dependencies) ||
        s.dependencies.some((id) => !ids.has(id) || id === s.id),
    )
  )
    throw Error('Invalid service');
  return services;
}

// Use generated node IDs and encode punctuation so labels cannot introduce Mermaid syntax.
export function diagramSource(services: Service[]) {
  const index = new Map(services.map((s, i) => [s.id, i]));
  const lines = ['flowchart LR'];
  for (const [i, s] of services.entries()) {
    const label = s.name.replace(/[^\p{L}\p{N} ]/gu, (ch) => '#' + ch.codePointAt(0) + ';');
    lines.push('  svc' + i + '["' + label + '"]');
    for (const dependency of s.dependencies) lines.push('  svc' + i + ' --> svc' + index.get(dependency));
  }
  return lines.join('\n');
}
