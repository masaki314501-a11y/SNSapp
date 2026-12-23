/**
 * 字幕を、顔と画面の物(枠・写真・文字)に重ねない(2026-12-16 鈴木さんのフィードバック・内藤さん承知)。
 * 1. 字幕が2行の時に、テロップが顔にかかっていた(下の端を固定した字幕は、2行になると上の顔へ伸びる)
 * 2. オブジェクトとテロップが重なっていた
 * 字幕のクリップごとに、描く時(AnimatedCaption.tsx)と同じ計算で字幕が占める所を見積もる。
 * 〜12/20: 顔・物と重なる時に、そのクリップの字幕を重ならない一番近い高さへずらしていた(captionShiftPercent)。
 * 12/21〜: 位置は動かさず、物と重なる時だけ、そのクリップの字幕を縮める(captionFitScale。keepCaptionsClear の説明)。
 */
import { CAPTION_FONT_SIZE_SCALE, type CaptionFontSize, type CaptionLayout, type CaptionStyle, type ImageOverlay, type ShapeOverlay, type TextOverlay } from "@video/shared/schema";
import { VIDEO_HEIGHT, VIDEO_WIDTH } from "@video/shared/constants";
import { breakIntoLines, estimateOverlayBox, estimateTextWidthPx, type BoxPercent } from "@video/shared/textWrap";
import type { ProjectSegment } from "@/lib/videoProject";
import type { StepState } from "./logic";
import { faceOnScreen } from "./screenBoxes";
import { findTextStylePreset } from "../../../remotion/shared/textStylePresets";

/** 描く側(AnimatedCaption.tsx)と同じ値。 */
const GUIDE_SIDE_PX = 70;
const CAPTION_SIDE_PADDING = 140;
const EMPHASIZED_CAPTION_SCALE = 1.15;
/** これより小さい重なり(%×%)は、重なりと数えない(見積もりの誤差)。 */
const TOUCH = 0.6;
/** 顔の見積もりは髪・あごの余白を含んで大きめなので、上下左右を少し詰める(顔の範囲の割合)。 */
const FACE_TRIM = 0.08;

const overlapArea = (a: BoxPercent, b: BoxPercent) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/** 字幕が画面で占める所(%)。描く側と同じ字の大きさ・行分け・置き方。 */
export const captionArea = (
  segment: Pick<ProjectSegment, "caption" | "captionEmphasis">,
  look: { yPercent: number | null; layout: CaptionLayout | null | undefined; fontSize: CaptionFontSize; captionStyle: CaptionStyle }
): BoxPercent | null => {
  const text = segment.caption?.trim();
  if (!text || look.yPercent === null) return null;
  const layout = look.layout ?? undefined;
  const maxWidthPx = layout?.maxWidthPercent !== undefined ? (layout.maxWidthPercent / 100) * VIDEO_WIDTH : VIDEO_WIDTH - CAPTION_SIDE_PADDING * 2;
  const centerPx = layout?.xPercent !== undefined ? (layout.xPercent / 100) * VIDEO_WIDTH : VIDEO_WIDTH / 2;
  const side =
    layout?.xPercent !== undefined || layout?.maxWidthPercent !== undefined
      ? { left: Math.max(GUIDE_SIDE_PX, centerPx - maxWidthPx / 2), right: Math.max(GUIDE_SIDE_PX, VIDEO_WIDTH - centerPx - maxWidthPx / 2) }
      : { left: CAPTION_SIDE_PADDING, right: CAPTION_SIDE_PADDING };
  const emphasis = segment.captionEmphasis;
  const pill = look.captionStyle === "pill" || Boolean(emphasis?.band);
  const usable = Math.min(maxWidthPx, VIDEO_WIDTH - side.left - side.right) - (pill ? 64 : 0);
  const scale = CAPTION_FONT_SIZE_SCALE[look.fontSize] * (layout?.sizeScale ?? 1) * (emphasis ? (emphasis.scale ?? EMPHASIZED_CAPTION_SCALE) : 1);
  const fontPx = 48 * scale;
  const lines = breakIntoLines(text, fontPx, usable);
  const heightPercent = ((lines.length * fontPx * 1.35 + (pill ? 32 : 0)) / VIDEO_HEIGHT) * 100;
  const widthPx = Math.min(usable, estimateTextWidthPx(lines.join("\n"), fontPx)) + (pill ? 64 : 0);
  // 字幕の真ん中は、左右の余白の内側の真ん中
  const middle = ((side.left + (VIDEO_WIDTH - side.right)) / 2 / VIDEO_WIDTH) * 100;
  // 文字スタイルの外側の縁・影の分(2026-12-21: 太い縁の強調の字幕が、見積もりより外へはみ出して、下の絵に触れていた)
  const preset = emphasis && !emphasis.band ? findTextStylePreset(emphasis.textStyleId) : undefined;
  const edgePx = preset ? fontPx * (Math.max(0, ...preset.strokes.map(([, ratio]) => ratio)) + Math.max(0, ...(preset.shadows ?? []).map((shadow) => (shadow.size ?? 0) + Math.max(Math.abs(shadow.dx), Math.abs(shadow.dy))))) : 0;
  const half = ((widthPx + edgePx * 2) / VIDEO_WIDTH) * 50;
  const edgeY = (edgePx / VIDEO_HEIGHT) * 100;
  const top =
    layout?.centerPercent !== undefined
      ? layout.centerPercent - heightPercent / 2
      : layout?.bottomPercent !== undefined
        ? layout.bottomPercent - heightPercent
        : look.yPercent;
  return { left: middle - half, right: middle + half, top: top - edgeY, bottom: top + heightPercent + edgeY };
};

