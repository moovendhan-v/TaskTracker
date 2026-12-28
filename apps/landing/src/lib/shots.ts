/**
 * Product screenshots in public/shots: `<name>.webp` at full width, plus `<name>-<w>.webp` copies so
 * phones and tablets download a size that fits their screen (`srcSet` + `sizes`).
 */
const SHOTS = {
  'app-home': { width: 1920, height: 1200, smaller: [640, 960, 1280] },
  'app-list': { width: 1400, height: 1065, smaller: [640, 960] },
  'app-sprints': { width: 1400, height: 1065, smaller: [640, 960] },
  'app-timeline': { width: 1400, height: 1065, smaller: [640, 960] },
  'app-timesheets': { width: 1400, height: 1065, smaller: [640, 960] },
  'app-office': { width: 1400, height: 771, smaller: [640, 960] },
  'app-chat': { width: 1400, height: 1065, smaller: [640, 960] },
  'app-bugs': { width: 1400, height: 565, smaller: [640, 960] },
  'app-calendar': { width: 1400, height: 1065, smaller: [640, 960] },
  'app-md2magic': { width: 1180, height: 900, smaller: [640, 960] },
  bug: { width: 1280, height: 720, smaller: [640, 960] },
  extension: { width: 1280, height: 720, smaller: [640, 960] },
  widget: { width: 1280, height: 720, smaller: [640, 960] },
} as const;

export type ShotName = keyof typeof SHOTS;

/** `src`, `srcSet`, `width` and `height` for an `<img>` of the named screenshot. */
export function shot(name: ShotName) {
  const { width, height, smaller } = SHOTS[name];
  const src = `/shots/${name}.webp`;
  const srcSet = [...smaller.map((w) => `/shots/${name}-${w}.webp ${w}w`), `${src} ${width}w`].join(', ');
  return { src, srcSet, width, height };
}

/** Page content is at most 72rem (1152px) wide, minus the page padding. */
export const SIZES = {
  full: '(min-width: 1152px) 1104px, calc(100vw - 32px)',
  /** Two thirds of the content width on large screens (wide bento cards). */
  twoThirds: '(min-width: 1152px) 728px, (min-width: 1024px) 66vw, calc(100vw - 32px)',
  /** One third on large screens. */
  third: '(min-width: 1152px) 360px, (min-width: 1024px) 33vw, calc(100vw - 32px)',
  /** One half on large screens (spotlights). */
  half: '(min-width: 1152px) 532px, (min-width: 1024px) 50vw, calc(100vw - 32px)',
} as const;
