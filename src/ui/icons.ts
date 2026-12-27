import { svgEl } from './dom';

function strokeIcon(
  size: number,
  children: readonly SVGElement[],
  className?: string,
): SVGSVGElement {
  const attrs: Record<string, string | number> = {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 2,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  };
  if (className !== undefined) {
    attrs['class'] = className;
  }
  return svgEl('svg', attrs, children);
}

export function createLogoMark(): SVGSVGElement {
  return svgEl(
    'svg',
    {
      viewBox: '0 0 32 32',
      width: 28,
      height: 28,
      fill: 'none',
      class: 'brand-mark',
      'aria-hidden': 'true',
    },
    [
      svgEl('rect', { width: 32, height: 32, rx: 8, fill: '#0f766e' }),
      svgEl('rect', {
        x: 6,
        y: 7,
        width: 20,
        height: 18,
        rx: 3,
        fill: '#ffffff',
        'fill-opacity': 0.96,
      }),
      svgEl('rect', {
        x: 6,
        y: 7,
        width: 20,
        height: 5.5,
        rx: 2.5,
        fill: '#134e4a',
        'fill-opacity': 0.16,
      }),
      svgEl('line', {
        x1: 6,
        y1: 12.5,
        x2: 26,
        y2: 12.5,
        stroke: '#0f766e',
        'stroke-width': 1.5,
        'stroke-opacity': 0.35,
      }),
      svgEl('line', {
        x1: 13,
        y1: 12.5,
        x2: 13,
        y2: 25,
        stroke: '#0f766e',
        'stroke-width': 1.4,
        'stroke-opacity': 0.28,
      }),
      svgEl('line', {
        x1: 6,
        y1: 18.75,
        x2: 26,
        y2: 18.75,
        stroke: '#0f766e',
        'stroke-width': 1.4,
        'stroke-opacity': 0.28,
      }),
      svgEl('path', {
        d: 'M16.5 19.2L19.1 21.8L23.5 15.8',
        stroke: '#0f766e',
        'stroke-width': 2.4,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    ],
  );
}

export function iconUpload(size = 24): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }),
    svgEl('polyline', { points: '17 8 12 3 7 8' }),
    svgEl('line', { x1: 12, y1: 3, x2: 12, y2: 15 }),
  ]);
}

export function iconShield(size = 14): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }),
    svgEl('path', { d: 'm9 12 2 2 4-4' }),
  ]);
}

export function iconSun(size = 16): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('circle', { cx: 12, cy: 12, r: 4 }),
    svgEl('path', { d: 'M12 2v2' }),
    svgEl('path', { d: 'M12 20v2' }),
    svgEl('path', { d: 'm4.93 4.93 1.41 1.41' }),
    svgEl('path', { d: 'm17.66 17.66 1.41 1.41' }),
    svgEl('path', { d: 'M2 12h2' }),
    svgEl('path', { d: 'M20 12h2' }),
    svgEl('path', { d: 'm6.34 17.66-1.41 1.41' }),
    svgEl('path', { d: 'm19.07 4.93-1.41 1.41' }),
  ]);
}

export function iconMoon(size = 16): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z' }),
  ]);
}

export function iconDownload(size = 15): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }),
    svgEl('polyline', { points: '7 10 12 15 17 10' }),
    svgEl('line', { x1: 12, y1: 15, x2: 12, y2: 3 }),
  ]);
}

export function iconCopy(size = 14): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('rect', { width: 14, height: 14, x: 8, y: 8, rx: 2, ry: 2 }),
    svgEl('path', { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' }),
  ]);
}

export function iconFileJson(size = 14): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }),
    svgEl('polyline', { points: '14 2 14 8 20 8' }),
    svgEl('path', { d: 'M10 12a1 1 0 0 0-1 1v1a1 1 0 0 1-1 1 1 1 0 0 1 1 1v1a1 1 0 0 0 1 1' }),
    svgEl('path', {
      d: 'M14 18a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1 1 1 0 0 1-1-1v-1a1 1 0 0 0-1-1',
    }),
  ]);
}

export function iconCheck(size = 15): SVGSVGElement {
  return strokeIcon(size, [svgEl('polyline', { points: '20 6 9 17 4 12' })]);
}

export function iconAlert(size = 16): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('path', {
      d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z',
    }),
    svgEl('line', { x1: 12, y1: 9, x2: 12, y2: 13 }),
    svgEl('line', { x1: 12, y1: 17, x2: 12.01, y2: 17 }),
  ]);
}

export function iconX(size = 14): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('line', { x1: 18, y1: 6, x2: 6, y2: 18 }),
    svgEl('line', { x1: 6, y1: 6, x2: 18, y2: 18 }),
  ]);
}

export function iconSearch(size = 14): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('circle', { cx: 11, cy: 11, r: 8 }),
    svgEl('line', { x1: 21, y1: 21, x2: 16.65, y2: 16.65 }),
  ]);
}

export function iconSparkles(size = 14): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('path', {
      d: 'm12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z',
    }),
  ]);
}

export function iconRotateCcw(size = 14): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M3 12a9 9 0 1 0 3-6.7L3 8' }),
    svgEl('path', { d: 'M3 3v5h5' }),
  ]);
}

export function iconChevron(size = 14, up = false): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('polyline', { points: up ? '18 15 12 9 6 15' : '6 9 12 15 18 9' }),
  ]);
}

export function iconTrash(size = 14): SVGSVGElement {
  return strokeIcon(size, [
    svgEl('polyline', { points: '3 6 5 6 21 6' }),
    svgEl('path', {
      d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
    }),
  ]);
}
