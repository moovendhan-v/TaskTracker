import { useEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { diagramSource, type Service } from './atlas-model';

export function SystemDiagram({ services, selected, onSelect }: { services: Service[]; selected: string; onSelect: (id: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);
  const source = diagramSource(services);
  useEffect(() => {
    let active = true;
    async function render() {
      const { default: mermaid } = await import('mermaid');
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        htmlLabels: false,
        theme: 'base',
        themeVariables: {
          primaryColor: '#e7f3f1',
          primaryTextColor: '#153a39',
          primaryBorderColor: '#46918a',
          lineColor: '#678786',
          fontFamily: 'system-ui',
        },
        flowchart: { curve: 'basis', nodeSpacing: 40, rankSpacing: 45 },
      });
      const result = await mermaid.render('atlas-' + crypto.randomUUID(), source);
      if (!active || !host.current) return;
      const svg = DOMPurify.sanitize(result.svg, { USE_PROFILES: { svg: true, svgFilters: true }, RETURN_DOM_FRAGMENT: true });
      if (!svg) throw new Error('Unable to render diagram');
      for (const node of svg.querySelectorAll<SVGGElement>('g.node')) {
        const match = /(?:^|-)flowchart-svc(\d+)-/.exec(node.id);
        if (match) node.dataset.serviceIndex = match[1]!;
      }
      host.current.replaceChildren(svg);
      setError(false);
    }
    void render().catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
    };
  }, [source]);

  const selectedIndex = services.findIndex((s) => s.id === selected);
  return (
    <div className="atlas-canvas">
      <style>{`.atlas-canvas [data-service-index="${selectedIndex}"] rect { stroke: #19665e !important; stroke-width: 3px !important; fill: #c9e8e2 !important; }`}</style>
      {error ? <p role="alert">Diagram unavailable. Select a service below to explore its dependencies.</p> : null}
      <div
        ref={host}
        role="group"
        aria-label="System dependency diagram"
        onClick={(event) => {
          const node = (event.target as Element).closest('[data-service-index]');
          const service = node && services[Number(node.getAttribute('data-service-index'))];
          if (service) onSelect(service.id);
        }}
      />
    </div>
  );
}
