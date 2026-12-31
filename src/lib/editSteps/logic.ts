import type { SpeechGrasp } from "./ai";
import { CAPTION_FONT_SIZE_SCALE } from "@video/shared/schema";
import { CAPTION_GLYPH_TOP_EM, VIDEO_HEIGHT } from "@video/shared/constants";
import type {
  CaptionAnimation,
  CaptionEmphasis,
  CaptionFontFamily,
  CaptionFontSize,
  CaptionLayout,
  CaptionStyle,
  ClipZoom,
  FaceBox,
  ImageOverlay,
  ShapeOverlay,
  TextOverlay,
  VideoAdjust,
  VideoFraming,
} from "@video/shared/schema";
import type { ProjectBgm, ProjectSegment } from "@/lib/videoProject";
import { captionBox } from "./screenBoxes";
import { estimateTextWidthPx } from "@video/shared/textWrap";
import type { CheckItem } from "./checklist";
import type { FigureDraft } from "./figure";

/**
 * 工程ごとの編集(編集マニュアルの1〜11)のうち、AIを使わず決まりで行う処理。
 * AIにまとめて任せると工程ごとの誤差が大きかったため、機械的にできる所は音声の解析と計算だけで決める。
 * 秒数はすべて元の動画の秒数(segment.startFromSeconds〜)で扱う。
 */

/** 工程ごとに受け渡す編集の状態(プロジェクトのうち、工程で変わる所だけ)。 */
export type StepState = {
  segments: ProjectSegment[];
  framing: VideoFraming | null;
  captionYPercent: number | null;
  /** 基本テロップの大きさ(工程7で、見た目の手本の字幕の大きさに合わせた時だけ)。無ければプロジェクトの設定のまま。 */
  captionFontSize?: CaptionFontSize | null;
  /** 基本テロップの横の位置・幅・文字の色(工程7で、見た目の手本の型に合わせた時だけ)。 */
  captionLayout?: CaptionLayout | null;
  /** 型どおりに置いたタイトルの文言(工程10で、項目の数に合わせて枠を並べ直す時に使う)。 */
  templateTitle?: string;
  globalShapes: ShapeOverlay[];
  globalOverlays: TextOverlay[];
  /** 映像の明るさ・コントラスト・彩度(工程14のチェックで、光の補正として決める)。 */
  videoAdjust?: VideoAdjust | null;
  /** BGM(工程13で入れる。無ければnull)。 */
  bgm?: ProjectBgm | null;
  /** 基本テロップの見た目(工程10でAIが手本とクセ帳を見て決める)。無ければプロジェクトの設定のまま。 */
  captionLook?: { fontFamily: CaptionFontFamily; captionStyle: CaptionStyle; primaryColor: string } | null;
  /** ランキング・「〇選」の枠に入れる項目(工程10でAIが決める)。場面を外しても出る時刻を合わせ直せるよう、字幕のクリップで覚える。 */
  frameFills?: FrameFill[];
  /** AIが描いた図(ランキング・比べる動画以外の型。工程8で土台、工程10で部品を決める)。 */
  figure?: FigureDraft | null;
  /** 図を画面に置いた物(placeFigureで作る。プロジェクトの画像・画面に出す文字に足して見せる)。 */
  figureImages?: ImageOverlay[];
  figureTexts?: TextOverlay[];
  /** 見た目の手本の型で使う出し方(工程8。話の内容が手本の出し方と合わない時は none にして、話の内容に合う物を置く)。 */
  templateKind?: "ranking" | "compare" | "none";
  /** 型の最後の一言の文言(工程8でAIが今回の話に合わせて書く)。 */
  templateCta?: string;
  /** 枠・カードに入れる項目名ごとの画像(工程10で、画像の棚から選ぶ)。 */
  fillImageSrcs?: Record<string, string>;
  /** 比べる動画で、選ばれた方に丸を付ける所(工程10でAIが決める。frame はカードの番号、key は言い切った字幕のクリップ)。 */
  templateMarks?: { frame: number; key: string; sourceSeconds: number }[];
  /** 型どおりに置いた画像・丸(placeTemplateFillsで作る。プロジェクトの画像・図形に足して見せる)。 */
  templateImages?: ImageOverlay[];
  templateShapes?: ShapeOverlay[];
  /** 作り始める前に把握した音声の内容(2026-12-22 MASAKIさん。工程8で聞き、工程10でも使う。null は読み取れなかった印)。 */
  speechGrasp?: SpeechGrasp | null;
};

/** 工程8でAIが決める、画面に置く物の型。ranking=左に縦の枠、compare=下に比べるカード2枚、figure=AIが描く図、none=何も置かない。 */
export type ObjectLayout = "ranking" | "compare" | "figure" | "none";

/** 枠に入れる項目。frame は枠の番号(上から1〜)、key はその項目を言い始めるクリップ、sourceSeconds はその元の動画での時刻。 */
export type FrameFill = { frame: number; key: string; sourceSeconds: number; label: string };

/** 工程の結果(先方の確認用の説明)。工程12(チェック)は、チェック項目ごとの結果も持つ。 */
export type StepResult = {
  note: string;
  details?: string[];
  checks?: CheckItem[];
  at: string;
  /** 新しい型での初回だけ: 工程10の確かめで、作り直すと直る見込みがある所があった時の、作り直す工程と理由(2026-12-23 firstRun.ts)。 */
  selfReview?: { fromStep: number; reasons: string[] };
};
/**
 * 工程ごとの結果と、その工程を終えた時点の状態(やり直す時は、1つ前の工程の状態から始める)。
 * reviewedは、目で確かめるチェック項目に人が付けたチェック。
 */
export type EditStepsRecord = {
  results: Record<number, StepResult>;
  snapshots: Record<number, StepState>;
  reviewed?: Record<string, boolean>;
};

/** 話している区間(元の動画の秒数)。 */
export type SpeechSpan = [number, number];

const round2 = (value: number) => Math.round(value * 100) / 100;
const segmentEnd = (segment: ProjectSegment) => segment.startFromSeconds + segment.durationInSeconds;

/** 新しいクリップを作る(字幕・演出は空)。keyは呼び出し側で決める(サーバーとテストで作り方が違うため)。 */
const makeSegment = (key: string, start: number, end: number, base?: ProjectSegment): ProjectSegment => ({
  ...(base ?? { caption: "", captionAnimation: "pop", volume: 1 }),
  key,
  startFromSeconds: round2(start),
  durationInSeconds: round2(end - start),
});

/** 1. メイン映像を配置する: カット画面で残した範囲を、そのまま順に並べる。 */
export const placeMainFootage = (
  keepRanges: { startFromSeconds: number; durationInSeconds: number }[],
  newKey: () => string
): ProjectSegment[] =>
  keepRanges
    .filter((range) => range.durationInSeconds > 0)
    .map((range) => makeSegment(newKey(), range.startFromSeconds, range.startFromSeconds + range.durationInSeconds));

/** 話し始めの少し前から残す余白(秒)。ぴったり切ると、最初の音が欠けて聞こえる。 */
const LEAD_IN_SECONDS = 0.15;

/**
 * 2. 話し始める前の不要な部分を削除する: 最初に話し始める所より前を切る。
 * 話し声の無いクリップが先頭に続く時は、そのクリップごと外す。
 */
