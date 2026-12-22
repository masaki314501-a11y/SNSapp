/**
 * 「AIに頼む」の修正案で、実際に変わる物を数える(2026-12-22 内藤さん「じゃないと変なところも書き換える可能性あるよね」)。
 * 反映する前に、頼んでいない所まで変わっていないかを見られるようにする。
 */
import type { EditableState, ReviseEditResult } from "@/lib/gemini/reviseEdit";

type Counted = { label: string; changed: number; added: number; removed: number };

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** 項目の中の、値が書いてある所だけを比べる(AI側で省略時の値が足されても、変わったと数えない)。 */
const sameItem = (before: unknown, after: unknown) => {
  if (!before || !after || typeof before !== "object" || typeof after !== "object") return same(before, after);
  const a = before as Record<string, unknown>;
  const b = after as Record<string, unknown>;
  return Object.keys(a).every((key) => same(a[key], b[key])) && Object.keys(b).every((key) => key in a || b[key] === undefined);
};

const countList = (label: string, before: unknown[] | undefined, after: unknown[] | undefined): Counted => {
  const a = before ?? [];
  const b = after ?? [];
  let changed = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (!sameItem(a[i], b[i])) changed++;
  return { label, changed, added: Math.max(0, b.length - a.length), removed: Math.max(0, a.length - b.length) };
};

export const countRevision = (before: EditableState, result: ReviseEditResult["state"]): Counted[] => {
  const clipsBefore = new Map(before.clips.map((clip) => [clip.id, clip]));
  const captions = result.clips.filter((clip) => clipsBefore.get(clip.id) && clipsBefore.get(clip.id)!.caption !== clip.caption).length;
  const clipOther = result.clips.filter((clip) => {
    const was = clipsBefore.get(clip.id);
    if (!was) return false;
    return (
      was.startFromSeconds !== clip.startFromSeconds ||
      was.durationInSeconds !== clip.durationInSeconds ||
      !same(was.overlays ?? [], clip.overlays ?? []) ||
      !same(was.images ?? [], clip.images ?? []) ||
      !same(was.zoom, clip.zoom) ||
      !same(was.emphasisWords ?? [], clip.emphasisWords ?? [])
    );
  }).length;
  return [
    countList("画面の文字", before.globalOverlays, result.globalOverlays),
    countList("画像・絵", before.globalImages, result.globalImages),
    countList("枠・カード・帯", before.globalShapes ?? [], result.globalShapes),
    { label: "字幕", changed: captions, added: 0, removed: Math.max(0, before.clips.length - result.clips.length) },
    { label: "場面(秒・寄り・場面の文字)", changed: clipOther, added: 0, removed: 0 },
    countList("効果音", before.sfx, result.sfx),
    {
      label: "冒頭の見出し・締め・全体の見た目",
      changed: [!same(before.hook, result.hook), !same(before.cta, result.cta), !same(before.theme, result.theme)].filter(Boolean).length,
      added: 0,
      removed: 0,
    },
  ];
};

/** 「枠・カード・帯 6か所を変更」のような1行ずつの説明。変わらない物は出さない。 */
export const describeRevision = (counts: Counted[]): string[] =>
  counts.flatMap((item) => {
    const parts = [item.changed ? `${item.changed}か所を変更` : "", item.added ? `${item.added}個を追加` : "", item.removed ? `${item.removed}個を削除` : ""].filter(Boolean);
    return parts.length > 0 ? [`${item.label}: ${parts.join("・")}`] : [];
  });