type Obstacle = {
  box: BoxPercent;
  from: number;
  to: number;
  weight: number;
  /** 短い間だけ出る物(項目を言った時の大きな絵・その名前)。字幕を縮めても重なる時は、こちらを動かす。 */
  movable?: { list: "templateImages" | "globalOverlays"; index: number };
};

/** これより短く出る物は、字幕の代わりに動かしてよい(秒)。 */
const MOVABLE_SECONDS = 3;
/** 物を動かしてよい幅(画面の高さの%)。 */
const MAX_OBJECT_MOVE = 8;

const shapeBox = (item: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number }): BoxPercent => ({
  left: item.xPercent - item.widthPercent / 2,
  right: item.xPercent + item.widthPercent / 2,
  top: item.yPercent - item.heightPercent / 2,
  bottom: item.yPercent + item.heightPercent / 2,
});

const timed = (item: { startOffsetSeconds?: number; durationInSeconds?: number }, end: number) => {
  const from = item.startOffsetSeconds ?? 0;
  return { from, to: item.durationInSeconds !== undefined ? from + item.durationInSeconds : end };
};

/** 画面に出ている物(字幕以外)。画面の端から端までの帯(タイトルの後ろの帯)は、字幕が帯の上に来ない限り関係ないが、重なれば避ける。 */
const obstaclesOf = (state: StepState, end: number): Obstacle[] => {
  const list: Obstacle[] = [];
  const movable = (item: { durationInSeconds?: number }) => item.durationInSeconds !== undefined && item.durationInSeconds <= MOVABLE_SECONDS;
  state.globalOverlays.forEach((overlay, index) =>
    list.push({ box: estimateOverlayBox(overlay), ...timed(overlay, end), weight: 1, ...(movable(overlay) ? { movable: { list: "globalOverlays" as const, index } } : {}) })
  );
  for (const overlay of state.figureTexts ?? []) list.push({ box: estimateOverlayBox(overlay), ...timed(overlay, end), weight: 1 });
  const shapes: ShapeOverlay[] = [...state.globalShapes, ...(state.templateShapes ?? [])];
  for (const shape of shapes) list.push({ box: shapeBox(shape), ...timed(shape, end), weight: 1 });
  const imageBox = (image: ImageOverlay) => shapeBox({ ...image, heightPercent: image.heightPercent ?? image.widthPercent * (VIDEO_WIDTH / VIDEO_HEIGHT) });
  (state.templateImages ?? []).forEach((image, index) =>
    list.push({ box: imageBox(image), ...timed(image, end), weight: 1, ...(movable(image) ? { movable: { list: "templateImages" as const, index } } : {}) })
  );
  for (const image of state.figureImages ?? []) list.push({ box: imageBox(image), ...timed(image, end), weight: 1 });
  return list.filter((item) => item.to - item.from > 0.05);
};

/** 字幕を縮めてよい一番小さい倍率。これより小さいと読みにくい。 */
const MIN_FIT_SCALE = 0.7;

/**
 * 字幕のクリップごとに、画面の物(枠・大きな絵・写真・文字)と重なる時だけ、そのクリップの字幕を縮める(captionFitScale)。
 * 2026-12-21 鈴木さん「槇原さんの動画のテロップが移動してしまう」「オブジェクトにテロップが被る」: 字幕の位置は手本どおり固定にし、
 * 上下にずらさない(12/16〜12/20 は、顔・物に重なる時に最大15%ずらしていた。手本は顔が下がっても字幕を動かさない)。
 * 顔には合わせない(位置が固定なので、手本と同じく、うつむいた時に顔へかかることがある。工程10の確かめで数える)。
 * look は動画全体の字幕の置き方(工程7で決めた物)。
 */
