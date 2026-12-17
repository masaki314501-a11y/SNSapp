/**
 * 字幕を、顔と画面の物(枠・写真・文字)に重ねない(2026-12-16 鈴木さんのフィードバック・内藤さん承知)。
 * 1. 字幕が2行の時に、テロップが顔にかかっていた(下の端を固定した字幕は、2行になると上の顔へ伸びる)
 * 2. オブジェクトとテロップが重なっていた
 * 字幕のクリップごとに、描く時(AnimatedCaption.tsx)と同じ計算で字幕が占める所を見積もり、その時間に出ている
 * 顔・物と重なる時だけ、そのクリップの字幕を、重ならない一番近い高さへずらす(captionShiftPercent)。
 * どこへずらしても重なる時は、重なりが一番小さい所(顔に重なるのは物に重なるより重く数える)。
 */
import { CAPTION_FONT_SIZE_SCALE, type CaptionFontSize, type CaptionLayout, type CaptionStyle, type ImageOverlay, type ShapeOverlay, type TextOverlay } from "@video/shared/schema";
import { VIDEO_HEIGHT, VIDEO_WIDTH } from "@video/shared/constants";
import { breakIntoLines, estimateOverlayBox, estimateTextWidthPx, type BoxPercent } from "@video/shared/textWrap";
import type { ProjectSegment } from "@/lib/videoProject";
import type { StepState } from "./logic";
import { faceOnScreen } from "./screenBoxes";

/** 描く側(AnimatedCaption.tsx)と同じ値。 */
const GUIDE_SIDE_PX = 70;
const CAPTION_SIDE_PADDING = 140;
const EMPHASIZED_CAPTION_SCALE = 1.15;
/** 字幕を動かしてよい範囲(画面の高さの%)。TikTokの隠れる所(上8%・下22%)の内側。 */
const ZONE = { top: 9, bottom: 78 };
/** 字幕をずらしてよい幅(画面の高さの%)。 */
const MAX_SHIFT = 15;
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
  const half = (widthPx / VIDEO_WIDTH) * 50;
  const top =
    layout?.centerPercent !== undefined
      ? layout.centerPercent - heightPercent / 2
      : layout?.bottomPercent !== undefined
        ? layout.bottomPercent - heightPercent
        : look.yPercent;
  return { left: middle - half, right: middle + half, top, bottom: top + heightPercent };
};

type Obstacle = { box: BoxPercent; from: number; to: number; weight: number };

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
  const texts: TextOverlay[] = [...state.globalOverlays, ...(state.figureTexts ?? [])];
  for (const overlay of texts) list.push({ box: estimateOverlayBox(overlay), ...timed(overlay, end), weight: 1 });
  const shapes: ShapeOverlay[] = [...state.globalShapes, ...(state.templateShapes ?? [])];
  for (const shape of shapes) list.push({ box: shapeBox(shape), ...timed(shape, end), weight: 1 });
  const images: ImageOverlay[] = [...(state.templateImages ?? []), ...(state.figureImages ?? [])];
  for (const image of images) list.push({ box: shapeBox({ ...image, heightPercent: image.heightPercent ?? image.widthPercent * (VIDEO_WIDTH / VIDEO_HEIGHT) }), ...timed(image, end), weight: 1 });
  return list.filter((item) => item.to - item.from > 0.05);
};

/**
 * 字幕のクリップごとに、顔・物と重ならない高さへずらす(重ならないクリップは、ずらしを外す)。
 * look は動画全体の字幕の置き方(工程7で決めた物)。
 */
export const keepCaptionsClear = (state: StepState, look: { fontSize: CaptionFontSize; captionStyle: CaptionStyle }): StepState => {
  if (state.captionYPercent === null || state.segments.length === 0) return state;
  const end = state.segments.reduce((sum, segment) => sum + segment.durationInSeconds, 0);
  const obstacles = obstaclesOf(state, end);
  let at = 0;
  let changed = false;
  const segments = state.segments.map((segment) => {
    const from = at;
    at += segment.durationInSeconds;
    const to = at;
    const fontSize = segment.clipFontSize ?? state.captionFontSize ?? look.fontSize;
    const captionStyle = segment.clipCaptionStyle ?? state.captionLook?.captionStyle ?? look.captionStyle;
    const area = segment.captionHidden || segment.clipCaptionPosition ? null : captionArea(segment, { yPercent: state.captionYPercent, layout: state.captionLayout, fontSize, captionStyle });
    const reset = () => {
      if (segment.captionShiftPercent === undefined) return segment;
      changed = true;
      const rest = { ...segment };
      delete rest.captionShiftPercent;
      return rest;
    };
    if (!area) return reset();
    // クリップごとに測った顔があれば、それを使う(うつむき・横向きで顔が動いた所も避ける)
    const faceAt = segment.faceSeen ?? segment.faceBox;
    const face = faceAt ? faceOnScreen(faceAt, state.framing, segment.zoom) : null;
    const faceBox = face
      ? (() => {
          const w = face.right - face.left;
          const h = face.bottom - face.top;
          return { left: face.left + w * FACE_TRIM, right: face.right - w * FACE_TRIM, top: face.top + h * FACE_TRIM, bottom: face.bottom - h * FACE_TRIM };
        })()
      : null;
    // この字幕が出ている間に出ている物
    const here = obstacles.filter((item) => item.from < to - 0.05 && item.to > from + 0.05);
    // 画面の隠れる所に出る分(型の字幕がもともと少し出ている時は、ずらして前より出る分だけ数える)
    const outside = (shift: number) => (Math.max(0, ZONE.top - (area.top + shift)) + Math.max(0, area.bottom + shift - ZONE.bottom)) * (area.right - area.left);
    const cost = (shift: number) => {
      const box = { ...area, top: area.top + shift, bottom: area.bottom + shift };
      let sum = faceBox ? overlapArea(box, faceBox) * 3 : 0;
      for (const item of here) sum += overlapArea(box, item.box) * item.weight;
      return sum + Math.max(0, outside(shift) - outside(0));
    };
    if (cost(0) <= TOUCH) return reset();
    // 近い所から順に、上下に0.5%ずつ、15%まで探す(同じ近さなら下へ)。
    // それより遠くは字幕が飛んで見えるので探さない(冒頭の大きなタイトルが画面を覆う間は、どこへ動かしても重なり、画面の端まで逃げていた。インプラント -45%)
    const start = cost(0);
    let best = { shift: 0, cost: start };
    for (let step = 1; step <= MAX_SHIFT / 0.5; step++) {
      for (const shift of [step * 0.5, -step * 0.5]) {
        const c = cost(shift);
        if (c < best.cost - 0.01) best = { shift, cost: c };
        if (c <= TOUCH) {
          best = { shift, cost: c };
          step = Infinity;
          break;
        }
      }
    }
    // 重ならない所が無い時は、重なりが半分以下になる時だけずらす
    if (best.cost > TOUCH && best.cost > start * 0.5) return reset();
    const shift = Math.round(best.shift * 10) / 10;
    if (shift === 0) return reset();
    if (segment.captionShiftPercent === shift) return segment;
    changed = true;
    return { ...segment, captionShiftPercent: shift };
  });
  return changed ? { ...state, segments } : state;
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
    const area = captionArea(segment, { yPercent: state.captionYPercent, layout: state.captionLayout, fontSize, captionStyle });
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
