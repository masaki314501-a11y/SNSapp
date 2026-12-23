/**
 * 2026-12-24 鈴木さん: オブジェクトの説明に使う文字(枠・カード・箱の中の項目名・中身・締めの一言など)は、枠の中からはみ出さないようにする。
 * 枠に中身を入れた後(fillsFor)に呼ぶ。枠の中に置いた文字が、枠の内側の幅・高さに入らない時だけ、入る大きさまで字を小さくする(位置・色は変えない)。
 * タイトルは対象にしない(オブジェクトの説明ではない。大きさは型で決めている)。
 */
import { estimateTextWidthPx } from "@video/shared/textWrap";
import type { ShapeOverlay, TextOverlay } from "@video/shared/schema";

const VIDEO_WIDTH = 1080;
const VIDEO_HEIGHT = 1920;
/** 行の高さ(字の大きさの倍)。型の文字と同じ。 */
const LINE_HEIGHT = 1.2;
/** 枠の線の内側に残す余白(px。片側)。 */
const INNER_MARGIN_PX = 6;
/** これより小さくはしない(読めなくなるため)。これでも入らない時は、この大きさにして記録に出す。 */
export const MIN_FIT_FONT_PX = 14;

const spanOf = (item: { startOffsetSeconds?: number; durationInSeconds?: number }) => {
  const start = item.startOffsetSeconds ?? 0;
  return { start, end: item.durationInSeconds === undefined ? Infinity : start + item.durationInSeconds };
};
const overlapsInTime = (a: { startOffsetSeconds?: number; durationInSeconds?: number }, b: { startOffsetSeconds?: number; durationInSeconds?: number }) => {
  const x = spanOf(a);
  const y = spanOf(b);
  return x.start < y.end && y.start < x.end;
};

/** 文字の中心が入っている枠(同じ時に出ている物のうち、一番小さい物)。 */
const frameOf = (text: TextOverlay, rects: ShapeOverlay[]): ShapeOverlay | undefined =>
  rects
    .filter(
      (rect) =>
        Math.abs(text.xPercent - rect.xPercent) < rect.widthPercent / 2 &&
        Math.abs(text.yPercent - rect.yPercent) < rect.heightPercent / 2 &&
        overlapsInTime(text, rect)
    )
    .sort((a, b) => a.widthPercent * a.heightPercent - b.widthPercent * b.heightPercent)[0];

/** 字の幅(1pxあたり)。帯がある時は左右の余白、無い時も縁取りの分を足す(型の文字の測り方と同じ)。 */
const widthEm = (line: string, text: TextOverlay) => estimateTextWidthPx(line, 1) + (text.backgroundColor ? 0.8 : 0.3);

/**
 * 1つの文字が枠に収まる一番大きな字の大きさ(px。小数は切り捨て)。枠の中に中心が無い時は Infinity。
 * 横: 文字の左右の端が枠の内側に入る(文字の中心が枠の中心からずれている時は、近い方の端までの幅の倍)。縦: 行の数の高さが枠の内側に入る。
 */
export const fitLimitPx = (text: TextOverlay, rect: ShapeOverlay): number => {
  const border = (rect.borderWidthPx ?? 0) + INNER_MARGIN_PX;
  const rectLeft = ((rect.xPercent - rect.widthPercent / 2) / 100) * VIDEO_WIDTH + border;
  const rectRight = ((rect.xPercent + rect.widthPercent / 2) / 100) * VIDEO_WIDTH - border;
  const rectTop = ((rect.yPercent - rect.heightPercent / 2) / 100) * VIDEO_HEIGHT + border;
  const rectBottom = ((rect.yPercent + rect.heightPercent / 2) / 100) * VIDEO_HEIGHT - border;
  const centerX = (text.xPercent / 100) * VIDEO_WIDTH;
  const centerY = (text.yPercent / 100) * VIDEO_HEIGHT;
  const lines = text.text.split("\n").filter((line) => line.trim());
  if (lines.length === 0) return Infinity;
  const em = Math.max(...lines.map((line) => widthEm(line, text)));
  const halfWidth = Math.min(centerX - rectLeft, rectRight - centerX);
  const halfHeight = Math.min(centerY - rectTop, rectBottom - centerY);
  if (halfWidth <= 0 || halfHeight <= 0) return Infinity;
  return Math.floor(Math.min((2 * halfWidth) / em, (2 * halfHeight) / (lines.length * LINE_HEIGHT)));
};

/**
 * 枠の中に置いた文字を、枠に収まる大きさにする。小さくした文字の数と、小さくしても入らなかった文字を返す(記録用)。
 * title: タイトルの文言(対象にしない)。
 */
export const fitTextsInFrames = <S extends { globalOverlays: TextOverlay[]; globalShapes: ShapeOverlay[]; templateShapes?: ShapeOverlay[] }>(
  state: S,
  title?: string
): { state: S; shrunk: number; stillOver: string[] } => {
  const rects = [...state.globalShapes, ...(state.templateShapes ?? [])].filter((shape) => shape.kind === "rect" && shape.widthPercent > 0 && shape.heightPercent > 0);
  if (rects.length === 0) return { state, shrunk: 0, stillOver: [] };
  const titleText = (title ?? "").replace(/\{\d+:([^}]*)\}/g, "$1").replace(/\n/g, "");
  let shrunk = 0;
  const stillOver: string[] = [];
  const globalOverlays = state.globalOverlays.map((text) => {
    const flat = text.text.replace(/\n/g, "");
    if (!flat.trim() || (titleText && titleText.includes(flat))) return text;
    const rect = frameOf(text, rects);
    if (!rect) return text;
    const limit = fitLimitPx(text, rect);
    if (limit >= text.fontSizePx) return text;
    shrunk++;
    if (limit < MIN_FIT_FONT_PX) stillOver.push(flat);
    return { ...text, fontSizePx: Math.max(MIN_FIT_FONT_PX, limit) };
  });
  return { state: { ...state, globalOverlays }, shrunk, stillOver };
};
