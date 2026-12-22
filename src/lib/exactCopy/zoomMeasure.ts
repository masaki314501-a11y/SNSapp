import { REFERENCE_STORE_DIR } from "@/lib/referenceStore";
import { noteFfCall } from "./templateTiming";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { RenderInternals } from "@remotion/renderer";

/**
 * 手本の動画の「寄り」(人物への拡大)を、画面から測る。
 * 上司の感想「寄りがえぐい」(11/30)を受けて測ると、手本はほとんど寄らず(日韓の正解は締めの最後の4秒だけ・
 * ランキングの正解は0回)、生成は強調の字幕のたびに寄って、半分近くの時間が寄っていた。寄りを手本に合わせるために使う。
 *
 * 測り方: カメラが固定の話す動画なので、後ろの壁は動かない。小さな白黒の絵にして、いちばん引いた場面を
 * 何倍に拡大すると各場面といちばんよく重なるかを探す。重ね物(字幕・枠)や人の動きで合わない所は、差の大きい4割を捨てて比べる。
 */

export type ZoomRun = { from: number; to: number; scale: number };
export type ReferenceZooms = { durationSeconds: number; runs: ZoomRun[] };

const W = 72;
const H = 128;
const FPS = 2;
/** これより大きい倍率を「寄っている」とみなす(測りの揺れは1.02ほど)。 */
const ZOOMED_AT = 1.04;
/**
 * 基の場面とどう拡大しても重ならない場面(締めの黒い画面・別の場面)は、寄りとして数えない。
 * 日韓の手本(矯正治療どちらがおすすめ)では、本当の寄り(32.5〜34秒)の重なりの差は15〜22、
 * お辞儀の後のTikTokの締めの画面(55.5〜58秒)は78前後で、これを1.34倍の寄りと読み違えていた(12/1 内藤さん「お辞儀した際に寄りがひどい」)。
 */
const OTHER_SCENE_ERROR = 40;
const MEASURE_VERSION = 2;
const CACHE_DIR = path.join(REFERENCE_STORE_DIR, "sns-reference-zooms");

const callFf = async (args: string[]) => {
  const started = Date.now();
  try {
    return await callFfNow(args);
  } finally {
    noteFfCall("ffmpeg", Date.now() - started);
  }
};
const callFfNow = (args: string[]) =>
  RenderInternals.callFf({
    bin: "ffmpeg",
    args,
    indent: false,
    logLevel: "error",
    binariesDirectory: null,
    cancelSignal: undefined,
    options: { encoding: "buffer", maxBuffer: 256 * 1024 * 1024, stripFinalNewline: false },
  });

const fitError = (base: Uint8Array, img: Uint8Array, s: number, fx: number, fy: number): number => {
  const diffs: number[] = [];
  for (let y = 6; y < H - 6; y += 2) {
    for (let x = 6; x < W - 6; x += 2) {
      const bx = fx + (x - fx) / s;
      const by = fy + (y - fy) / s;
      const x0 = Math.floor(bx);
      const y0 = Math.floor(by);
      if (x0 < 0 || y0 < 0 || x0 >= W - 1 || y0 >= H - 1) continue;
      const ax = bx - x0;
      const ay = by - y0;
      const v =
        base[y0 * W + x0] * (1 - ax) * (1 - ay) +
        base[y0 * W + x0 + 1] * ax * (1 - ay) +
        base[(y0 + 1) * W + x0] * (1 - ax) * ay +
        base[(y0 + 1) * W + x0 + 1] * ax * ay;
      diffs.push(Math.abs(v - img[y * W + x]));
    }
  }
  diffs.sort((a, b) => a - b);
  const keep = diffs.slice(0, Math.floor(diffs.length * 0.6));
  return keep.reduce((sum, value) => sum + value, 0) / Math.max(1, keep.length);
};

const bestScale = (base: Uint8Array, img: Uint8Array): number => {
  const { s, e } = bestFit(base, img);
  return e > OTHER_SCENE_ERROR ? 1 : s;
};

const bestFit = (base: Uint8Array, img: Uint8Array): { s: number; e: number } => {
  let best = { s: 1, e: Infinity };
  for (let s = 1; s <= 1.5001; s += 0.02) {
    for (let fx = W * 0.2; fx <= W * 0.8; fx += W * 0.1) {
      for (let fy = H * 0.15; fy <= H * 0.75; fy += H * 0.1) {
        const e = fitError(base, img, s, fx, fy);
        if (e < best.e) best = { s, e };
      }
    }
  }
  return { s: Math.round(best.s * 100) / 100, e: best.e };
};

/** 各場面(1秒に2枚)の倍率から、寄っている所のまとまりを出す。0.5秒の切れ目はつなぐ。 */
export const zoomRunsOf = (scales: number[], fps = FPS): ZoomRun[] => {
  const runs: ZoomRun[] = [];
  let current: ZoomRun | null = null;
  scales.forEach((scale, i) => {
    if (scale >= ZOOMED_AT) {
      if (current && i / fps - current.to <= 0.5) {
        current.to = (i + 1) / fps;
        current.scale = Math.max(current.scale, scale);
      } else {
        if (current) runs.push(current);
        current = { from: i / fps, to: (i + 1) / fps, scale };
      }
    }
  });
  if (current) runs.push(current);
  return runs;
};

/** 手本の寄りを測る(同じ手本は前に測った物を使う)。測れなければ null。 */
export const measureReferenceZooms = async (absolutePath: string): Promise<ReferenceZooms | null> => {
  const info = await stat(absolutePath).catch(() => null);
  if (!info) return null;
  const key = createHash("sha1").update(`${MEASURE_VERSION}:${absolutePath}:${info.size}:${info.mtimeMs}`).digest("hex");
  const cachePath = path.join(CACHE_DIR, `${key}.json`);
  const saved = await readFile(cachePath, "utf8").then((text) => JSON.parse(text) as ReferenceZooms).catch(() => null);
  if (saved) return saved;
  try {
    const result = await callFf([
      "-v", "error", "-i", absolutePath, "-r", String(FPS), "-vf", `scale=${W}:${H},format=gray`,
      "-c:v", "rawvideo", "-f", "image2pipe", "-",
    ]);
    const buffer = result.stdout as unknown as Buffer;
    const count = Math.floor(buffer.length / (W * H));
    if (count < 2) return null;
    const frame = (i: number) => buffer.subarray(i * W * H, (i + 1) * W * H);
    // いちばん引いた場面を基にする(最初の場面が寄っていることもあるので、最初の場面と比べていちばん小さい倍率の場面)
    const first = frame(0);
    const relative = Array.from({ length: count }, (_, i) => bestScale(first, frame(i)));
    const baseIndex = relative.indexOf(Math.min(...relative));
    const base = frame(baseIndex);
    const scales = baseIndex === 0 ? relative : Array.from({ length: count }, (_, i) => bestScale(base, frame(i)));
    const measured: ReferenceZooms = { durationSeconds: count / FPS, runs: zoomRunsOf(scales) };
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(cachePath, JSON.stringify(measured));
    return measured;
  } catch {
    return null;
  }
};