export const trimBeforeSpeech = (segments: ProjectSegment[], spans: SpeechSpan[]): { segments: ProjectSegment[]; removedSeconds: number } => {
  const result = [...segments];
  let removedSeconds = 0;
  while (result.length > 0) {
    const first = result[0];
    const speech = spans.find(([start, end]) => end > first.startFromSeconds && start < segmentEnd(first));
    if (!speech) {
      removedSeconds += first.durationInSeconds;
      result.shift();
      continue;
    }
    const newStart = Math.max(first.startFromSeconds, speech[0] - LEAD_IN_SECONDS);
    removedSeconds += newStart - first.startFromSeconds;
    result[0] = { ...first, startFromSeconds: round2(newStart), durationInSeconds: round2(segmentEnd(first) - newStart) };
    break;
  }
  return { segments: result, removedSeconds: round2(removedSeconds) };
};

/** クリップ列から、元の動画の秒数の範囲を取り除く(範囲にかかるクリップは前後に分ける)。 */
export const removeRanges = (
  segments: ProjectSegment[],
  ranges: { start: number; end: number }[],
  newKey: () => string,
  minSeconds = 0.2
): ProjectSegment[] => {
  const sorted = [...ranges].filter((range) => range.end > range.start).sort((a, b) => a.start - b.start);
  return segments.flatMap((segment) => {
    let pieces: [number, number][] = [[segment.startFromSeconds, segmentEnd(segment)]];
    for (const range of sorted) {
      pieces = pieces.flatMap(([start, end]): [number, number][] => {
        if (range.end <= start || range.start >= end) return [[start, end]];
        return [
          ...(range.start > start ? [[start, range.start] as [number, number]] : []),
          ...(range.end < end ? [[range.end, end] as [number, number]] : []),
        ];
      });
    }
    return pieces
      .filter(([start, end]) => end - start >= minSeconds)
      .map(([start, end], index) => (index === 0 && start === segment.startFromSeconds && end === segmentEnd(segment)
        ? segment
        : makeSegment(index === 0 ? segment.key : newKey(), start, end, segment)));
  });
};

/** 話し終えてから切るまでに残す間の上限(秒)。 */
const MAX_TAIL_AFTER_SPEECH_SECONDS = 0.15;
/** これより短いクリップは、つないだ時に一瞬のちらつきになるので外す(秒)。 */
const MIN_JOINED_SECONDS = 0.3;

/**
 * 5. 話の流れが自然になるように前後の映像をつなぐ: 切れ目を近くの一番静かな所へ寄せ(言葉の途中で切らない)、
 * ちらつきになる短すぎるクリップを外し、元の動画で続いているクリップはひとつにまとめる。
 */
export const smoothJoins = (
  segments: ProjectSegment[],
  snap: (seconds: number) => number,
  spans: SpeechSpan[] = []
): { segments: ProjectSegment[]; snapped: number; dropped: number; merged: number } => {
  let snapped = 0;
  const moved = segments.map((segment, index) => {
    // 先頭の入りは工程2で決めたので動かさない
    const start = index === 0 ? segment.startFromSeconds : snap(segment.startFromSeconds);
    // 終わりは、話し終えてから切れるまでが0.2秒を超えないようにする(チェック項目: 0.2秒以上カットが遅れていないか)
    const lastSpeechEnd = spans
      .filter(([s, e]) => e > segment.startFromSeconds && s < segmentEnd(segment))
      .reduce((latest, [, e]) => Math.max(latest, Math.min(e, segmentEnd(segment))), -Infinity);
    const end = Math.min(snap(segmentEnd(segment)), lastSpeechEnd > -Infinity ? lastSpeechEnd + MAX_TAIL_AFTER_SPEECH_SECONDS : Infinity);
    if (start !== segment.startFromSeconds) snapped++;
    if (end !== segmentEnd(segment)) snapped++;
    return { ...segment, startFromSeconds: round2(start), durationInSeconds: round2(end - start) };
  });
  const kept = moved.filter((segment) => segment.durationInSeconds >= MIN_JOINED_SECONDS);
  const result: ProjectSegment[] = [];
  let merged = 0;
  for (const segment of kept) {
    const previous = result.at(-1);
    if (previous && Math.abs(segment.startFromSeconds - segmentEnd(previous)) < 0.05) {
      result[result.length - 1] = { ...previous, durationInSeconds: round2(segmentEnd(segment) - previous.startFromSeconds) };
      merged++;
    } else {
      result.push(segment);
    }
  }
  return { segments: result, snapped, dropped: moved.length - kept.length, merged };
};

/** 顔の中心を置く高さ(画面の上からの%)。編集マニュアル: 人物の顔は中央より少し高めに。 */
export const FACE_TARGET_Y_PERCENT = 40;
/** これより顔が低ければ寄せる(%)。 */
const FACE_LOW_Y_PERCENT = 45;
const MAX_FRAMING_SCALE = 1.4;

/**
 * 6. 映像を拡大し、人物の位置を整える: 顔の中心が画面の中央より少し上(縦40%)に来るように寄せる。
 * 寄せは「ある点を中心に拡大する」形なので、顔が上へ動くような中心を、倍率を少しずつ上げながら探す。
 * 顔がもう十分高ければ寄せない(null)。
 */
export const framingForFace = (face: FaceBox): VideoFraming | null => {
  if (face.yPercent <= FACE_LOW_Y_PERCENT) return null;
  for (let scale = 1.15; scale <= MAX_FRAMING_SCALE + 1e-9; scale += 0.05) {
    // 拡大の中心focusYのとき、顔はfocusY + (face.y - focusY) * scale に動く。それが目標の高さになる中心を求める
    const focusY = (scale * face.yPercent - FACE_TARGET_Y_PERCENT) / (scale - 1);
    if (focusY >= 0 && focusY <= 100) {
      return { scale: round2(scale), focusXPercent: round2(face.xPercent), focusYPercent: round2(focusY) };
    }
  }
  return { scale: MAX_FRAMING_SCALE, focusXPercent: round2(face.xPercent), focusYPercent: 100 };
};

/**
 * 見た目の手本から読み取った配置(工程6・7・8で、人物・字幕・タイトル・枠を手本と同じ所に置く)。
 * 位置・大きさは画面の幅・高さに対する%。手本に無い物はnull。
 */
export type ReferenceLayout = {
  face: { xPercent: number; yPercent: number; heightPercent: number } | null;
  caption: { topPercent: number; fontSize: CaptionFontSize } | null;
  title: { align: "left" | "center"; xPercent: number; yPercent: number; fontSizePx: number } | null;
  frames: { xPercent: number; widthPercent: number } | null;
};

/** 字幕の文字の基準の大きさ(px。縦1920px。CAPTION_FONT_SIZE_SCALEを掛けた物が、実際の大きさ)。 */
const CAPTION_BASE_FONT_PX = 48;

/** AIが読み取った手本の配置を、使える形に直す(字幕の大きさは一番近い段階に、タイトルの大きさはpxに)。 */
export const toReferenceLayout = (raw: {
  face: { xPercent: number; yPercent: number; heightPercent: number } | null;
  caption: { topPercent: number; charHeightPercent: number } | null;
  title: { align: "left" | "center"; xPercent: number; yPercent: number; charHeightPercent: number } | null;
  frames: { xPercent: number; widthPercent: number } | null;
}): ReferenceLayout => {
  const nearestSize = (charHeightPercent: number): CaptionFontSize => {
    const px = (charHeightPercent / 100) * 1920;
    return (Object.entries(CAPTION_FONT_SIZE_SCALE) as [CaptionFontSize, number][]).reduce((best, entry) =>
      Math.abs(entry[1] * CAPTION_BASE_FONT_PX - px) < Math.abs(best[1] * CAPTION_BASE_FONT_PX - px) ? entry : best
    )[0];
  };
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  return {
    face: raw.face && raw.face.heightPercent >= 3 ? raw.face : null,
    caption: raw.caption ? { topPercent: raw.caption.topPercent, fontSize: nearestSize(raw.caption.charHeightPercent) } : null,
    title: raw.title
      ? {
          align: raw.title.align,
          xPercent: raw.title.xPercent,
          yPercent: raw.title.yPercent,
          fontSizePx: Math.round(clamp((raw.title.charHeightPercent / 100) * 1920, 36, 110)),
        }
      : null,
    frames: raw.frames && raw.frames.widthPercent >= 10 ? raw.frames : null,
  };
};

