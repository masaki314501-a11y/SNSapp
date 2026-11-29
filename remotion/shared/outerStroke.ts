/** 縁の外側のもう1本の線(手本の型の強調・タイトル)。字(縁込み)を8方向へずらした影を重ねて、決まった太さの輪にする。無ければ元の filter のまま。 */
export const withOuterStroke = (filter: string | undefined, outer: { color: string; widthPx: number } | undefined): string | undefined => {
  if (!outer) return filter;
  const r = outer.widthPx;
  const d = Math.round(r * 0.7071 * 10) / 10;
  const ring = [
    [r, 0],
    [-r, 0],
    [0, r],
    [0, -r],
    [d, d],
    [d, -d],
    [-d, d],
    [-d, -d],
  ]
    .map(([x, y]) => `drop-shadow(${x}px ${y}px 0 ${outer.color})`)
    .join(" ");
  return filter && filter !== "none" ? `${filter} ${ring}` : ring;
};
