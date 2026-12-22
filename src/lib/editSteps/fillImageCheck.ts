/**
 * 枠・カードの絵を、置く前に確かめる(2026-12-19 MASAKIさん: 絵と文言が合わない問題の仕組み)。
 * - 棚から選んだ絵・作った絵を、工程10と同じ絵の確かめ(imageMatch.ts)にかける
 * - 合わない絵は、その項目を話した字幕の文を渡して作り直す(作り直しは1回まで)
 * - 作り直しても合わない時は、絵を入れず項目名の文字にする(合わない絵を出さない)
 */
import type { ImageLabelCheck } from "./imageMatch";
import type { FrameFill } from "./logic";

/** 項目ごとの、その項目を話した字幕の文: 項目が出るクリップの字幕と、その次の違う字幕(合わせて2つまで)。 */
export const spokenOfFills = (frameFills: FrameFill[], segments: { key: string; caption: string }[]): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const fill of frameFills) {
    if (result[fill.label]) continue;
    const at = segments.findIndex((segment) => segment.key === fill.key);
    if (at < 0) continue;
    const captions: string[] = [];
    for (let i = at; i < segments.length && captions.length < 2; i++) {
      const text = segments[i].caption.replace(/\n/g, "").trim();
      if (text && captions[captions.length - 1] !== text) captions.push(text);
    }
    if (captions.length > 0) result[fill.label] = captions.join(" ");
  }
  return result;
};

/**
 * 人が決めた絵(confirmed)はAIに確かめさせず「合う」にする確かめ方を作る(工程6の置く前と、工程10の両方で使う)。
 * 決めた絵と違う絵が入っている項目は、ふつうに確かめる。
 */
export const skipConfirmedImages =
  (
    check: (labels: string[], srcs: Record<string, string>) => Promise<ImageLabelCheck[]>,
    confirmedSrcs: Record<string, string>
  ) =>
  async (labels: string[], srcs: Record<string, string>): Promise<ImageLabelCheck[]> => {
    const trusted = (label: string) => Boolean(srcs[label]) && confirmedSrcs[label] === srcs[label];
    const rest = labels.filter((label) => !trusted(label));
    const checked = rest.length > 0 ? await check(rest, srcs) : [];
    return labels.map(
      (label) =>
        checked.find((item) => item.label === label) ?? { label, src: srcs[label] ?? null, result: "ok", seen: "人が決めた絵" }
    );
  };

export type SettledFillImages = {
  srcs: Record<string, string>;
  /** 工程の説明に出す、確かめと作り直しの結果。 */
  notes: string[];
  /** 確かめた絵の数(Gemini の呼び出しの数の目安)。 */
  checked: number;
  remade: number;
};

/**
 * 絵を確かめ、合わない絵を1回だけ作り直す。check と make は外から渡す(テストでAIを呼ばないため)。
 * made は、この工程で作った絵の項目(作り直しでは、前に作った絵を使わず別の絵にする)。
 */
export const settleFillImages = async (params: {
  labels: string[];
  srcs: Record<string, string>;
  made: Set<string>;
  check: (labels: string[], srcs: Record<string, string>) => Promise<ImageLabelCheck[]>;
  make: (labels: string[], remake: boolean) => Promise<{ srcs: Record<string, string> }>;
}): Promise<SettledFillImages> => {
  const srcs = { ...params.srcs };
  const notes: string[] = [];
  const withImage = params.labels.filter((label) => srcs[label]);
  if (withImage.length === 0) return { srcs, notes, checked: 0, remade: 0 };
  const first = await params.check(withImage, srcs);
  let checked = withImage.length;
  const bad = first.filter((item) => item.result === "mismatch");
  if (bad.length === 0) return { srcs, notes: [`置く前の絵の確かめ: ${withImage.length}枚とも項目の言葉に合う`], checked, remade: 0 };
  // 作り直し(1回まで)。棚の絵だった項目は、字幕の文を渡して初めて作る。作った絵だった項目は、別の絵として作り直す
  const fromLibrary = bad.filter((item) => !params.made.has(item.label)).map((item) => item.label);
  const fromMade = bad.filter((item) => params.made.has(item.label)).map((item) => item.label);
  const remadeSrcs: Record<string, string> = {
    ...(fromLibrary.length > 0 ? (await params.make(fromLibrary, false)).srcs : {}),
    ...(fromMade.length > 0 ? (await params.make(fromMade, true)).srcs : {}),
  };
  const remadeLabels = Object.keys(remadeSrcs);
  const second = remadeLabels.length > 0 ? await params.check(remadeLabels, remadeSrcs) : [];
  checked += remadeLabels.length;
  for (const item of bad) {
    const again = second.find((check) => check.label === item.label);
    const was = `「${item.label}」の${params.made.has(item.label) ? "作った絵" : "棚の絵"}(${item.seen ?? "?"})が合わない`;
    if (again?.result === "ok" || again?.result === "unchecked") {
      srcs[item.label] = remadeSrcs[item.label];
      notes.push(`${was} → 作り直した絵(${again.seen ?? "確かめられず"})にした`);
    } else {
      delete srcs[item.label];
      notes.push(`${was} → ${again ? `作り直した絵(${again.seen ?? "?"})も合わない` : "作り直せなかった"}ので、項目名の文字にした`);
    }
  }
  return { srcs, notes: [`置く前の絵の確かめ: ${withImage.length}枚のうち合わない${bad.length}枚`, ...notes], checked, remade: remadeLabels.length };
};