/**
 * 6. 見た目の手本がある時: 顔が手本の人物と同じ位置・同じ大きさに映るように寄せる。
 * 拡大(1〜2倍)しかできないので、手本より顔が大きく映っている時は、位置だけ合わせる。ほとんど同じならnull(寄せない)。
 */
/** 顔の位置を手本に合わせるための拡大の上限(倍)。 */
const MAX_POSITION_SCALE = 1.5;

export const framingToMatch = (
  face: FaceBox,
  target: { xPercent: number; yPercent: number; heightPercent: number },
  options: { sizeFirst?: boolean } = {}
): VideoFraming | null => {
  let scale = Math.min(2, Math.max(1, target.heightPercent / Math.max(1, face.heightPercent)));
  if (options.sizeFirst) {
    // 型があって手本に合わせる時(12/2 内藤さん「動画全体の拡大も手本に合わせる」): 拡大は顔の大きさの比だけで決める。
    // 位置のために拡大を足すと、ランキングで人を右へ動かすために1.5倍になり、手本より顔が大きく映っていた。位置はこの倍率で届く所まで動かす
    if (scale < 1.03 && Math.abs(face.xPercent - target.xPercent) <= 4 && Math.abs(face.yPercent - target.yPercent) <= 4) return null;
    if (scale < 1.01) return null;
    const reachFocus = (position: number, goal: number) => Math.min(100, Math.max(0, (scale * position - goal) / (scale - 1)));
    return { scale: round2(scale), focusXPercent: round2(reachFocus(face.xPercent, target.xPercent)), focusYPercent: round2(reachFocus(face.yPercent, target.yPercent)) };
  }
  const moveX = Math.abs(face.xPercent - target.xPercent);
  const moveY = Math.abs(face.yPercent - target.yPercent);
  if (scale < 1.05 && moveX <= 4 && moveY <= 4) return null;
  // 顔を手本の位置まで動かすのに要る倍率(拡大の中心を画面の端に置いた時に届く倍率)。以前は1.15倍で止めていて、
  // 真ん中の人を手本どおり右寄りに動かせなかった。顔が大きくなりすぎないよう、位置のための拡大は1.5倍まで
  const reach = (position: number, goal: number) =>
    goal > position ? goal / Math.max(1, position) : goal < position ? (100 - goal) / Math.max(1, 100 - position) : 1;
  const forPosition = Math.min(MAX_POSITION_SCALE, Math.max(reach(face.xPercent, target.xPercent), reach(face.yPercent, target.yPercent)));
  scale = Math.min(2, Math.max(scale, forPosition, 1.15));
  // 拡大の中心focusのとき、顔は focus + (face - focus) * scale に動く。それが手本の位置になる中心を求める
  const focus = (position: number, goal: number) => Math.min(100, Math.max(0, (scale * position - goal) / (scale - 1)));
  return { scale: round2(scale), focusXPercent: round2(focus(face.xPercent, target.xPercent)), focusYPercent: round2(focus(face.yPercent, target.yPercent)) };
};

/**
 * 横に並ぶ枠の列(ランキングの左の列など)に顔がかかる時、かからなくなるまで拡大を足す(1.5倍まで)。
 * 12/17 見比べ: ランキングで、顔の大きさの比(1.13倍)だけでは顔を手本の位置(右寄り)まで動かせず、空の1位の枠が顔の左端に重なった。
 * 手本では枠と顔は重ならないので、大きさより重ならないことを先にする。縦の目標は同じ倍率で届く所まで。
 * column は枠の列の左端・右端(%)。顔の幅の5%分(パンチの寄りで広がる分)と1%の間をあける。
 */
export const clearOfFrameColumn = (
  face: FaceBox,
  framing: VideoFraming | null,
  target: { xPercent: number; yPercent: number },
  column: { left: number; right: number }
): VideoFraming | null => {
  const onLeft = column.right <= 50;
  const clear = (scale: number, focusX: number) => {
    const center = focusX + (face.xPercent - focusX) * scale;
    const half = (face.widthPercent * scale * 1.1) / 2;
    return onLeft ? center - half >= column.right + 1 : center + half <= column.left - 1;
  };
  const start = framing?.scale ?? 1;
  if (clear(start, framing?.focusXPercent ?? 50)) return framing;
  const focusOf = (scale: number, position: number, goal: number) => Math.min(100, Math.max(0, (scale * position - goal) / (scale - 1)));
  for (let scale = Math.max(1.01, start); scale <= MAX_POSITION_SCALE + 1e-9; scale += 0.01) {
    // 枠から離す向きへ、届くだけ動かす(左の列なら右の端、右の列なら左の端を中心に拡大)
    const focusX = onLeft ? 0 : 100;
    if (clear(scale, focusX)) {
      const goalX = onLeft ? Math.max(target.xPercent, column.right + 1 + (face.widthPercent * scale * 1.1) / 2) : Math.min(target.xPercent, column.left - 1 - (face.widthPercent * scale * 1.1) / 2);
      return { scale: round2(scale), focusXPercent: round2(focusOf(scale, face.xPercent, goalX)), focusYPercent: round2(focusOf(scale, face.yPercent, target.yPercent)) };
    }
  }
  return framing;
};

/**
 * 字幕を顎からどれだけ下げるか(%)と、字幕の下端の限界(%。下の決まった位置と同じ)。
 * 2026-12-15 内藤さん「テロップの初期位置は、演者の顎先から下に0.5cm下げたところ。どの動画にも使う決め」(同じ日に1cmから0.5cmに変更)。
 * 0.5cmは、縦の動画をスマホの幅いっぱいに見た時(画面の高さがおよそ12〜13cm)の0.5cmで、画面の高さの4%(約77px)。
 */
export const CHIN_GAP_PERCENT = 4;
const CAPTION_LOWEST_BOTTOM_PERCENT = 100 - (160 / 1920) * 100;

/**
 * 7. テロップの位置を決める: 演者の顎先から0.5cm下に、動画全体で固定する(演者とテロップが被らない)。
 * 顎の下に字幕が収まらない時はnull(下の決まった位置を使う)。
 */
