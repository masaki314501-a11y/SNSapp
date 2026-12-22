/**
 * クリップごとの顔の位置(2026-12-17 ピース: 有名人の6.7秒で、うつむいた顔のあご・口元に字幕がかかっていた)。
 * 工程6の顔は、5枚の場面から測った1つの値を全部のクリップに入れているので、うつむき・横向きで顔が動いた所を漏らす。
 * 字幕のあるクリップの真ん中の場面を1枚ずつAIに見せ、うつむき・横向きでも、髪の生え際(見えなければ頭のてっぺん)からあご・口元までを答えてもらう。
 * 絵はまとめて見せると取り違えることがあるので、1枚ずつ別に頼む。
 */
import sharp from "sharp";
import { Type } from "@google/genai";
import { z } from "zod";
import type { FaceBox } from "@video/shared/schema";
import { rgbFrameAt } from "@/lib/exactCopy/extract";

const FACE_MODEL = process.env.GEMINI_CLIP_FACE_MODEL || "gemini-flash-latest";
const STILL = { width: 360, height: 640 };

export const CLIP_FACE_PROMPT = `
この絵は縦長の動画の1場面です。話している人(いちばん大きく映っている人)の顔の範囲を答えてください。
- うつむいている・横を向いている・顔が傾いている時も、見えている顔の範囲で答える。
- 範囲は、髪の生え際(見えなければ頭のてっぺん)から、あご・口元の下の端まで。横は左右の耳(見えなければ顔の端)まで。
- box_2d は [上, 左, 下, 右] の順で、絵の高さ・幅を1000とした数(0〜1000)。
- 顔が映っていない時は found を false にする。
`.trim();

/** AIが答えた [上, 左, 下, 右](0〜1000)を、FaceBox(中心と幅・高さの%)にする。小さすぎる・形が崩れた物は null。 */
export const faceFromBox2d = (box: number[]): FaceBox | null => {
  if (box.length !== 4 || box.some((v) => !Number.isFinite(v))) return null;
  const [top, left, bottom, right] = box.map((v) => Math.min(1000, Math.max(0, v)) / 10);
  const width = right - left;
  const height = bottom - top;
  if (width < 3 || height < 3) return null;
  return { xPercent: Math.round(((left + right) / 2) * 10) / 10, yPercent: Math.round(((top + bottom) / 2) * 10) / 10, widthPercent: Math.round(width * 10) / 10, heightPercent: Math.round(height * 10) / 10 };
};

/** times(元の動画の秒)ごとの顔。測れなかった秒は null。 */
export const detectClipFaces = async (absolutePath: string, times: number[]): Promise<(FaceBox | null)[]> => {
  const { askJson } = await import("./ai");
  return Promise.all(
    times.map(async (seconds) => {
      const raw = await rgbFrameAt({ absolutePath, mimeType: "video/mp4", kind: "video" } as Parameters<typeof rgbFrameAt>[0], seconds, STILL.width, STILL.height).catch(() => null);
      if (!raw || raw.length < STILL.width * STILL.height * 3) return null;
      const jpeg = await sharp(raw, { raw: { width: STILL.width, height: STILL.height, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();
      const answer = await askJson({
        model: FACE_MODEL,
        label: "クリップごとの顔",
        parts: [{ inlineData: { mimeType: "image/jpeg", data: jpeg.toString("base64") } }, { text: CLIP_FACE_PROMPT }],
        // ふだん5秒前後で返る。返らない1回を待たずに頼み直す(2026-12-23 生成の高速化)
        timeoutMs: 25_000,
        schema: {
          type: Type.OBJECT,
          properties: { found: { type: Type.BOOLEAN }, box_2d: { type: Type.ARRAY, items: { type: Type.NUMBER } } },
          required: ["found"],
        },
        parse: z.object({ found: z.boolean(), box_2d: z.array(z.number()).optional() }),
      }).catch((error: unknown) => {
        console.warn(`[クリップごとの顔] ${seconds}秒を測れませんでした`, error);
        return null;
      });
      return answer?.found && answer.box_2d ? faceFromBox2d(answer.box_2d) : null;
    })
  );
};
