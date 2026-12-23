/**
 * 新しい型での初回の生成だけを特別に扱う(2026-12-23 MASAKIさんの指示・ピースさん経由。12/22 change-tree「新しい型での初回生成の精度」)。
 * 型は使い回す資産なので、その型で初めて作る1本だけ、次の3つを足す。2本目からは今までどおり。
 * ① 自己見直し: 工程10の確かめで、作り直すと直る見込みがある所が出たら、影響する工程から1回だけ作り直す(画面側で動かす。selfReviewStepOf)
 * ② 中身の判断を二重にする: 強調の選び方・話す人の見分け・枠の絵の一致は、2回聞いて比べ、割れた時だけ3回目を聞いて多い方にする
 * ③ 過去の崩れ: ジャンルをまたいで繰り返した崩れ(FIRST_RUN_COMMON_ISSUES)を、初回の工程10の確かめに足す
 * やらない事: 合格の幅を広げる・何回も作って良い物を選ぶ・重なりを理由に字幕を動かす(字幕の位置は手本どおり固定。12/23 MASAKIさん)。
 */
import path from "node:path";
import { readStoredText, REFERENCE_STORE_DIR, writeStoredText } from "@/lib/referenceStore";
import type { CaptionFontSize, CaptionStyle } from "@video/shared/schema";
import { findTextStylePreset } from "../../../remotion/shared/textStylePresets";
import type { CheckItem } from "./checklist";
import { captionsOverObjects } from "./captionClear";
import type { StepState } from "./logic";
import { stepOfKind } from "./steps";

// ---------- 初回の印(型ごとに、工程10を通った回数) ----------

const MADE_FILE = path.join(REFERENCE_STORE_DIR, "made-counts.json");
const keyOf = (referenceId: string, hash: string) => `${referenceId}_${hash}`;

const readCounts = async (): Promise<Record<string, number>> => {
  const text = await readStoredText(MADE_FILE).catch(() => null);
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, number>;
  } catch {
    return {};
  }
};

/** この型(手本と型の hash)で、工程10を通った回数。数え始めは 2026-12-23(それより前の生成は数えていない)。 */
export const madeCountOf = async (referenceId: string, hash: string): Promise<number> => (await readCounts())[keyOf(referenceId, hash)] ?? 0;

/** 工程10を通ったら1つ数える。 */
export const countMade = async (referenceId: string, hash: string): Promise<void> => {
  const counts = await readCounts();
  const key = keyOf(referenceId, hash);
  counts[key] = (counts[key] ?? 0) + 1;
  await writeStoredText(MADE_FILE, JSON.stringify(counts, null, 1));
};

// ---------- ③ 過去の崩れ(初回でよくある崩れ) ----------

/** ジャンルをまたいで繰り返した崩れ(12/22 change-tree の原因別の分けのうち、工程10で見つけられる形の物)。 */
export const FIRST_RUN_COMMON_ISSUES = [
  { id: "first-caption-object", label: "字幕が画面の物(枠・絵・文字)に重なっていない", from: "NG習慣 16.3秒・このワード 5.4/26.0/70.0秒・看護師の箱の後ろ(3手本)" },
  { id: "first-empty-frame", label: "枠が空になっていない(中身の言葉と絵が入っている)", from: "このワード 4枠とも空・NG 1つ目の枠・「硬いもの」の枠(2手本)" },
  { id: "first-emphasis-look", label: "強調した字幕が、ふつうの字幕と見分けられる", from: "NG 強調5個ともふつうの字幕と同じ色(12/21)・有名人" },
] as const;