export const chinCaptionY = (
  face: FaceBox,
  framing: VideoFraming | null,
  look: { style: CaptionStyle; fontSize: CaptionFontSize; sizeScale?: number },
  sampleText = "テロップの高さの見本\n2行目"
): number | null => {
  // 顎先 = 顔の範囲の下の端(余白を足さない)を、拡大した後の画面の上に移した所
  const rawChin = face.yPercent + face.heightPercent / 2;
  const chin = framing ? framing.focusYPercent + (rawChin - framing.focusYPercent) * framing.scale : rawChin;
  // 4%は顎先から「1行目の字の上の端」まで(2026-12-31 MASAKIさん)。字幕を置く高さは行の箱の上の端なので、
  // 箱の上から字(白い縁を含む)の上の端までの分を引く
  const fontPx = 48 * CAPTION_FONT_SIZE_SCALE[look.fontSize] * (look.sizeScale ?? 1);
  const glyphGap = ((CAPTION_GLYPH_TOP_EM * fontPx) / VIDEO_HEIGHT) * 100;
  const y = Math.round((chin + CHIN_GAP_PERCENT - glyphGap) * 10) / 10;
  const band = captionBox(sampleText, "top", look.style, look.fontSize);
  return y + (band.bottom - band.top) <= CAPTION_LOWEST_BOTTOM_PERCENT ? y : null;
};

/**
 * 7. 顎の決めで高さを決めた時の字幕の置き方: 1行目の上の端を captionYPercent に置く(型の「下の端」「真ん中」で固定しない)。
 * 2026-12-31 MASAKIさん「ふつうのテロップの高さは、顎先からテロップの1行目の上の端まで4%。最初から最後まで統一」。
 * 前は型の下の端(bottomPercent)を顎の高さの分だけずらしていたので、上の端が行の数と縮める倍率で動いた
 * (症状ランキング 12/30: 字幕が全部1行になり、上の端が顎先+4%より約6%下。12/23 の Gemini 版は2行が多く約1%下)。
 */
export const topAnchoredLayout = (layout: CaptionLayout): CaptionLayout => {
  const { bottomPercent: _bottom, centerPercent: _center, ...rest } = layout;
  return rest;
};

/**
 * 7. 見た目の手本がある時: 字幕を手本の字幕と同じ高さに固定する(画面の下の見える所に収まるように)。
 */
export const referenceCaptionY = (
  topPercent: number,
  look: { style: CaptionStyle; fontSize: CaptionFontSize },
  sampleText = "テロップの高さの見本\n2行目"
): number => {
  const band = captionBox(sampleText, "top", look.style, look.fontSize);
  const lowest = CAPTION_LOWEST_BOTTOM_PERCENT - (band.bottom - band.top);
  return Math.round(Math.min(lowest, Math.max(TITLE_TOP_LIMIT_PERCENT, topPercent)) * 10) / 10;
};

/** テロップの帯の高さ(%)。2行のテロップが入る高さで見積もる。 */
export const captionBandHeight = (style: CaptionStyle, fontSize: CaptionFontSize): number => {
  const band = captionBox("テロップの高さの見本\n2行目", "top", style, fontSize);
  return band.bottom - band.top;
};

/** 左上のタイトルの位置・大きさ(%・px)。 */
const TITLE_STYLE = { xPercent: 7, yPercent: 12, fontSizePx: 64 } as const;
/** タイトルの右端・上端の限界(%)。TikTokの右側のボタン・上の検索欄にかからない所まで。 */
const TITLE_RIGHT_LIMIT_PERCENT = 86;
const TITLE_TOP_LIMIT_PERCENT = 9;
/** ランキングの枠の並べ方: 画面の左側に縦に並べる(%)。 */
const FRAME_X_PERCENT = 20;
const FRAME_WIDTH_PERCENT = 30;
const FRAME_GAP_PERCENT = 1.5;
/** 枠を並べてよい一番下(%)。TikTokの説明文で隠れる所(下22%)の手前まで。 */
const FRAME_LOWEST_PERCENT = 77;
/** 枠1つの高さの上限(%)。枠が少ない時に大きくなりすぎないように。 */
const FRAME_MAX_HEIGHT_PERCENT = 11;
/**
 * 2つを比べる動画(日本と韓国など。工程8でAIが型を compare と答えた時)は、番号は付けずに、
 * 画面の下へ2枚のカードを横に並べる。
 * 横は、左の余白(7%)からTikTokの右側のボタンの手前(86%)までに収める。
 */
const COMPARE_CARD_CENTERS_PERCENT = [27, 66] as const;
const COMPARE_CARD_WIDTH_PERCENT = 36;
const COMPARE_CARD_MAX_HEIGHT_PERCENT = 14;
/** これより低い所しか空いていない時は、テロップの下ではなく上に置く(%)。 */
const COMPARE_CARD_MIN_HEIGHT_PERCENT = 8;

const compareCards = (params: {
  top: number;
  captionTopPercent: number;
  captionBottomPercent?: number;
  accentColor: string;
  frameStyle?: ObjectStyle["frame"];
}): ShapeOverlay[] => {
  // テロップが顎の下(画面の途中)にあり、その下に十分な高さがあれば、テロップの下へ。無ければテロップの上の一番下へ
  const below =
    params.captionBottomPercent !== undefined ? ([params.captionBottomPercent + 2, FRAME_LOWEST_PERCENT] as const) : null;
  const [from, to] =
    below && below[1] - below[0] >= COMPARE_CARD_MIN_HEIGHT_PERCENT ? below : ([params.top, params.captionTopPercent - 2] as const);
  const height = Math.min(COMPARE_CARD_MAX_HEIGHT_PERCENT, to - from);
  if (height <= 2) return [];
  const y = round2(to - height / 2);
  return COMPARE_CARD_CENTERS_PERCENT.map((x) => ({
    kind: "rect" as const,
    startOffsetSeconds: 0,
    xPercent: x,
    yPercent: y,
    widthPercent: COMPARE_CARD_WIDTH_PERCENT,
    heightPercent: round2(height),
    borderColor: params.frameStyle?.borderColor ?? params.accentColor,
    borderWidthPx: params.frameStyle?.borderWidthPx ?? 6,
    fillColor: params.frameStyle ? (params.frameStyle.fillColor ?? undefined) : "#FFFFFF",
    fillOpacity: 0.85,
    cornerRadiusPx: params.frameStyle?.cornerRadiusPx ?? 16,
    animation: params.frameStyle?.animation ?? "fade",
  }));
};

/** タイトルの縁取りの見える太さ(文字の大きさに対する割合)。 */
const TITLE_STROKE_RATIO = 0.06;

/**
 * 8. 必要なオブジェクトを作る: 左上のタイトルテロップと、ランキングの枠(N個を左に縦に並べ、番号を付ける)。
 * 比べる動画(layout=compare)では、カード2枚を下に横に並べる(compareCards)。
 * 枠は、タイトルの下からテロップの帯の上まで(テロップと被らないように)に収める。
 */
/**
 * タイトル・枠の見た目(工程8でAIが手本とクセ帳を見て決める)。省略した時は、白い文字に黒の縁取りのタイトルと、
 * 差し色の線の白い枠にする。
 */
export type ObjectStyle = {
  title?: { fontFamily?: CaptionFontFamily; textColor: string; strokeColor: string | null; bandColor: string | null; animation: CaptionAnimation };
  frame?: { borderColor: string; borderWidthPx: number; fillColor: string | null; cornerRadiusPx: number; numberColor: string; animation: CaptionAnimation };
};

