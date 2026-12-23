/**
 * タイムラインで物(オブジェクト)・効果音を、ドラッグで動かす・端で長さを変える時の計算(2026-12-23 操作感アップ)。
 * 画面の部品(ExtraTracks.tsx・AudioTracks.tsx)から使う。画面に触らない計算だけをここに置く(試験しやすくするため)。
 */
import type { ObjectItem } from "@/components/editor/objects/objectModel";

/** 吸着(スナップ)する距離(画面のpx)。拡大率で秒に直して使う。 */
export const SNAP_PIXELS = 8;
/** 一番短い長さ(秒)。端を縮めても、これより短くはしない。 */
export const MIN_SPAN_SECONDS = 0.1;
/** 指(タッチ)で動かす時は、この時間だけ押し続けてから動き始める(押しただけ・軽く触れただけで動かないように)。 */
export const TOUCH_HOLD_MS = 350;

const r2 = (value: number) => Math.round(value * 100) / 100;

/** 近い吸着先があればその秒、無ければ元の秒。thresholdSeconds より遠い物には寄せない。 */
export const snapSeconds = (
  value: number,
  targets: number[],
  thresholdSeconds: number,
): number => {
  let best = value;
  let bestDistance = thresholdSeconds;
  for (const target of targets) {
    const distance = Math.abs(target - value);
    if (distance <= bestDistance) {
      best = target;
      bestDistance = distance;
    }
  }
  return best;
};

/**
 * 区間を動かす(長さは変えない)。始まりか終わりのどちらか近い方を吸着先に寄せる。
 * min〜max の外には出さない(場面の物は場面の始まりより前へ出さない)。
 */
export const moveSpan = (
  span: { start: number; end: number | null },
  deltaSeconds: number,
  limits: { min: number; max: number },
  snap: { targets: number[]; thresholdSeconds: number } | null,
): { start: number; end: number | null } => {
  const length = span.end === null ? null : span.end - span.start;
  let start = span.start + deltaSeconds;
  if (snap) {
    const snappedStart = snapSeconds(
      start,
      snap.targets,
      snap.thresholdSeconds,
    );
    const snappedEnd =
      length === null
        ? null
        : snapSeconds(start + length, snap.targets, snap.thresholdSeconds);
    const startShift = snappedStart - start;
    const endShift =
      snappedEnd === null ? 0 : snappedEnd - (start + (length ?? 0));
    if (
      startShift !== 0 &&
      (endShift === 0 || Math.abs(startShift) <= Math.abs(endShift))
    )
      start = snappedStart;
    else if (endShift !== 0) start += endShift;
  }
  const maxStart =
    length === null ? limits.max : Math.max(limits.min, limits.max - length);
  start = Math.min(Math.max(start, limits.min), maxStart);
  return { start: r2(start), end: length === null ? null : r2(start + length) };
};

/** 区間の片方の端を動かす(もう片方は動かさない)。 */
export const trimSpan = (
  span: { start: number; end: number },
  edge: "start" | "end",
  deltaSeconds: number,
  limits: { min: number; max: number },
  snap: { targets: number[]; thresholdSeconds: number } | null,
): { start: number; end: number } => {
  const snapOf = (value: number) =>
    snap ? snapSeconds(value, snap.targets, snap.thresholdSeconds) : value;
  if (edge === "start") {
    const start = Math.min(
      Math.max(snapOf(span.start + deltaSeconds), limits.min),
      span.end - MIN_SPAN_SECONDS,
    );
    return { start: r2(start), end: span.end };
  }
  const end = Math.max(
    Math.min(snapOf(span.end + deltaSeconds), limits.max),
    span.start + MIN_SPAN_SECONDS,
  );
  return { start: span.start, end: r2(end) };
};

/** 物の時刻(動画の先頭からの秒)を、保存している形(場面の物は場面の始まりからの秒)に直す。 */
export const objectTimingPatch = (
  item: Pick<ObjectItem, "startSeconds" | "raw">,
  start: number,
  end: number | null,
) => {
  const offset = item.startSeconds - item.raw.startOffsetSeconds;
  return {
    startOffsetSeconds: r2(Math.max(0, start - offset)),
    ...(end === null
      ? {}
      : { durationInSeconds: r2(Math.max(MIN_SPAN_SECONDS, end - start)) }),
  };
};

/** 物が動ける範囲(場面の物は、その場面の始まりより前へは出さない)。 */
export const objectLimitsOf = (
  item: Pick<ObjectItem, "startSeconds" | "raw">,
  totalSeconds: number,
) => ({
  min: Math.max(0, item.startSeconds - item.raw.startOffsetSeconds),
  max: totalSeconds,
});

/** 吸着先: 再生位置・場面の切れ目・ほかの物の端・効果音の始まり(自分自身の端は除く)。 */
export const snapTargetsOf = (params: {
  playheadSeconds: number;
  cutSeconds: number[];
  objects: { id: string; startSeconds: number; endSeconds: number | null }[];
  sfxStarts: { key: string; startSeconds: number }[];
  exceptId?: string;
}): number[] => [
  params.playheadSeconds,
  ...params.cutSeconds,
  ...params.objects
    .filter((item) => item.id !== params.exceptId)
    .flatMap((item) =>
      item.endSeconds === null
        ? [item.startSeconds]
        : [item.startSeconds, item.endSeconds],
    ),
  ...params.sfxStarts
    .filter((clip) => clip.key !== params.exceptId)
    .map((clip) => clip.startSeconds),
];
