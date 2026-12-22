import type React from "react";
import { VIDEO_HEIGHT, VIDEO_WIDTH } from "./constants";
import type { TextOverlay } from "./schema";

/**
 * 日本語の文字を画面に出す時の折り返し方。日本語は何も指定しないと幅が足りなくなった所で
 * どの文字の間でも折り返すため、「リベン/ジ」「3倍/!」のように言葉の途中で改行されて読みにくかった。
 * - wordBreak: auto-phrase … 文節の切れ目で折り返す(対応ブラウザのみ。要素にlang="ja"が必要)
 * - textWrap: balance … 行の長さをそろえ、最後の行に1〜2文字だけ落ちるのを防ぐ
 * - lineBreak: strict … 「ー」「っ」や句読点が行頭に来ないようにする
 * 対応していないブラウザでは従来の折り返しになるだけなので、そのまま指定してよい。
 * (csstypeの型にまだ無い値があるため、型はここでまとめて合わせる)
 */
export const JAPANESE_WRAP_STYLE = {
  wordBreak: "auto-phrase",
  textWrap: "balance",
  lineBreak: "strict",
} as unknown as React.CSSProperties;

/** 半角(英数字・記号・半角カナ)は全角のおよそ半分の幅として数える。 */
const charWidthEm = (char: string): number => (/[ -~｡-ﾟ]/.test(char) ? 0.55 : 1);

const lineWidthEm = (line: string): number => Array.from(line).reduce((sum, char) => sum + charWidthEm(char), 0);

/** 一番長い行の幅(px)の見積もり。折り返しが起きない前提の目安。 */
export const estimateTextWidthPx = (text: string, fontSizePx: number): number =>
  Math.max(1, ...text.split("\n").map(lineWidthEm)) * fontSizePx;

/**
 * 1行ずつ(明示した改行の単位で)、指定の幅に収まる文字の大きさを返す。大きすぎる文字は
 * 言葉の途中で折り返されてしまうため、収まる大きさまで縮める。ただし長文を無理に1行へ詰めて
 * 読めないほど小さくしないよう、下限(minFontSizePx)より下げない(その場合は文節の切れ目で折り返す)。
 */
export const fitFontSizeToWidth = (
  text: string,
  fontSizePx: number,
  maxWidthPx: number,
  minFontSizePx: number
): number => {
  const longest = Math.max(1, ...text.split("\n").map(lineWidthEm));
  return Math.max(Math.min(fontSizePx, Math.floor(maxWidthPx / longest)), Math.min(minFontSizePx, fontSizePx));
};

/** 強調テキストの最大幅(画面の8割。編集画面のガイドの内側の線(左右10%)の中に収まる幅)。 */
const MAX_OVERLAY_WIDTH_PX = VIDEO_WIDTH * 0.8;
/** 画面の左右の端から最低限あける余白(画面幅に対する%)。 */
const EDGE_MARGIN_PERCENT = 2;

/**
 * 文字の中心の横位置を、文字が画面の左右からはみ出さない所まで内側へ寄せる。
 * 中心で位置を指定させているので、画面端に近い指定(左上のタイトル等)で長い文字だと半分が画面の外に出て切れていた。
 */
const keepInsideHorizontally = (xPercent: number, widthPx: number): number => {
  const halfPercent = (widthPx / VIDEO_WIDTH) * 50;
  const min = halfPercent + EDGE_MARGIN_PERCENT;
  const max = 100 - halfPercent - EDGE_MARGIN_PERCENT;
  return min > max ? 50 : Math.min(Math.max(xPercent, min), max);
};

type OverlayLayoutInput = Pick<TextOverlay, "text" | "fontSizePx" | "xPercent" | "backgroundColor" | "vertical">;

/**
 * 実際に描く文字の大きさと横位置。描画(TextOverlays.tsx)・編集画面のドラッグ用の枠(PreviewDragLayer.tsx)・
 * 自動編集の重なりの確認(autoEditPlan.ts)で同じ計算を使う。
 */