export const buildObjects = (params: {
  title: string;
  /** 置く物の型。ranking は frameCount 個の枠を左に縦に、compare は比べるカード2枚を下に並べる。 */
  layout: ObjectLayout;
  frameCount: number;
  captionTopPercent: number;
  /** テロップの帯の下端(%)。顎の下に固定した時は、枠をテロップの上と下に分けて並べる(帯には置かない)。 */
  captionBottomPercent?: number;
  accentColor: string;
  style?: ObjectStyle;
  /** 見た目の手本から読み取った、タイトルと枠の位置・大きさ(無ければ決まった位置)。 */
  placement?: Pick<ReferenceLayout, "title" | "frames">;
}): { globalOverlays: TextOverlay[]; globalShapes: ShapeOverlay[] } => {
  const titleStyle = params.style?.title;
  const frameStyle = params.style?.frame;
  // タイトルは、左の余白から画面の右86%(TikTokの右側のボタンの手前)までに収める。長ければ文字を小さくする
  // (自動で2行にすると「看護/師」のように言葉の途中で切れたため、改行はAIが意味の切れ目に入れた時だけ)
  const placedTitle = params.placement?.title ?? null;
  const centered = placedTitle?.align === "center";
  // 左寄せは左端から、中央寄せは中心から、TikTokの右側のボタンの手前(86%)と左の余白までに収まる幅
  const titleLeft = placedTitle && !centered ? Math.min(60, Math.max(3, placedTitle.xPercent)) : TITLE_STYLE.xPercent;
  const titleCenter = centered ? Math.min(60, Math.max(20, placedTitle.xPercent)) : 0;
  const maxWidthPx =
    ((centered ? 2 * Math.min(titleCenter - 3, TITLE_RIGHT_LIMIT_PERCENT - titleCenter) : TITLE_RIGHT_LIMIT_PERCENT - titleLeft) / 100) * 1080;
  const titleText = params.title;
  // 幅は、チェック項目(隠れる所に出ていないか)と同じ見積もりで測る: 半角は全角の半分、帯がある時は左右の余白0.8文字ぶん、
  // 帯が無い時も縁取りの分0.3文字ぶんを足す(以前は余白を入れずに置いていて、帯付きの長いタイトルの左端が隠れる所にかかった)
  const longestEm = estimateTextWidthPx(titleText, 1);
  const paddingEm = titleStyle?.bandColor ? 0.8 : 0.3;
  const fontSizePx = Math.max(36, Math.min(placedTitle?.fontSizePx ?? TITLE_STYLE.fontSizePx, Math.floor(maxWidthPx / (longestEm + paddingEm))));
  // 上の端が、TikTokの検索欄で隠れる所(画面の上8%)より下に来るように置く
  const titleHalfHeight = (titleText.split("\n").length * fontSizePx * 1.2 + fontSizePx * 0.2) * 100 / 1920 / 2;
  const title: TextOverlay = {
    text: titleText,
    startOffsetSeconds: 0,
    xPercent: TITLE_STYLE.xPercent,
    yPercent: round2(Math.max(placedTitle?.yPercent ?? TITLE_STYLE.yPercent, TITLE_TOP_LIMIT_PERCENT + titleHalfHeight)),
    textAlign: centered ? "center" : "left",
    fontSizePx,
    color: titleStyle?.textColor ?? "#FFFFFF",
    strokeColor: titleStyle ? (titleStyle.strokeColor ?? undefined) : "#000000",
    // 縁取りは細めにする(太い書体に太い縁取りが重なると、文字がつぶれて読めなかった)
    strokeWidthPx: Math.max(3, Math.round(fontSizePx * TITLE_STROKE_RATIO)),
    backgroundColor: titleStyle?.bandColor ?? undefined,
    fontFamily: titleStyle?.fontFamily,
    rotationDeg: 0,
    animation: titleStyle?.animation ?? "fade",
  };
  // 左寄せの文字は、xPercentを文字の中心として扱う描画に合わせ、文字幅の半分だけ右へずらす
  const titleWidthPercent = ((longestEm + paddingEm) * fontSizePx * 100) / 1080;
  title.xPercent = round2(centered ? titleCenter : titleLeft + titleWidthPercent / 2);
  if (params.layout === "compare") {
    const titleBottom = title.yPercent + (titleText.split("\n").length * fontSizePx * 1.3 * 100) / 1920 / 2 + 3;
    return { globalOverlays: [title], globalShapes: compareCards({ ...params, top: titleBottom, frameStyle }) };
  }
  if (params.layout !== "ranking" || params.frameCount < 2) return { globalOverlays: [title], globalShapes: [] };

  const titleLines = titleText.split("\n").length;
  const top = title.yPercent + (titleLines * fontSizePx * 1.3 * 100) / 1920 / 2 + 3;
  // 枠を並べられる所: タイトルの下からテロップの帯の上まで。テロップが画面の途中(顎の下)にある時は、帯の下から
  // 画面の下の見える所(セーフティゾーンの下端)までも使う。以前は帯の上だけに詰めていて、枠がとても細くなっていた
  const areas: [number, number][] = [[top, params.captionTopPercent - 2]];
  if (params.captionBottomPercent !== undefined && params.captionBottomPercent + 2 < FRAME_LOWEST_PERCENT) {
    areas.push([params.captionBottomPercent + 2, FRAME_LOWEST_PERCENT]);
  }
  const usable = areas.filter(([from, to]) => to - from > 3);
  // 全部の枠が入る、一番大きい高さを探す(場所が分かれていると、余りの分だけ入る数が減るため)
  const fits = (height: number) =>
    usable.reduce((sum, [from, to]) => sum + Math.floor((to - from + FRAME_GAP_PERCENT + 0.01) / (height + FRAME_GAP_PERCENT)), 0) >=
    params.frameCount;
  let frameHeight = FRAME_MAX_HEIGHT_PERCENT;
  while (frameHeight > 2 && !fits(frameHeight)) frameHeight -= 0.1;
  // 上から順に、入る所へ枠を置いていく(入りきらない所は次の場所へ)
  const centers: number[] = [];
  for (const [from, to] of usable) {
    let y = from + frameHeight / 2;
    while (centers.length < params.frameCount && y + frameHeight / 2 <= to + 0.01) {
      centers.push(y);
      y += frameHeight + FRAME_GAP_PERCENT;
    }
  }
  // 枠の横の位置・幅は、見た目の手本があれば手本に合わせる(画面の左右の見える所に収める)
  const frameWidth = Math.min(60, Math.max(20, params.placement?.frames?.widthPercent ?? FRAME_WIDTH_PERCENT));
  const frameX = Math.min(TITLE_RIGHT_LIMIT_PERCENT - frameWidth / 2, Math.max(3 + frameWidth / 2, params.placement?.frames?.xPercent ?? FRAME_X_PERCENT));
  const shapes: ShapeOverlay[] = [];
  const labels: TextOverlay[] = [];
  for (let i = 0; i < centers.length; i++) {
    const y = round2(centers[i]);
    shapes.push({
      kind: "rect",
      startOffsetSeconds: 0,
      xPercent: round2(frameX),
      yPercent: y,
      widthPercent: round2(frameWidth),
      heightPercent: round2(frameHeight),
      borderColor: frameStyle?.borderColor ?? params.accentColor,
      borderWidthPx: frameStyle?.borderWidthPx ?? 6,
      fillColor: frameStyle ? (frameStyle.fillColor ?? undefined) : "#FFFFFF",
      fillOpacity: 0.85,
      cornerRadiusPx: frameStyle?.cornerRadiusPx ?? 16,
      animation: frameStyle?.animation ?? "fade",
    });
    labels.push({
      text: String(i + 1),
      startOffsetSeconds: 0,
      xPercent: round2(frameX - frameWidth / 2 + 3),
      yPercent: y,
      fontSizePx: Math.max(32, Math.min(56, Math.round((frameHeight / 100) * 1920 * 0.45))),
      color: frameStyle?.numberColor ?? params.accentColor,
      fontFamily: titleStyle?.fontFamily,
      rotationDeg: 0,
      animation: frameStyle?.animation ?? "fade",
    });
  }
  return { globalOverlays: [title, ...labels], globalShapes: shapes };
};