export const keepCaptionsClear = (state: StepState, look: { fontSize: CaptionFontSize; captionStyle: CaptionStyle }): StepState => {
  if (state.captionYPercent === null || state.segments.length === 0) return state;
  const end = state.segments.reduce((sum, segment) => sum + segment.durationInSeconds, 0);
  const obstacles = obstaclesOf(state, end);
  let at = 0;
  let changed = false;
  /** 動かす物(短い間だけ出る物)と、動かす幅(%。+で下)。 */
  const moves = new Map<Obstacle, number>();
  const segments = state.segments.map((segment) => {
    const from = at;
    at += segment.durationInSeconds;
    const to = at;
    const fontSize = segment.clipFontSize ?? state.captionFontSize ?? look.fontSize;
    const captionStyle = segment.clipCaptionStyle ?? state.captionLook?.captionStyle ?? look.captionStyle;
    const areaAt = (scale: number) =>
      segment.captionHidden || segment.clipCaptionPosition
        ? null
        : captionArea(segment, { yPercent: state.captionYPercent, layout: { ...(state.captionLayout ?? {}), sizeScale: (state.captionLayout?.sizeScale ?? 1) * scale }, fontSize, captionStyle });
    const settle = (scale: number | undefined) => {
      const had = segment.captionShiftPercent !== undefined || segment.captionFitScale !== scale;
      if (!had) return segment;
      changed = true;
      const rest = { ...segment };
      delete rest.captionShiftPercent;
      delete rest.captionFitScale;
      return scale !== undefined ? { ...rest, captionFitScale: scale } : rest;
    };
    if (!areaAt(1)) return settle(undefined);
    // この字幕が出ている間に出ている物
    const here = obstacles.filter((item) => item.from < to - 0.05 && item.to > from + 0.05);
    const cost = (scale: number) => {
      const box = areaAt(scale)!;
      return here.reduce((sum, item) => sum + overlapArea(box, item.box) * item.weight, 0);
    };
    const start = cost(1);
    if (start <= TOUCH) return settle(undefined);
    // 0.05ずつ縮めて、重ならない一番大きい倍率を探す(無ければ一番重なりの小さい倍率。重なりが半分以下にならなければ縮めない)
    let best = { scale: 1, cost: start };
    for (let scale = 0.95; scale >= MIN_FIT_SCALE - 0.001; scale -= 0.05) {
      const c = cost(scale);
      if (c < best.cost - 0.01) best = { scale: Math.round(scale * 100) / 100, cost: c };
      if (c <= TOUCH) break;
    }
    if (best.cost <= TOUCH) return settle(best.scale);
    // 縮めても重なる時(下の端を固定した字幕は、縮めても下の端が動かない): 字幕は動かさず、短い間だけ出る物の方を、重ならない所まで動かす
    const area = areaAt(1)!;
    const fixable = here.filter((item) => overlapArea(area, item.box) > 0);
    if (fixable.length > 0 && fixable.every((item) => item.movable)) {
      const middle = (area.top + area.bottom) / 2;
      const wanted = fixable.map((item) => ((item.box.top + item.box.bottom) / 2 >= middle ? area.bottom - item.box.top + 0.3 : -(item.box.bottom - area.top + 0.3)));
      const move = wanted.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
      if (Math.abs(move) <= MAX_OBJECT_MOVE && wanted.every((w) => Math.sign(w) === Math.sign(move))) {
        for (const item of fixable) moves.set(item, Math.round(move * 10) / 10);
        return settle(undefined);
      }
    }
    if (best.scale === 1 || best.cost > start * 0.5) return settle(undefined);
    return settle(best.scale);
  });
  if (moves.size === 0) return changed ? { ...state, segments } : state;
  // 動かす物と、同じ時に出る短い物(大きな絵とその名前)をそろえて動かす。大きな絵から枠へ縮んで入る絵の出発点も同じだけ動かす
  const starts = new Map<number, number>();
  for (const [item, move] of moves) {
    const list = item.movable!.list === "templateImages" ? state.templateImages ?? [] : state.globalOverlays;
    const start = list[item.movable!.index].startOffsetSeconds ?? 0;
    starts.set(Math.round(start * 100), move);
  }
  const moveOf = (item: { startOffsetSeconds?: number; durationInSeconds?: number }) =>
    item.durationInSeconds !== undefined && item.durationInSeconds <= MOVABLE_SECONDS ? starts.get(Math.round((item.startOffsetSeconds ?? 0) * 100)) : undefined;
  const moved = (state.templateImages ?? []).map((image) => ({ image, move: moveOf(image) }));
  const templateImages = moved.map(({ image, move }) => {
    if (move !== undefined) return { ...image, yPercent: Math.round((image.yPercent + move) * 100) / 100 };
    const source = image.moveFrom ? moved.find((other) => other.move !== undefined && Math.abs(other.image.xPercent - image.moveFrom!.xPercent) < 0.5 && Math.abs(other.image.yPercent - image.moveFrom!.yPercent) < 0.5) : undefined;
    return source && image.moveFrom ? { ...image, moveFrom: { ...image.moveFrom, yPercent: Math.round((image.moveFrom.yPercent + source.move!) * 100) / 100 } } : image;
  });
  const globalOverlays = state.globalOverlays.map((overlay) => {
    const move = moveOf(overlay);
    return move !== undefined ? { ...overlay, yPercent: Math.round((overlay.yPercent + move) * 100) / 100 } : overlay;
  });
  return { ...state, segments, templateImages, globalOverlays };
};