export const resolveOverlayLayout = (
  overlay: OverlayLayoutInput
): { fontSizePx: number; xPercent: number; lines: string[] } => {
  // 縦書きは1列のまま、画面の高さの7割に収まる大きさまで縮める
  if (overlay.vertical) {
    const line = overlay.text.replace(/\n/g, "");
    return { fontSizePx: Math.max(40, Math.min(overlay.fontSizePx, Math.floor((VIDEO_HEIGHT * 0.7) / Math.max(1, [...line].length)))), xPercent: overlay.xPercent, lines: [line] };
  }
  // 指定の大きさのままだと1行が画面に収まらず言葉の途中で折り返されるため、1行ずつ収まる大きさまで縮める
  // (帯を付ける時は左右の余白0.8文字ぶんも見込む)。下限まで縮めても入らない行は、文節の切れ目で改行する。
  const paddingEm = overlay.backgroundColor ? 0.8 : 0;
  const fontSizePx = fitFontSizeToWidth(overlay.text, overlay.fontSizePx, MAX_OVERLAY_WIDTH_PX - overlay.fontSizePx * paddingEm, 40);
  const lines = breakIntoLines(overlay.text, fontSizePx, MAX_OVERLAY_WIDTH_PX - fontSizePx * paddingEm);
  const widestPx = Math.max(1, ...lines.map((line) => lineWidthEm(line) * fontSizePx));
  const xPercent = keepInsideHorizontally(overlay.xPercent, Math.min(MAX_OVERLAY_WIDTH_PX, widestPx + fontSizePx * paddingEm));
  return { fontSizePx, xPercent, lines };
};

/** 画面上の四角い範囲(%)。左上と右下。 */
export type BoxPercent = { left: number; top: number; right: number; bottom: number };

/**
 * 文字が画面のどこを占めるかの見積もり(%)。縁取り・帯の余白も含める。折り返しは最大幅を超えた分だけ見込む。
 * 自動編集で文字どうしが重ならないように確かめる時に使う(描画と完全に一致はしないので、少し大きめに見積もる)。
 */
export const estimateOverlayBox = (overlay: OverlayLayoutInput & Pick<TextOverlay, "yPercent">): BoxPercent => {
  const { fontSizePx, xPercent, lines } = resolveOverlayLayout(overlay);
  if (overlay.vertical) {
    const halfWidth = ((fontSizePx * 1.2) / VIDEO_WIDTH) * 50;
    const halfHeight = ((([...lines[0]].length + 0.3) * fontSizePx) / VIDEO_HEIGHT) * 50;
    return { left: xPercent - halfWidth, right: xPercent + halfWidth, top: overlay.yPercent - halfHeight, bottom: overlay.yPercent + halfHeight };
  }
  const paddingEm = overlay.backgroundColor ? 0.8 : 0.3;
  const widthPx = Math.max(...lines.map((line) => lineWidthEm(line) * fontSizePx)) + fontSizePx * paddingEm;
  const heightPx = lines.length * fontSizePx * 1.2 + fontSizePx * (overlay.backgroundColor ? 0.24 : 0.2);
  const halfWidth = (widthPx / VIDEO_WIDTH) * 50;
  const halfHeight = (heightPx / VIDEO_HEIGHT) * 50;
  return {
    left: xPercent - halfWidth,
    right: xPercent + halfWidth,
    top: overlay.yPercent - halfHeight,
    bottom: overlay.yPercent + halfHeight,
  };
};

/** 行頭に来てはいけない文字(句読点・長音・小さい仮名・閉じかっこ等)。 */
const NO_LINE_START = /^[、。，．,.・：:；;？！?!）)」』】〕＞>ー〜～ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ]/;
const HIRAGANA = /^[ぁ-ゖ]/;
/** カタカナ(長音・中黒を含む)。語の区切りの仕組みは「インプラント」を「イン/プラント」に分けるので、続くカタカナはつなげる。 */
const KATAKANA_START = /^[ァ-ヺー・]/;
const KATAKANA_END = /[ァ-ヺー]$/;
/** 行の頭に来ると読みにくい、短いひらがなの語(助詞など)。 */
const PARTICLES = new Set(["が", "を", "に", "は", "の", "で", "と", "も", "へ", "や", "か", "ね", "よ", "な", "から", "まで", "より", "って", "けど", "し", "だ", "です", "ます"]);
/** 数・分数の途中、数と単位の間では切らない(「1/3」を「1/」「3」に、「60万円」を「60」「万円」に分けない)。 */
const NUMBER_END = /([0-9０-９/／.．,，]|[0-9０-９][万千百億兆])$/;
const NUMBER_CONTINUE = /^[0-9０-９/／.．,，%％万千百億兆円歳年月日時分秒倍割個本回人件位点度]/;