/** 書き起こした字幕のかたまり(元の動画の秒数)。 */
export type CaptionPhrase = { start: number; end: number; text: string };

/** 字幕の切り替わりを、話し始めに寄せる範囲(秒)。書き起こしのAIが答える秒数は、声から0.8秒ほどずれることがあった。 */
const ALIGN_WINDOW_SECONDS = 0.8;
/** 字幕は、声が出る少し前に出す(秒)。 */
const ALIGN_LEAD_SECONDS = 0.05;
/** 寄せても、1つの字幕はこれより短くしない(秒)。 */
const ALIGN_MIN_PHRASE_SECONDS = 0.4;

/**
 * 9. 書き起こした字幕の出始めを、実際に声が出始めた所(間のあとの話し始め)に合わせる。
 * AIが答える秒数のままだと、字幕が声より遅れたり早すぎたりした(完成の動画で測ると、前後に0.7〜0.8秒ずれる所があった)。
 * 近くに話し始めが無い所(話が切れ目なく続いている所)は、quiet があれば近くの一番静かな所へ寄せ、無ければそのまま。
 * 前の字幕とつながっていた時は、前の字幕の終わりも同じだけ動かす。
 */
export const alignPhrasesToSpeech = (
  phrases: CaptionPhrase[],
  spans: [number, number][],
  quiet?: (seconds: number) => number
): CaptionPhrase[] => {
  const onsets = spans.map(([start]) => start);
  const out = phrases.map((phrase) => ({ ...phrase }));
  for (let i = 0; i < out.length; i++) {
    const phrase = out[i];
    const prev = out[i - 1];
    const lowest = (prev ? prev.start + ALIGN_MIN_PHRASE_SECONDS : -Infinity) + ALIGN_LEAD_SECONDS;
    const highest = phrase.end - ALIGN_MIN_PHRASE_SECONDS + ALIGN_LEAD_SECONDS;
    const near = onsets.filter((onset) => Math.abs(onset - phrase.start) <= ALIGN_WINDOW_SECONDS && onset >= lowest && onset <= highest);
    let start = phrase.start;
    if (near.length > 0) {
      const onset = near.reduce((best, onset) => (Math.abs(onset - phrase.start) < Math.abs(best - phrase.start) ? onset : best));
      start = Math.max(0, onset - ALIGN_LEAD_SECONDS);
    } else if (quiet) {
      const snapped = quiet(phrase.start);
      if (snapped >= lowest - ALIGN_LEAD_SECONDS && snapped <= highest - ALIGN_LEAD_SECONDS) start = snapped;
    }
    start = Math.round(start * 100) / 100;
    if (prev && prev.end >= phrase.start - 0.05) prev.end = start;
    else if (prev && prev.end > start) prev.end = start;
    phrase.start = start;
  }
  return out;
};

/**
 * 9. テロップを入力する: 書き起こした字幕のかたまりごとにクリップを分け、それぞれに字幕を入れる(位置は工程7で固定)。
 * 短すぎるかたまり(0.3秒未満)は、前のクリップにまとめる。
 */
export const splitByCaptions = (segments: ProjectSegment[], phrases: CaptionPhrase[], newKey: () => string): ProjectSegment[] =>
  segments.flatMap((segment) => {
    const start = segment.startFromSeconds;
    const end = segmentEnd(segment);
    // 言葉は、その大半が入っているクリップにだけ入れる(前のクリップにほとんど入っている言葉の切れ端を、
    // 0.01秒のクリップや「慢性腎臓病CV」のような二重の字幕にしないため)
    const inside = phrases
      .filter((phrase) => {
        const overlap = Math.min(phrase.end, end) - Math.max(phrase.start, start);
        return phrase.text.trim() && (overlap >= 0.3 || overlap >= (phrase.end - phrase.start) * 0.6);
      })
      .map((phrase) => ({ start: Math.max(phrase.start, start), end: Math.min(phrase.end, end), text: phrase.text.trim() }));
    if (inside.length === 0) return [{ ...segment, caption: "" }];
    // クリップの頭と終わりまで隙間なく埋める(かたまりの間の短い間は前のかたまりに含める)
    const pieces: CaptionPhrase[] = [];
    for (const [index, phrase] of inside.entries()) {
      const pieceStart = index === 0 ? start : phrase.start;
      const pieceEnd = index === inside.length - 1 ? end : inside[index + 1].start;
      const previous = pieces.at(-1);
      if (previous && pieceEnd - pieceStart < MIN_JOINED_SECONDS) {
        previous.end = pieceEnd;
        previous.text = `${previous.text}${phrase.text}`;
      } else {
        pieces.push({ start: pieceStart, end: pieceEnd, text: phrase.text });
      }
    }
    return pieces.map((piece, index) => ({
      ...makeSegment(index === 0 ? segment.key : newKey(), piece.start, piece.end, segment),
      caption: piece.text,
      speechText: piece.text,
    }));
  });

/** 強調テロップの見た目の初期値(白い帯に黒い文字)と、鳴らす効果音。 */
// 文字の黒は、タイトルの縁取りと同じ#000000にそろえる(チェック項目: 4色以上色が混在していないか)
export const STEP_EMPHASIS = { band: true, bandColor: "#FFFFFF", textColor: "#000000" } as const;
export const STEP_EMPHASIS_SFX = "pop";
/** 強調テロップで人物に寄る倍率(少しだけ)。 */
export const STEP_EMPHASIS_ZOOM = 1.1;

