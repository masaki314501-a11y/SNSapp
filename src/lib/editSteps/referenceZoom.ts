import type { ProjectSegment } from "@/lib/videoProject";
import type { ReferenceZooms } from "@/lib/exactCopy/zoomMeasure";

/** 手本の寄りが、手本の終わりからこの秒数以内まで続いていれば「締めの寄り」とみなし、生成でも終わりにそろえる。 */
const END_ANCHOR_SECONDS = 1;

/**
 * 寄り(クリップごとの拡大)を、手本の寄り方に合わせる。手本が無い時に付けた寄り(強調の字幕ごと)はすべて外し、
 * 手本で寄っていた所だけ、同じ時刻の割合・同じ長さ・同じ倍率で寄せる。手本の終わりまで続く寄り(締めで寄る)は、
 * 生成でも終わりにそろえる。手本で寄っていなければ、どこも寄せない。
 * 寄る所の中心は、その場面の顔(無ければ画面の中央より少し上)。
 */
export const applyReferenceZooms = (segments: ProjectSegment[], zooms: ReferenceZooms | null): { segments: ProjectSegment[]; count: number } => {
  const total = segments.reduce((sum, segment) => sum + segment.durationInSeconds, 0);
  const windows =
    zooms && zooms.durationSeconds > 0
      ? zooms.runs.map((run) => {
          const length = Math.min(run.to - run.from, total);
          const atEnd = zooms.durationSeconds - run.to <= END_ANCHOR_SECONDS;
          const from = atEnd ? total - length : (run.from / zooms.durationSeconds) * total;
          return { from, to: from + length, scale: run.scale, atEnd };
        })
      : [];
  let at = 0;
  let count = 0;
  const result = segments.map((segment) => {
    const start = at;
    const end = at + segment.durationInSeconds;
    at = end;
    const { zoom: _old, ...rest } = segment;
    // 場面の半分以上が手本の寄りの間に入っていれば寄せる
    const window = windows.find((w) => Math.min(end, w.to) - Math.max(start, w.from) >= segment.durationInSeconds / 2);
    if (!window) return rest as ProjectSegment;
    count++;
    return {
      ...rest,
      zoom: {
        scale: window.scale,
        // 締めの寄りは、手本ではゆっくり寄っていく(日韓の正解は1.08→1.18倍)
        style: window.atEnd ? ("slow" as const) : ("punch" as const),
        focusXPercent: segment.faceBox?.xPercent ?? 50,
        focusYPercent: segment.faceBox?.yPercent ?? 40,
      },
    };
  });
  return { segments: result, count };
};