/**
 * 漢字の語の途中かどうか(2026-12-22 内藤さん「単語で改行NG」)。語の区切りの仕組みは「仮歯」を「仮/歯」、「人工的」を「人工/的」、
 * 「開咬」を「開/咬」に分けるため、漢字どうしの間で、前の漢字が1字だけの時と、後ろが前の語に付く漢字1字の時は、1つの語として扱う
 * (「一番/大事」「全員/知っている」は、語の切れ目として分けてよい)。
 */
const KANJI = "一-龯々〆ヶ";
/** 前の漢字の語に付いて1つの語になる、漢字1字(人工的・審美性・治療費・知覚過敏症・永久歯 など)。 */
const KANJI_SUFFIX = /^[的性化率費代中後前系式用感力法者症病歯剤科院医料期外内型度数量線面側部]$/;
const splitsKanjiWord = (before: string, token: string): boolean => {
  const tail = before.match(new RegExp(`[${KANJI}]+$`))?.[0] ?? "";
  const head = token.match(new RegExp(`^[${KANJI}]+`))?.[0] ?? "";
  // 後ろ側の漢字1字は、語の区切りの仕組みが「知|って」のように動詞も1字に分けるので、前の語に付く字(人工的・永久歯)の時だけ
  return tail.length > 0 && head.length > 0 && (tail.length === 1 || (head.length === 1 && token === head && KANJI_SUFFIX.test(head)));
};

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("ja", { granularity: "word" }) : null;

/**
 * 文を「ここで改行してよい」かたまり(だいたい文節)に分ける。ひらがなで始まる語は前の語にくっつける
 * (「知っ/て/いる」→「知っている」)。ただし「お」「ご」の後に漢字が続く時は、そこからが新しいかたまり
 * (「歯のお/悩み」にしない)。keepTogetherの語(強調する語)は途中で切らない。
 */