/** 10. 強調したい言葉(のクリップ)を、強調テロップにする。見た目は工程10でAIが手本とクセ帳を見て決めた物(無ければ白い帯に黒い文字)。 */
/** 色の明るさ(0=黒〜1=白。人の目の感じ方に合わせた重み)。 */
const luminance = (hex: string): number => {
  const value = /^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1];
  if (!value) return 0.5;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(value.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const DARK_LUMINANCE = 0.3;
const LIGHT_LUMINANCE = 0.6;

/**
 * 帯の無い強調字幕(縁取り文字)の縁取りの色。文字も縁取りも暗い色(赤や青の文字に黒の縁取り)だと、
 * 黒い服などの暗い所に重なった時に読めなかったので、白の縁取りにする。文字も縁取りも明るい時は黒の縁取りにする。
 * 見分けがつく組み合わせなら、基本の字幕と同じ縁取りのまま(undefined)。
 */
export const emphasisStrokeColor = (textColor: string, baseStrokeColor: string): string | undefined => {
  const text = luminance(textColor);
  const stroke = luminance(baseStrokeColor);
  if (text < DARK_LUMINANCE && stroke < DARK_LUMINANCE) return "#FFFFFF";
  if (text > LIGHT_LUMINANCE && stroke > LIGHT_LUMINANCE) return "#000000";
  return undefined;
};

export const applyEmphasis = (
  segments: ProjectSegment[],
  keys: Set<string>,
  look?: {
    fontFamily?: CaptionFontFamily;
    textColor: string;
    bandColor: string | null;
    strokeColor?: string;
    scale?: number;
    outerStroke?: { color: string; widthPx: number };
    /** 手本の型から写した見た目(縁の色をツールが新しく作らない。2026-12-02 鈴木さんの②)。 */
    fromTemplate?: boolean;
  },
  /** 基本の字幕の見た目(縁取り文字の時、強調字幕の縁取りが読める色かを確かめるため)。 */
  baseLook?: { style: "outline" | "pill"; accentColor: string }
): ProjectSegment[] => {
  const strokeColor =
    look?.strokeColor ??
    (look && !look.fromTemplate && look.bandColor === null && baseLook?.style === "outline" ? emphasisStrokeColor(look.textColor, baseLook.accentColor) : undefined);
  const emphasis: CaptionEmphasis = look
    ? {
        band: look.bandColor !== null,
        bandColor: look.bandColor ?? undefined,
        textColor: look.textColor,
        fontFamily: look.fontFamily,
        ...(strokeColor ? { strokeColor } : {}),
        ...(look.scale ? { scale: look.scale } : {}),
        ...(look.outerStroke ? { outerStroke: look.outerStroke } : {}),
      }
    : { ...STEP_EMPHASIS };
  return segments.map((segment) =>
    keys.has(segment.key)
      ? { ...segment, captionEmphasis: emphasis }
      : { ...segment, captionEmphasis: undefined, emphasisSfxPresetId: undefined }
  );
};

/**
 * 11. 強調テロップに効果音を付け、少し人物を拡大する。
 * 2026-12-15 内藤さん「カメラの拡大(寄り)は、ネガティブテロップとポジティブテロップの時だけ。それ以外の所では拡大しない」。
 * ネガティブ/ポジティブのテロップ = 強調にした字幕(カメラマン・司会進行の字幕は除く)。それ以外の場面の寄りは外す。
 */
export const emphasisEffects = (segments: ProjectSegment[]): { segments: ProjectSegment[]; count: number } => {
  let count = 0;
  const result = segments.map((segment) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { zoom: _unused, ...plain } = segment;
    const toned = Boolean(segment.captionEmphasis) && segment.captionSpeakerRole !== "camera" && segment.captionSpeakerRole !== "host";
    if (!toned) return plain as ProjectSegment;
    const zoom: ClipZoom = {
      scale: STEP_EMPHASIS_ZOOM,
      style: "punch",
      focusXPercent: segment.faceBox?.xPercent ?? 50,
      focusYPercent: segment.faceBox?.yPercent ?? 40,
    };
    // 同じ字幕の続き(カットの切れ目の後)は、もう一度効果音を鳴らさない(寄りは字幕が出ている間続ける)
    if (segment.captionAnimation === "none") return { ...segment, emphasisSfxPresetId: undefined, zoom };
    count++;
    return { ...segment, emphasisSfxPresetId: STEP_EMPHASIS_SFX, zoom };
  });
  return { segments: result, count };
};

/** 枠の中の項目名の横位置(%)。左の番号の右から、枠の右端までの真ん中(枠の中心から3%右)。 */
const FRAME_FILL_OFFSET_PERCENT = 3;
export const FRAME_FILL_X_PERCENT = FRAME_X_PERCENT + FRAME_FILL_OFFSET_PERCENT;
/** 枠の中で項目名に使える幅(px。横1080pxの画面)。枠の幅から番号と余白の分(8%)を引く。 */
const frameFillWidthPx = (rect: ShapeOverlay) => ((rect.widthPercent - 8) / 100) * 1080;

/**
 * ランキング・「〇選」の枠に、項目名を入れる(その項目を言い始めた時から最後まで出したままにする)。
 * 枠と番号は工程8で作る。項目名は字幕ができてから(工程10で)決まるので、ここで入れる。
 * 場面を外した後(工程12)も呼び直して、出る時刻を合わせ直す(前に入れた項目名は入れ直す)。
 */
export const placeFrameFills = (state: StepState): StepState => {
  const fills = state.frameFills ?? [];
  const rects = state.globalShapes.filter((shape) => shape.kind === "rect" && !shape.decorative);
  // 比べる動画の2枚のカード(横に並ぶ)では、項目名をカードの真ん中に入れる
  const sideBySide = rects.length === 2 && rects[0].yPercent === rects[1].yPercent;
  // 前に入れた項目名(入れ直すので外す)。カードでは「名前\n中身」の形でも入れるので、カードの真ん中にある文字は全部外す
  const isFill = (overlay: TextOverlay) =>
    sideBySide
      ? rects.some((rect) => rect.xPercent === overlay.xPercent && rect.yPercent === overlay.yPercent)
      : fills.some((fill) => fill.label === overlay.text) &&
        rects.some((rect) => overlay.xPercent === round2(rect.xPercent + FRAME_FILL_OFFSET_PERCENT));
  const base = state.globalOverlays.filter((overlay) => !isFill(overlay));
  if (fills.length === 0) return { ...state, globalOverlays: base };
  // 完成の動画で、各クリップが始まる時刻
  const starts = new Map<string, number>();
  let t = 0;
  for (const segment of state.segments) {
    starts.set(segment.key, t);
    t += segment.durationInSeconds;
  }
  const startOf = (fill: FrameFill): number | undefined => {
    const direct = starts.get(fill.key);
    if (direct !== undefined) return direct;
    // 言い始めのクリップが外された時は、その後に来る最初のクリップから出す
    const after = state.segments.find((segment) => segment.startFromSeconds >= fill.sourceSeconds);
    return after ? starts.get(after.key) : undefined;
  };
  const labels: TextOverlay[] = [];
  if (sideBySide) {
    labels.push(...compareCardTexts(fills, rects, startOf, state.globalOverlays[0]?.fontFamily));
    return { ...state, globalOverlays: [...base, ...labels] };
  }
  for (const fill of fills) {
    const rect = rects[fill.frame - 1];
    const start = startOf(fill);
    if (!rect || start === undefined) continue;
    const number = base.find((overlay) => overlay.text === String(fill.frame) && Math.abs(overlay.yPercent - rect.yPercent) < 0.01);
    const heightPx = (rect.heightPercent / 100) * 1920;
    const chars = Math.max(1, [...fill.label].length);
    const widthPx = sideBySide ? ((rect.widthPercent - 4) / 100) * 1080 : frameFillWidthPx(rect);
    labels.push({
      text: fill.label,
      startOffsetSeconds: round2(start),
      xPercent: sideBySide ? rect.xPercent : round2(rect.xPercent + FRAME_FILL_OFFSET_PERCENT),
      yPercent: rect.yPercent,
      fontSizePx: Math.max(24, Math.min(sideBySide ? 80 : 56, Math.round(heightPx * 0.42), Math.floor(widthPx / chars))),
      // 番号の無いカードでは、枠の線の色で書く
      color: number?.color ?? (sideBySide ? rect.borderColor : undefined) ?? "#111111",
      fontFamily: number?.fontFamily ?? (sideBySide ? state.globalOverlays[0]?.fontFamily : undefined),
      rotationDeg: 0,
      animation: "pop",
    });
  }
  return { ...state, globalOverlays: [...base, ...labels] };
};

/**
 * カードの文字の色。塗りがあれば、塗りの上で読める黒か白(以前は線の色で書いていて、灰色の線の時に白いカードの上で薄くて読めなかった)。
 * 塗りが無ければ線の色。
 */
const cardTextColor = (rect: ShapeOverlay): string =>
  rect.fillColor ? (luminance(rect.fillColor) > 0.5 ? "#111111" : "#FFFFFF") : (rect.borderColor ?? "#111111");

/**
 * 比べる動画の2枚のカードに入れる文字。1つ目は比べる物の名前(1行)。2つ目からは話題ごとの中身で、
 * 上の行に名前を残して「名前\n中身」の2行で出し、同じカードに次の中身が出たらそこで消す(入れ替わって見える)。
 */
