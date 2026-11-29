/** Line icons (24×24, stroked), drawn as SVG elements: no markup strings, nothing from the network. */
const PATHS = {
  camera: ['M4 8h3l2-3h6l2 3h3v11H4z', 'M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
  crop: ['M6 2v14h14', 'M2 6h14v14'],
  target: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 3v3', 'M12 18v3', 'M3 12h3', 'M18 12h3'],
  video: ['M3 7h12v10H3z', 'M15 10l6-3v10l-6-3'],
  quote: ['M7 7h4v4c0 3-2 5-4 6', 'M15 7h4v4c0 3-2 5-4 6'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  minus: ['M6 12h12'],
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  pen: ['M4 20l4-1 11-11-3-3L5 16z'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13'],
  check: ['M5 12l5 5 9-10'],
  bot: ['M5 9h14v10H5z', 'M12 5v4', 'M9 14h.01', 'M15 14h.01', 'M2 13v3', 'M22 13v3'],
  copy: ['M8 8h12v12H8z', 'M4 16V4h12'],
  external: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v6H4V6h6'],
  stop: ['M7 7h10v10H7z'],
  alert: ['M12 3l10 18H2z', 'M12 10v5', 'M12 18h.01'],
  layers: ['M12 3l9 5-9 5-9-5z', 'M3 13l9 5 9-5'],
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, size = 16): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', width: String(size), height: String(size), fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(key, value);
  for (const d of PATHS[name]) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}
