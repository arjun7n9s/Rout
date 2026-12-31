// The arithmetic of speed ramps.

/** When every moment of the source is shown, if it runs at these speeds. */
export function retimed(points: Array<[number, number]>, length: number): Array<[number, number]> {
  const steps = Math.min(90, Math.max(12, Math.ceil(length * 12)));
  const speedAt = (time: number): number => {
    const next = points.findIndex(([at]) => at > time);
    if (next < 0) {
      return points.at(-1)?.[1] ?? 1;
    }
    if (next === 0) {
      return points[0][1];
    }
    const [[a, from], [b, to]] = [points[next - 1], points[next]];
    const t = (time - a) / (b - a);
    return from + (to - from) * t * t * (3 - 2 * t);
  };
  const out: Array<[number, number]> = [[0, 0]];
  for (let i = 1, shown = 0; i <= steps; i++) {
    const [a, b] = [((i - 1) / steps) * length, (i / steps) * length];
    // Halfway is close enough on pieces this short.
    shown += (b - a) / Math.min(16, Math.max(0.08, speedAt((a + b) / 2)));
    out.push([b, shown]);
  }
  return out;
}