const compareCardTexts = (
  fills: FrameFill[],
  rects: ShapeOverlay[],
  startOf: (fill: FrameFill) => number | undefined,
  fontFamily: TextOverlay["fontFamily"]
): TextOverlay[] => {
  const texts: TextOverlay[] = [];
  // 中身(2行)の文字の大きさは、左右のカードで一番長い名前・中身に合わせてそろえる
  // (話題ごと・左右で大きさが変わると落ち着かないため)。幅は、半角(数字など)を全角の半分ほどとして測る
  const contentEm = Math.max(1, ...fills.map((fill) => estimateTextWidthPx(fill.label, 1)));
  rects.forEach((rect, rectIndex) => {
    const placed = fills
      .filter((fill) => fill.frame === rectIndex + 1)
      .map((fill) => ({ fill, start: startOf(fill) }))
      .filter((item): item is { fill: FrameFill; start: number } => item.start !== undefined)
      .sort((a, b) => a.start - b.start);
    if (placed.length === 0) return;
    const name = placed[0].fill.label;
    const heightPx = (rect.heightPercent / 100) * 1920;
    const widthPx = ((rect.widthPercent - 4) / 100) * 1080;
    placed.forEach(({ fill, start }, index) => {
      const lines = index === 0 ? [name] : [name, fill.label];
      const chars = index === 0 ? estimateTextWidthPx(name, 1) : contentEm;
      const next = placed[index + 1]?.start;
      texts.push({
        text: lines.join("\n"),
        startOffsetSeconds: round2(start),
        ...(next !== undefined && next - start >= 0.2 ? { durationInSeconds: round2(next - start) } : {}),
        xPercent: rect.xPercent,
        yPercent: rect.yPercent,
        // 2行の時は、カードの高さに2行が入る大きさにする
        fontSizePx: Math.max(24, Math.min(80, Math.round(heightPx * (lines.length === 1 ? 0.42 : 0.3)), Math.floor(widthPx / chars))),
        color: cardTextColor(rect),
        fontFamily,
        rotationDeg: 0,
        // 名前の後の中身は、名前が動かないよう、出し直しの動きを付けない
        animation: index === 0 ? "pop" : "none",
      });
    });
  });
  return texts;
};

/**
 * 字幕の出ている時間のまとまり。カットの切れ目が言葉の途中にあると、同じ字幕が続けて2つのクリップに入るので、
 * 続いている同じ字幕は1つにまとめる(見る人には、切れ目をまたいで同じ字幕が出続けて見える)。
 */
export const captionRuns = (segments: ProjectSegment[]): { text: string; segments: ProjectSegment[]; durationInSeconds: number }[] => {
  const runs: { text: string; segments: ProjectSegment[]; durationInSeconds: number }[] = [];
  for (const [index, segment] of segments.entries()) {
    const text = segment.caption.trim();
    const last = runs.at(-1);
    if (text && last && last.text === text && last.segments.at(-1) === segments[index - 1]) {
      last.segments.push(segment);
      last.durationInSeconds += segment.durationInSeconds;
    } else if (text) {
      runs.push({ text, segments: [segment], durationInSeconds: segment.durationInSeconds });
    }
  }
  return runs;
};

/**
 * 手本の型を使う時の字幕の出方。手本の字幕はふわっと透けて出ずに、普通の字幕は1コマでパッと切り替わり、
 * 強調は小さい所から0.1秒で跳ねて出る(どちらも最初から濃い字のまま)。
 */
export const templateEntrance = (segment: ProjectSegment): CaptionAnimation => (segment.captionEmphasis ? "bounce-in" : "cut");

/**
 * 前のクリップと同じ字幕が続くクリップは、出し直しの動きをしない(「none」)。続きでなくなったクリップは、元の動きに戻す。
 * entrance を渡した時(手本の型を使う時)は、続きでないクリップの出方をそれで決める。
 */
export const markContinuedCaptions = (
  segments: ProjectSegment[],
  entrance?: (segment: ProjectSegment) => CaptionAnimation
): ProjectSegment[] =>
  segments.map((segment, index) => {
    const continued = index > 0 && segment.caption.trim() !== "" && segment.caption.trim() === segments[index - 1].caption.trim();
    if (continued) return segment.captionAnimation === "none" ? segment : { ...segment, captionAnimation: "none" };
    if (entrance) return { ...segment, captionAnimation: entrance(segment) };
    return segment.captionAnimation === "none" ? { ...segment, captionAnimation: "pop" } : segment;
  });

/** 選んだクリップに、同じ字幕が続くクリップも加える(強調を、切れ目の前後でそろえる)。 */
export const withContinuedKeys = (segments: ProjectSegment[], keys: Set<string>): Set<string> => {
  const result = new Set(keys);
  for (const run of captionRuns(segments)) {
    if (run.segments.some((segment) => result.has(segment.key))) run.segments.forEach((segment) => result.add(segment.key));
  }
  return result;
};

/**
 * 字幕を読める長さ(1秒に何文字まで)。チェック項目「テロップの表示時間は適切か」と合わせる。
 * 前は8文字だったが、字幕を話している所にぴったり合わせると、ふつうの話す速さ(1秒に7〜9文字)でも超え、
 * 半分ほどの字幕が短く言い換えられて、話している言葉と字幕が合わなくなった。そのため10文字にした。
 */
export const READ_CHARS_PER_SECOND = 10;
/** 字幕を出しておく最短の時間(秒)。 */
export const MIN_CAPTION_SECONDS = 0.6;

/**
 * 工程9で、AIに短く言い換えてもらう字幕の速さ(1秒に何文字を超えたら)。
 * 字幕は話している所にぴったり出すので、文字の速さは話す速さそのもの(1秒に9〜11文字)。
 * 読める長さ(10文字)を超えた字幕を全部言い換えると、言葉が抜けて話と合わなくなった(「日本よりも3分の1」→「3分の1」)。
 * そのため、言い換えるのは、とても速い所(14文字を超える)だけにする。
 */
export const SHORTEN_CHARS_PER_SECOND = 14;
/** これより短い字幕(文字数)は言い換えない(言葉が抜けると意味が分からなくなるので)。 */
const SHORTEN_MIN_CHARS = 9;

/** 表示時間に対して文字が多すぎて、言い換える字幕(まとまりごと)と、言い換えた後の文字数の上限(読める長さ)。 */
export const tooLongCaptions = (segments: ProjectSegment[]) =>
  captionRuns(segments)
    .map((run) => ({ ...run, maxChars: Math.floor(run.durationInSeconds * READ_CHARS_PER_SECOND) }))
    .filter((run) => {
      const chars = [...run.text.replace(/\s/g, "")].length;
      return run.durationInSeconds >= MIN_CAPTION_SECONDS && chars >= SHORTEN_MIN_CHARS && chars > run.durationInSeconds * SHORTEN_CHARS_PER_SECOND && run.maxChars >= 3;
    });

/** 字幕の言葉を入れ替える(まとまりの全クリップ)。 */
export const replaceCaptions = (segments: ProjectSegment[], replacements: Map<string, string>): ProjectSegment[] =>
  segments.map((segment) => {
    const next = replacements.get(segment.caption.trim());
    // 短くする前の文も残す(工程10で、話した言葉と比べるのは短くする前の文。2026-12-23)
    return next === undefined ? segment : { ...segment, caption: next, captionShortened: { from: segment.caption.trim(), to: next } };
  });

