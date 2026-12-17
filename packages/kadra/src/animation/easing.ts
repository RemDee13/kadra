export interface CubicBezier {
  readonly type: 'cubic-bezier';
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/**
 * How a value moves between two points: a CSS curve by name, a custom cubic-bezier,
 * or `hold`, which keeps the first value until the next point.
 */
export type Easing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'hold' | CubicBezier;

type Points = readonly [x1: number, y1: number, x2: number, y2: number];

const NAMED_CURVES: Readonly<Record<'ease-in' | 'ease-out' | 'ease-in-out', Points>> = {
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
};

/** A custom curve with the meaning of CSS `cubic-bezier(x1, y1, x2, y2)`. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): CubicBezier {
  const curve: CubicBezier = { type: 'cubic-bezier', x1, y1, x2, y2 };
  assertCurve(curve);
  return curve;
}

// As in CSS: outside 0…1 on x the curve stops being a function of time.
function assertCurve({ x1, y1, x2, y2 }: CubicBezier): void {
  if (![x1, y1, x2, y2].every(Number.isFinite) || x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) {
    throw new RangeError(
      `cubic-bezier(${String(x1)}, ${String(y1)}, ${String(x2)}, ${String(y2)}): ` +
        'x1 and x2 must be between 0 and 1, and every point must be a finite number',
    );
  }
}

/** Progress 0…1 between two points → eased progress. */
export function ease(easing: Easing, progress: number): number {
  const t = Math.min(1, Math.max(0, progress));
  if (easing === 'linear') return t;
  if (easing === 'hold') return 0;
  if (typeof easing === 'string') return solveCubicBezier(NAMED_CURVES[easing], t);
  assertCurve(easing);
  return solveCubicBezier([easing.x1, easing.y1, easing.x2, easing.y2], t);
}

/** y of a cubic-bezier at x = t: Newton's method, bisection when it stalls. */
export function solveCubicBezier([x1, y1, x2, y2]: Points, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const curve = (a: number, b: number, s: number) =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3;
  const slope = (a: number, b: number, s: number) =>
    3 * a * (1 - s) ** 2 + 6 * (b - a) * s * (1 - s) + 3 * (1 - b) * s ** 2;

  let s = t;
  for (let i = 0; i < 8; i += 1) {
    const error = curve(x1, x2, s) - t;
    if (Math.abs(error) < 1e-7) return curve(y1, y2, s);
    const d = slope(x1, x2, s);
    if (Math.abs(d) < 1e-6) break;
    s -= error / d;
  }
  let low = 0;
  let high = 1;
  s = t;
  for (let i = 0; i < 40; i += 1) {
    const x = curve(x1, x2, s);
    if (Math.abs(x - t) < 1e-7) break;
    if (x < t) low = s;
    else high = s;
    s = (low + high) / 2;
  }
  return curve(y1, y2, s);
}
