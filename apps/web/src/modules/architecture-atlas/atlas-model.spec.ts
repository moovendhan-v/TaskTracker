import { describe, expect, it } from 'vitest';
import { decodeSystem, diagramSource, newService } from './atlas-model';

describe('system diagrams', () => {
  const api = { ...newService(), name: 'API' };
  const web = { ...newService(), name: 'Web "client"', dependencies: [api.id] };
  const encode = (services: unknown) => JSON.stringify({ version: 1, services });

  it('renders edges from the consumer to the dependency and escapes labels', () => {
    const source = diagramSource(decodeSystem(encode([web, api])));
    expect(source).toContain('svc0 --> svc1');
    expect(source).toContain('Web #34;client#34;');
  });

  it('rejects missing nodes, duplicate IDs and unsafe links in stored documents', () => {
    expect(() => decodeSystem(encode([web]))).toThrow();
    expect(() => decodeSystem(encode([api, api]))).toThrow();
    expect(() => decodeSystem(encode([{ ...api, repository: 'file:///etc/hosts' }]))).toThrow();
  });
});
