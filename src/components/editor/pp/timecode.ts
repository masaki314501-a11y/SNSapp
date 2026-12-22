/**
 * Premiere Pro 風の編集画面(2026-12-22 MASAKIさん「いい感じの見た目だった」→ 本実装。docs/premiere-style-editor-plan.md)の、
 * 時刻の出し方と、切れ目・マーカーの計算。
 */

/** 時:分:秒:コマ(Premiere と同じ形)。 */
export const timecode = (seconds: number, fps: number): string => {
  const frames = Math.max(0, Math.round(seconds * fps));
  const f = frames % fps;
  const total = Math.floor(frames / fps);
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(h)}:${two(m)}:${two(s)}:${two(f)}`;
};

/** 分:秒.1桁(字幕やマーカーの一覧の短い形)。 */
export const shortTime = (seconds: number): string => {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}.${Math.floor((s % 1) * 10)}`;
};

/** 今の秒の、前か次の切れ目(場面の境目)。無ければ null。 */
export const nextEdit = (edges: number[], current: number, direction: 1 | -1): number | null => {
  const sorted = [...new Set(edges)].sort((a, b) => a - b);
  const eps = 1e-3;
  if (direction > 0) return sorted.find((edge) => edge > current + eps) ?? null;
  return [...sorted].reverse().find((edge) => edge < current - eps) ?? null;
};

/** 場面の並び(再生順)から、動画の頭からの出る秒と長さ。 */
export const segmentSpans = <T extends { key: string; durationInSeconds: number }>(segments: T[]) => {
  let at = 0;
  return segments.map((segment) => {
    const span = { segment, start: at, end: at + segment.durationInSeconds };
    at = span.end;
    return span;
  });
};
