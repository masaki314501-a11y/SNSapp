import { REFERENCE_STORE_DIR } from "@/lib/referenceStore";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FaceBox } from "@video/shared/schema";

/**
 * 顔の位置と大きさを3回測って、それぞれの値の真ん中を使う。動画ごとに保存し、同じ動画は次からも同じ値を使う。
 * AIの顔の見積もりは1回ごとに揺れ、同じカット動画の顔の高さが11.5〜16%と出て、動画全体の拡大が1.15〜1.57倍に分かれた(12/2)。
 */
const TIMES = 3;
const VERSION = 1;
const CACHE_DIR = path.join(REFERENCE_STORE_DIR, "sns-face-measure");

export const medianFace = (faces: FaceBox[]): FaceBox | null => {
  if (faces.length === 0) return null;
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  return {
    xPercent: median(faces.map((face) => face.xPercent)),
    yPercent: median(faces.map((face) => face.yPercent)),
    widthPercent: median(faces.map((face) => face.widthPercent)),
    heightPercent: median(faces.map((face) => face.heightPercent)),
  };
};

/**
 * 保存の鍵。アプリに入れた動画は中身から名前を付けている(videos/<32桁>.mp4)ので、名前と大きさが同じなら同じ動画とみなす。
 * 前は更新時刻も鍵に入れていて、生成のたびに素材を入れ直すと更新時刻が変わり、同じ動画を毎回3回ずつ測り直していた
 * (12/15 速度: 1本ごとに顔の問い合わせ6回・20〜75秒)。名前が中身から付いていないファイルは、今までどおり更新時刻も見る。
 */
export const faceCacheKey = (absolutePath: string, info: { size: number; mtimeMs: number } | null): string => {
  const name = path.basename(absolutePath);
  return /^[0-9a-f]{32}\.[a-z0-9]+$/i.test(name)
    ? `${VERSION}:${name}:${info?.size}`
    : `${VERSION}:${absolutePath}:${info?.size}:${info?.mtimeMs}`;
};

export const stableFace = async <F extends { absolutePath: string }>(file: F, measure: (file: F) => Promise<FaceBox | null>): Promise<FaceBox | null> => {
  const info = await stat(file.absolutePath).catch(() => null);
  const key = createHash("sha1").update(faceCacheKey(file.absolutePath, info)).digest("hex");
  const cachePath = path.join(CACHE_DIR, `${key}.json`);
  const saved = await readFile(cachePath, "utf8").then((text) => JSON.parse(text) as { face: FaceBox; measured: FaceBox[] }).catch(() => null);
  if (saved?.face) return saved.face;
  const measured = (await Promise.all(Array.from({ length: TIMES }, () => measure(file).catch(() => null)))).filter((face): face is FaceBox => face !== null);
  const face = medianFace(measured);
  if (face && info) {
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(cachePath, JSON.stringify({ face, measured }));
  }
  return face;
};