/**
 * ずらした後の字幕が、クリップごとに測った顔(faceSeen。無ければ faceBox)に、まだ重なっている所(工程10の確かめ。2026-12-17 ピース)。
 * 顔の範囲は字幕を避ける時と同じく少し詰め、TOUCH より小さい重なりは数えない。
 */
export const captionsOverFaces = (state: StepState, look: { fontSize: CaptionFontSize; captionStyle: CaptionStyle }): { at: number; caption: string; overlap: number; measured: boolean }[] => {
  if (state.captionYPercent === null) return [];
  const found: { at: number; caption: string; overlap: number; measured: boolean }[] = [];
  let at = 0;
  for (const segment of state.segments) {
    const from = at;
    at += segment.durationInSeconds;
    const faceAt = segment.faceSeen ?? segment.faceBox;
    if (!faceAt || segment.captionHidden || segment.clipCaptionPosition) continue;
    const fontSize = segment.clipFontSize ?? state.captionFontSize ?? look.fontSize;
    const captionStyle = segment.clipCaptionStyle ?? state.captionLook?.captionStyle ?? look.captionStyle;
    const fit = segment.captionFitScale ?? 1;
    const layout = fit < 1 ? { ...(state.captionLayout ?? {}), sizeScale: (state.captionLayout?.sizeScale ?? 1) * fit } : state.captionLayout;
    const area = captionArea(segment, { yPercent: state.captionYPercent, layout, fontSize, captionStyle });
    if (!area) continue;
    const shift = segment.captionShiftPercent ?? 0;
    const box = { ...area, top: area.top + shift, bottom: area.bottom + shift };
    const face = faceOnScreen(faceAt, state.framing, segment.zoom);
    const w = face.right - face.left;
    const h = face.bottom - face.top;
    const trimmed = { left: face.left + w * FACE_TRIM, right: face.right - w * FACE_TRIM, top: face.top + h * FACE_TRIM, bottom: face.bottom - h * FACE_TRIM };
    const overlap = overlapArea(box, trimmed);
    if (overlap > TOUCH) found.push({ at: Math.round(from * 10) / 10, caption: segment.caption.replace(/\n/g, ""), overlap: Math.round(overlap * 10) / 10, measured: segment.faceSeen !== undefined });
  }
  return found;
};

/**
 * 縮めた後の字幕が、画面の物(枠・絵・写真・文字)に、まだ重なっている所(初回の確かめ。2026-12-23)。
 * 数えるだけで、字幕は動かさない(2026-12-23 MASAKIさん: 字幕の位置は手本どおり固定を優先し、重なっても動かさない)。
 */
export const captionsOverObjects = (state: StepState, look: { fontSize: CaptionFontSize; captionStyle: CaptionStyle }): { at: number; caption: string; overlap: number }[] => {
  if (state.captionYPercent === null || state.segments.length === 0) return [];
  const end = state.segments.reduce((sum, segment) => sum + segment.durationInSeconds, 0);
  const obstacles = obstaclesOf(state, end);
  const found: { at: number; caption: string; overlap: number }[] = [];
  let at = 0;
  for (const segment of state.segments) {
    const from = at;
    at += segment.durationInSeconds;
    if (segment.captionHidden || segment.clipCaptionPosition) continue;
    const fontSize = segment.clipFontSize ?? state.captionFontSize ?? look.fontSize;
    const captionStyle = segment.clipCaptionStyle ?? state.captionLook?.captionStyle ?? look.captionStyle;
    const fit = segment.captionFitScale ?? 1;
    const layout = fit < 1 ? { ...(state.captionLayout ?? {}), sizeScale: (state.captionLayout?.sizeScale ?? 1) * fit } : state.captionLayout;
    const area = captionArea(segment, { yPercent: state.captionYPercent, layout, fontSize, captionStyle });
    if (!area) continue;
    const overlap = obstacles
      .filter((item) => item.from < at - 0.05 && item.to > from + 0.05)
      .reduce((sum, item) => sum + overlapArea(area, item.box) * item.weight, 0);
    if (overlap > TOUCH) found.push({ at: Math.round(from * 10) / 10, caption: segment.caption.replace(/\n/g, ""), overlap: Math.round(overlap * 10) / 10 });
  }
  return found;
};