const splitIntoPhrases = (text: string, keepTogether: string[]): string[][] => {
  const words = [...new Set(keepTogether.map((w) => w.trim()).filter((w) => w.length > 0))].sort((a, b) => b.length - a.length);
  const tokens: string[] = [];
  const pattern = words.length > 0 ? new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`) : null;
  for (const part of pattern ? text.split(pattern) : [text]) {
    if (!part) continue;
    if (words.includes(part) || !segmenter) {
      tokens.push(part);
      continue;
    }
    for (const { segment } of segmenter.segment(part)) tokens.push(segment);
  }
  // かたまりごとに、元の語の並びも持っておく(かたまりが1行に入らない時は、語の切れ目で分けるため)
  const phrases: string[][] = [];
  tokens.forEach((token, index) => {
    const next = tokens[index + 1] ?? "";
    const previous = phrases[phrases.length - 1];
    const startsPhrase =
      previous === undefined ||
      (!NO_LINE_START.test(token) &&
        !/^\s+$/.test(token) &&
        (!HIRAGANA.test(token) || (/^[おご]$/.test(token) && /^[一-龯]/.test(next))) &&
        // カタカナの語の途中(イン/プラント)では切らない
        !(KATAKANA_START.test(token) && KATAKANA_END.test(previous.join(""))) &&
        // 漢字1字の後のカタカナは、1つの語(口/ゴボ → 口ゴボ)
        !(KATAKANA_START.test(token) && /^[一-龯]$/.test(previous.join(""))) &&
        // 数・分数・単位の途中では切らない
        !(NUMBER_CONTINUE.test(token) && NUMBER_END.test(previous.join(""))) &&
        !/^[/／]/.test(token) &&
        // 前のかたまりが「お」「ご」だけなら、続く漢字はくっつける
        !/^[おご]$/.test(previous.join("")) &&
        // 漢字の語の途中(仮/歯・人工/的)では切らない
        !splitsKanjiWord(previous.join(""), token));
    if (startsPhrase) phrases.push([token]);
    else previous.push(token);
  });
  return phrases;
};

/** 行の分け目の、読みにくさの点数(大きいほど悪い)。Infinityは、そこでは決して分けない。 */
const breakPenalty = (before: string, token: string, newPhrase: boolean): number => {
  if (/^\s/.test(token) || /\s$/.test(before)) return 0;
  if (
    NO_LINE_START.test(token) ||
    /[っッ]$/.test(before) ||
    /^ん/.test(token) ||
    (KATAKANA_START.test(token) && KATAKANA_END.test(before)) ||
    (NUMBER_CONTINUE.test(token) && NUMBER_END.test(before)) ||
    /^[/／]/.test(token) ||
    // 漢字1字の後のカタカナ(口/ゴボ)、「お」「ご」の後の漢字(お/悩み)。数の単位の後(6本/インプラント)は分けてよい
    (KATAKANA_START.test(token) && /(^|[^一-龯0-9０-９])[一-龯]$/.test(before)) ||
    (/^[一-龯]/.test(token) && /(^|[^ぁ-ゖ])[おご]$/.test(before)) ||
    // 漢字の語の途中(仮/歯・人工/的・開/咬)
    splitsKanjiWord(before, token)
  )
    return Infinity;
  if (newPhrase) return 0;
  // 同じ文節の中: 助詞の前(の/予約)・活用の途中(し/づらい・併発/する)はなるべく分けない。漢字・カタカナの語の間(口/呼吸・予約/リンク)は少し悪いだけ
  if (PARTICLES.has(token)) return 50;
  if (HIRAGANA.test(token)) return /[一-龯ァ-ヺー]$/.test(before) ? 45 : 80;
  return 12;
};

/**
 * 1つの段落を、行の数をなるべく少なく、言葉の途中・助詞の前・2文字以下だけの行を避け、行の長さがそろうように分ける。
 * 分けられる所をすべて比べる(前から詰めるだけだと「いわゆる口/ゴボとかって」「なっ/ちゃう」になった)。
 */
const bestBreak = (
  text: string,
  fontSizePx: number,
  maxWidthPx: number,
  scaledWords: string[],
  widthOf: (value: string) => number
): string[] => {
  const tokens: string[] = [];
  const penalties: number[] = [];
  for (const phrase of splitIntoPhrases(text, scaledWords)) {
    phrase.forEach((token, index) => {
      // 1行に入らない語は、1字ずつに分ける(強調する語は分けない。最後の手段)
      const pieces = widthOf(token) > maxWidthPx && !scaledWords.includes(token) ? Array.from(token) : [token];
      pieces.forEach((piece, k) => {
        // 前の文字の並び全体で見る(語の区切りは「即日」を「即|日」に分けることがあり、前の1語だけでは漢字1字の語か分からない)
        const before = tokens.join("");
        penalties.push(tokens.length === 0 ? 0 : k > 0 ? 150 : breakPenalty(before, piece, index === 0));
        tokens.push(piece);
      });
    });
  }
  const n = tokens.length;
  const solve = (lineCount: number, forbidden: number): { cost: number; lines: string[] } | null => {
    const target = widthOf(text) / lineCount;
    // best[j][i]: はじめのi個を、j行に分けた時のいちばん小さい点数
    const best: { cost: number; from: number }[][] = Array.from({ length: lineCount + 1 }, () => Array.from({ length: n + 1 }, () => ({ cost: Infinity, from: -1 })));
    best[0][0] = { cost: 0, from: -1 };
    for (let j = 1; j <= lineCount; j++) {
      for (let i = 1; i <= n; i++) {
        for (let from = i - 1; from >= 0; from--) {
          const line = tokens.slice(from, i).join("").trim();
          const width = widthOf(line);
          // 幅は超えない(字幕を右や左に寄せた型では、超えた分が画面の外に切れた)
          if (width > maxWidthPx) break;
          const previous = best[j - 1][from].cost;
          if (previous === Infinity) continue;
          const penalty = from === 0 ? 0 : penalties[from] === Infinity ? forbidden : penalties[from];
          const ragged = ((target - width) / fontSizePx) ** 2 * 3;
          const cost = previous + penalty + ragged + ([...line].length <= 2 && lineCount > 1 ? 60 : 0);
          if (cost < best[j][i].cost) best[j][i] = { cost, from };
        }
      }
    }
    if (best[lineCount][n].cost === Infinity) return null;
    const lines: string[] = [];
    for (let j = lineCount, i = n; j > 0; i = best[j][i].from, j--) lines.unshift(tokens.slice(best[j][i].from, i).join("").trim());
    return { cost: best[lineCount][n].cost, lines };
  };
  const fewest = Math.max(1, Math.ceil(widthOf(text) / maxWidthPx));
  for (const forbidden of [Infinity, 300]) {
    let chosen: { cost: number; lines: string[] } | null = null;
    let first = -1;
    for (let count = fewest; count <= n; count++) {
      const found = solve(count, forbidden);
      if (!found) continue;
      if (first < 0) first = count;
      // 1行増やすのは、増やさないとかなり読みにくい時だけ
      const cost = found.cost + (count - first) * 30;
      if (!chosen || cost < chosen.cost) chosen = { cost, lines: found.lines };
      if (count > first) break;
    }
    if (chosen && chosen.cost < Infinity && Number.isFinite(chosen.cost)) return chosen.lines;
  }
  return Array.from(text);
};

/**
 * 文字を行に分ける。/**
 * 文字を行に分ける。描く側(ブラウザ・書き出し)の自動の折り返しに任せると、ブラウザ内での書き出し
 * (@remotion/web-renderer)で行が重なったり、言葉の途中で折り返されたりしたため、改行位置はここで決めて
 * 1行ずつ描く。明示した改行(\n)は必ず守り、長い行は文節の切れ目で、行の長さがそろうように分ける。
 * scaledWordsの語は文字の幅をscale倍として数える(テロップの強調する語は大きく描くため)。
 */
export const breakIntoLines = (
  text: string,
  fontSizePx: number,
  maxWidthPx: number,
  scaledWords: string[] = [],
  scale = 1
): string[] => {
  const widthOf = (value: string): number => {
    let width = lineWidthEm(value) * fontSizePx;
    for (const word of scaledWords) {
      if (!word) continue;
      const count = value.split(word).length - 1;
      width += count * lineWidthEm(word) * fontSizePx * (scale - 1);
    }
    return width;
  };
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    const trimmed = paragraph.trim();
    if (!trimmed) continue;
    const total = widthOf(trimmed);
    if (total <= maxWidthPx) {
      lines.push(trimmed);
      continue;
    }
    // 入らない時は、分けられる所をすべて比べて、いちばん読みやすい分け方にする
    lines.push(...bestBreak(trimmed, fontSizePx, maxWidthPx, scaledWords, widthOf));
  }
  return lines;
};

/**
 * 途中で改行できない、いちばん長い語の幅(em)。カタカナの語・英数字のつながり(「バニーティース」「GACKT」「1/3」)。
 * 大きく出す強調でこれが1行に入らない時は、字を小さくして入れる(1字ずつに割ると「バニーテ/ィース」になった)。
 */
export const longestUnbreakableEm = (text: string): number =>
  Math.max(0, ...(text.match(/[ァ-ヺー・]+|[A-Za-z0-9０-９/／.．%％]+/g) ?? []).map(lineWidthEm));

/**
 * 文を、言葉のかたまり(だいたい文節)ごとに区切った時の、各かたまりの終わりの文字位置。
 * 字幕を話に合わせて言葉ごとに光らせる・出す時の区切りに使う(wordSync.ts)。
 */
export const phraseEnds = (text: string): number[] => {
  const ends: number[] = [];
  let position = 0;
  for (const phrase of splitIntoPhrases(text, [])) {
    position += phrase.join("").length;
    ends.push(position);
  }
  return ends;
};

/**
 * 1行ずつの見た目。行ごとに別のブロックにして、行の中では折り返さない(breakIntoLinesで決めた所でだけ改行する)。
 * ブラウザ内の書き出しでも、行の位置がずれて重なることがない。
 */
export const LINE_STYLE = { display: "block", whiteSpace: "nowrap" } as React.CSSProperties;
