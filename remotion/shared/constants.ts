export const VIDEO_WIDTH = 1080;
export const VIDEO_HEIGHT = 1920;
export const VIDEO_FPS = 30;

/**
 * ふつうの字幕(行の高さ1.35・AnimatedCaption.tsx)で、行の箱の上の端から、1行目の字(白い縁を含む)の上の端までの長さ(字の大きさの割合)。
 * 2026-12-31 に書き出した動画で測った値(字の大きさ72pxで約10px・48pxで約7px)。動画ごとの値ではなく、描き方の値。
 * 顎の決め(顎先から1行目の上の端まで4%)で、置く高さから引く。上の端で置いた字幕を縮めた時は、減った分だけ下げて上の端をそろえる。
 */
export const CAPTION_GLYPH_TOP_EM = 0.15;

// 全テンプレート共通: フック(0-3s) / CTA(20-25s想定、本題の長さにより前後する)
export const HOOK_DURATION_IN_SECONDS = 3;
export const CTA_DURATION_IN_SECONDS = 5;
export const DEFAULT_CLIP_DURATION_IN_SECONDS = 5;
