/** Where the equalizer's graph draws things: gains to heights, and the curve through the handles. */

export type Point = { x: number; y: number };
/** A cubic Bézier curve from the point before it to `to`. */
export type Segment = { c1: Point; c2: Point; to: Point };

/** How far down the scale a gain sits: 0 at `max`, 1 at `min`. */
export function gainPosition(gain: number, min: number, max: number): number {
  if (max <= min) return 0.5;
  return Math.min(1, Math.max(0, (max - gain) / (max - min)));
}

/** The gains with a line on the scale, from the top: both ends, no boost at all, and halfway to each. */
export function scaleGains(min: number, max: number): number[] {
  return [...new Set([max, max / 2, 0, min / 2, min])]
    .filter((gain) => gain >= min && gain <= max)
    .sort((a, b) => b - a);
}

/**
 * A smooth curve through `points` (left to right) that never swings past them, so that it peaks
 * at the handles and shows no gain that is not set (a monotone cubic, after Fritsch and Carlson).
 */
export function curveThrough(points: readonly Point[]): Segment[] {
  const last = points.length - 1;
  if (last < 1) return [];
  const slopes = points.slice(1).map((point, i) => (point.y - points[i].y) / (point.x - points[i].x));
  const tangents = points.map((_, i) => {
    if (i === 0) return slopes[0];
    if (i === last) return slopes[last - 1];
    const [before, after] = [slopes[i - 1], slopes[i]];
    // The harmonic mean keeps the curve between its points; a peak or a dip is level.
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return slopes.map((_, i) => {
    const [from, to] = [points[i], points[i + 1]];
    const third = (to.x - from.x) / 3;
    return {
      c1: { x: from.x + third, y: from.y + tangents[i] * third },
      c2: { x: to.x - third, y: to.y - tangents[i + 1] * third },
      to,
    };
  });
}
