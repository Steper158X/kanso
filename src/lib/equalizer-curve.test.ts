import { expect, test } from "nsh/test";
import { curveThrough, gainPosition, scaleGains } from "./equalizer-curve";

test("gains map onto the height of the graph, held to its ends", () => {
  expect([12, 6, 0, -6, -12].map((gain) => gainPosition(gain, -12, 12))).toEqual([0, 0.25, 0.5, 0.75, 1]);
  expect([20, -20].map((gain) => gainPosition(gain, -15, 15))).toEqual([0, 1]);
  // A device that boosts further than it cuts.
  expect(gainPosition(0, -5, 15)).toBe(0.75);
  expect(gainPosition(0, 0, 0)).toBe(0.5);
});

test("the scale names both ends, zero and halfway", () => {
  expect(scaleGains(-12, 12)).toEqual([12, 6, 0, -6, -12]);
  expect(scaleGains(-15, 15)).toEqual([15, 7.5, 0, -7.5, -15]);
  expect(scaleGains(0, 12)).toEqual([12, 6, 0]);
});

test("the curve meets every handle and never goes past the ones beside it", () => {
  const points = [60, 20, 20, 110, 0, 55, 54].map((y, i) => ({ x: 15 + i * 30, y }));
  const curve = curveThrough(points);
  expect(curve.map((segment) => segment.to)).toEqual(points.slice(1));
  curve.forEach(({ c1, c2, to }, i) => {
    const from = points[i];
    for (let t = 0; t <= 1; t += 0.05) {
      const u = 1 - t;
      const y = u ** 3 * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t ** 3 * to.y;
      expect(y >= Math.min(from.y, to.y) - 1e-6 && y <= Math.max(from.y, to.y) + 1e-6).toBe(true);
    }
  });
  expect(curveThrough([{ x: 0, y: 1 }])).toEqual([]);
  expect(curveThrough([])).toEqual([]);
});