const hexToRgb = (hex: string | undefined): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex?.trim() ?? "");
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** 2つの色の近さ(RGBの距離)。読めない色は遠いとみる。 */
const colorDistance = (a: string | undefined, b: string | undefined): number => {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  if (!x || !y) return Infinity;
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
/** これより近い色は、見分けにくいとみる(RGBの距離)。 */
const SAME_COLOR = 60;

/** 初回の工程10に足す確かめ(数えて出すだけ。字幕は動かさない)。 */
export const firstRunChecks = (state: StepState, look: { fontSize: CaptionFontSize; captionStyle: CaptionStyle }): CheckItem[] => {
  const items: CheckItem[] = [];
  const [overObject, emptyFrame, emphasisLook] = FIRST_RUN_COMMON_ISSUES;

  const over = captionsOverObjects(state, look);
  items.push({
    id: overObject.id,
    group: "クオリティ",
    label: `【初回】${overObject.label}`,
    status: over.length === 0 ? "ok" : "review",
    detail:
      (over.length === 0 ? "重なっている字幕はありません。" : `重なっている字幕が${over.length}個: ${over.slice(0, 6).map((item) => `${item.at}秒「${item.caption}」`).join(" / ")}。字幕の位置は手本どおり固定なので動かしていません(目で見て確かめてください)。`) +
      ` 過去の崩れ: ${overObject.from}`,
  });

  const frames = state.globalShapes.filter((shape) => shape.kind === "rect" && !shape.decorative).length;
  const fills = state.frameFills ?? [];
  const filledFrames = new Set(fills.filter((fill) => fill.label.trim()).map((fill) => fill.frame));
  const images = state.fillImageSrcs ?? {};
  const usesImages = Object.keys(images).length > 0;
  // 枠の番号は1から(工程6の frameItems と同じ)
  const emptyIndexes = Array.from({ length: frames }, (_, i) => i + 1).filter((frame) => !filledFrames.has(frame));
  const noImage = usesImages ? fills.filter((fill) => fill.label.trim() && !images[fill.label]).map((fill) => fill.label) : [];
  if (frames > 0)
    items.push({
      id: emptyFrame.id,
      group: "クオリティ",
      label: `【初回】${emptyFrame.label}`,
      status: emptyIndexes.length === 0 && noImage.length === 0 ? "ok" : "ng",
      detail:
        (emptyIndexes.length === 0 && noImage.length === 0
          ? `枠${frames}つとも中身が入っています。`
          : `${emptyIndexes.length > 0 ? `中身の無い枠: ${emptyIndexes.map((frame) => `枠${frame}`).join("・")}。` : ""}${noImage.length > 0 ? `絵の無い項目: ${noImage.join("・")}。` : ""}`) + ` 過去の崩れ: ${emptyFrame.from}`,
    });

  const plainFill = state.captionLayout?.textColor;
  const lookalike = state.segments.flatMap((segment) => {
    const preset = segment.clipTextStyleId ? findTextStylePreset(segment.clipTextStyleId) : undefined;
    if (!preset || !segment.caption.trim()) return [];
    const fill = preset.color ?? preset.gradient?.stops[0]?.[0];
    const normal = segment.captionTextColor ?? plainFill;
    return colorDistance(fill, normal) < SAME_COLOR ? [`「${segment.caption.replace(/\n/g, "")}」(強調 ${fill}・ふつう ${normal})`] : [];
  });
  const emphasized = state.segments.filter((segment) => segment.clipTextStyleId && segment.caption.trim()).length;
  if (emphasized > 0)
    items.push({
      id: emphasisLook.id,
      group: "クオリティ",
      label: `【初回】${emphasisLook.label}`,
      status: lookalike.length === 0 ? "ok" : "ng",
      detail:
        (lookalike.length === 0 ? `強調した字幕${emphasized}個とも、ふつうの字幕と字の色が違います。` : `ふつうの字幕と字の色が近い強調が${lookalike.length}個: ${lookalike.slice(0, 5).join(" / ")}。`) + ` 過去の崩れ: ${emphasisLook.from}`,
    });
  return items;
};

// ---------- ① 自己見直し(作り直す工程) ----------

/**
 * 初回の自己見直しで作り直す工程(作り直すと直る見込みがある項目だけ。画面の「工程Nからやり直す」と同じ決め方に、初回の確かめを足した物)。
 * 入れない物: 字幕の位置・重なり(手本どおり固定。12/23)・字幕と声(確かめる側の聞き違いが残り、作り直しても直らない所が多い。決めが要るので記録に残した)・
 * 決まった計算で決まる項目(冒頭5秒のカット数など)。
 */
// 文字が隠れる所・色の数・書体の数は、型がある時は型で決まるので作り直しても同じになる(12/23 3本の初回で、これだけを理由に工程3から作り直して4〜5分ずつ無駄になった)。見直しの理由にしない。
export const SELF_REVIEW_STEP_BY_CHECK: Record<string, number> = {
  typo: stepOfKind(9),
  "image-label": stepOfKind(10),
  "first-empty-frame": stepOfKind(10),
  "first-emphasis-look": stepOfKind(10),
  sfx: stepOfKind(11),
};

export const selfReviewOf = (checks: CheckItem[]): { fromStep: number; reasons: string[] } | null => {
  const hits = checks.filter((item) => item.status === "ng" && SELF_REVIEW_STEP_BY_CHECK[item.id] !== undefined);
  if (hits.length === 0) return null;
  return { fromStep: Math.min(...hits.map((item) => SELF_REVIEW_STEP_BY_CHECK[item.id])), reasons: hits.map((item) => item.label.replace(/^【初回】/, "")) };
};

// ---------- ② 中身の判断を二重にする ----------

/** 2回聞いて同じならそれ、割れたら3回目を聞いて多い方(はい/いいえの判断)。 */
export const voteTwice = async <T>(ask: () => Promise<T>, same: (a: T, b: T) => boolean): Promise<{ answer: T; asked: number; split: boolean }> => {
  const [a, b] = await Promise.all([ask(), ask()]);
  if (same(a, b)) return { answer: a, asked: 2, split: false };
  const c = await ask();
  return { answer: same(a, c) ? a : same(b, c) ? b : a, asked: 3, split: true };
};

type EmphasisPick = { index: number; reason: string; style: number; tone: "positive" | "negative" };

/** 強調の選び方を、字幕ごとの多数決でまとめる(選んだ回が半分より多い字幕を強調。ネガ/ポジも多い方。見た目の番号は、その字幕を選んだ最初の回の物)。 */
export const mergeEmphasisPicks = (runs: EmphasisPick[][]): EmphasisPick[] => {
  const need = Math.floor(runs.length / 2) + 1;
  const indexes = [...new Set(runs.flatMap((run) => run.map((pick) => pick.index)))].sort((a, b) => a - b);
  return indexes.flatMap((index) => {
    const chosen = runs.flatMap((run) => run.filter((pick) => pick.index === index));
    if (chosen.length < need) return [];
    const negatives = chosen.filter((pick) => pick.tone === "negative").length;
    const tone = negatives * 2 > chosen.length ? "negative" : negatives * 2 < chosen.length ? "positive" : chosen[0].tone;
    const first = chosen.find((pick) => pick.tone === tone) ?? chosen[0];
    return [{ ...first, tone }];
  });
};

/** 強調の選び方が2回で同じか(選んだ字幕とネガ/ポジ)。 */
export const samePicks = (a: EmphasisPick[], b: EmphasisPick[]): boolean => {
  const key = (run: EmphasisPick[]) => run.map((pick) => `${pick.index}:${pick.tone}`).sort().join(",");
  return key(a) === key(b);
};

type SpeakerAnswer = { speakers: { id: string; gender: string; role: string }[]; lines: { index: number; speaker: string }[] };

/** 話す人の見分けを、字幕ごとの「役・性別」に直した物(名前は回ごとに違うので比べない)。 */
const speakerLabels = (answer: SpeakerAnswer, count: number): string[] => {
  const byId = new Map(answer.speakers.map((speaker) => [speaker.id, `${speaker.role}:${speaker.gender}`]));
  const byIndex = new Map(answer.lines.map((line) => [line.index, byId.get(line.speaker) ?? "?"]));
  return Array.from({ length: count }, (_, i) => byIndex.get(i) ?? "?");
};

/** 話す人の見分けが2回でどれだけ合うか(字幕ごとの「役・性別」が同じ割合)。 */
export const speakerAgreement = (a: SpeakerAnswer, b: SpeakerAnswer, count: number): number => {
  if (count === 0) return 1;
  const x = speakerLabels(a, count);
  const y = speakerLabels(b, count);
  return x.filter((label, i) => label === y[i]).length / count;
};

/** 3回の見分けのうち、ほかの2回と一番よく合う回を使う(名前が回ごとに違うので、字幕ごとに混ぜずに1回分を選ぶ)。 */
export const middleSpeakerAnswer = <T extends SpeakerAnswer>(answers: T[], count: number): T => {
  const scored = answers.map((answer, i) => ({ answer, score: answers.reduce((sum, other, j) => (i === j ? sum : sum + speakerAgreement(answer, other, count)), 0) }));
  return scored.reduce((best, item) => (item.score > best.score ? item : best)).answer;
};

/**
 * 枠の絵が項目に合うかの確かめを、2回聞いて比べ、割れた項目だけ3回目を聞いて多い方にする(初回だけ。2026-12-23)。
 * check は checkImageLabels と同じ形(項目の一覧と絵 → 項目ごとの結果)。
 */
export const voteImageChecks =
  <R extends { label: string; result: string }>(check: (labels: string[], srcs: Record<string, string>) => Promise<R[]>, notes: string[]) =>
  async (labels: string[], srcs: Record<string, string>): Promise<R[]> => {
    const [a, b] = await Promise.all([check(labels, srcs), check(labels, srcs)]);
    const split = labels.filter((label) => a.find((r) => r.label === label)?.result !== b.find((r) => r.label === label)?.result);
    if (split.length === 0) {
      notes.push(`初回なので枠の絵の確かめを2回聞きました(${labels.length}項目とも同じ)`);
      return a;
    }
    const c = await check(split, srcs);
    notes.push(`初回なので枠の絵の確かめを2回聞き、割れた${split.length}項目(${split.join("・")})だけ3回目を聞きました`);
    return a.map((first) => {
      if (!split.includes(first.label)) return first;
      const second = b.find((r) => r.label === first.label);
      const third = c.find((r) => r.label === first.label);
      return third && second && third.result === second.result ? second : first;
    });
  };
