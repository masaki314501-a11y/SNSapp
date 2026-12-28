/**
 * 顔が2つ以上映る所の印(12/29 ピース: 顔が2つ見つかったら人が選ぶ印を付ける。回3の本格実施は後)。
 * - カルテ(data/local-gen/karte/<id>/media.json)の顔の並びから、2人以上が同じ時に映る時間を出す
 * - 生成中の顔の測りで2つ以上見つかった時は data/local-gen/rounds/<id>/face_marks.json に書く(localMode)
 */
export type FaceTrack = { id: number; points: number[][] };
export type TwoFaceSpan = { from: number; to: number; faces: number[] };

/** 2つ以上の顔が同じ時(同じ測りの刻み)に映る時間のまとまり。 */
export const twoFaceSpans = (tracks: FaceTrack[], step: number): TwoFaceSpan[] => {
  const at = new Map<number, Set<number>>();
  for (const track of tracks)
    for (const point of track.points) {
      const key = Math.round(point[0] / step);
      if (!at.has(key)) at.set(key, new Set());
      at.get(key)!.add(track.id);
    }
  const keys = [...at.keys()].filter((key) => at.get(key)!.size >= 2).sort((a, b) => a - b);
  const spans: TwoFaceSpan[] = [];
  for (const key of keys) {
    const last = spans[spans.length - 1];
    const ids = [...at.get(key)!];
    if (last && Math.round(last.to / step) >= key - 1) {
      last.to = +(key * step).toFixed(2);
      for (const id of ids) if (!last.faces.includes(id)) last.faces.push(id);
    } else spans.push({ from: +(key * step).toFixed(2), to: +(key * step).toFixed(2), faces: ids });
  }
  return spans;
};
