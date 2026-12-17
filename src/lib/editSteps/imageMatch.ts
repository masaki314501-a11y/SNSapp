/**
 * 枠・カードの中の絵が、その項目の言葉に合っているかを確かめる(2026-12-17 鈴木さん「画像の生成が文言に適していない」・ピース)。
 * 絵と項目の言葉を1組ずつAIに見せて、合っているかを聞く(まとめて見せると、どの絵がどの言葉か取り違えることがあるので1組ずつ)。
 * 絵を入れる型なのに絵が入っていない項目も、ここで数える(このワード・NG習慣の枠が空だった)。
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Type } from "@google/genai";
import { z } from "zod";
import { LIBRARY_SRC_PREFIX, resolveLibraryImageFile } from "@/lib/imageLibrary";

export type ImageLabelCheck = {
  label: string;
  /** 絵が無い時は null。 */
  src: string | null;
  result: "ok" | "mismatch" | "missing" | "unchecked";
  /** AIが答えた、絵に描かれている物。 */
  seen?: string;
  reason?: string;
};

const MATCH_MODEL = process.env.GEMINI_IMAGE_MATCH_MODEL || "gemini-flash-latest";

export const IMAGE_MATCH_PROMPT = (label: string) => `
上の絵は、ショート動画の枠(またはカード)の中に、項目「${label}」の絵として出す物です。
1. この絵に何が描かれているかを、短く書いてください(seen)。
2. 見た人が、この絵を項目「${label}」の絵だと分かるかを答えてください(fits: true / false)。
   - 項目の言葉の意味をそのまま表している、または、すぐ結び付く物が描かれていれば true。
   - 別の物・関係の薄い物・意味が逆の物が描かれていれば false。
3. そう答えた理由を1文で(reason)。
`.trim();

const mimeOf = (file: string) => (/\.png$/i.test(file) ? "image/png" : /\.webp$/i.test(file) ? "image/webp" : "image/jpeg");

/** 絵の場所(images/library/… か public の下)から、絵の中身を読む。読めなければ null。 */
const readImage = async (src: string): Promise<{ data: Buffer; mimeType: string } | null> => {
  const file = src.startsWith(LIBRARY_SRC_PREFIX) ? await resolveLibraryImageFile(src.slice(LIBRARY_SRC_PREFIX.length)) : path.join(process.cwd(), "public", src.replace(/^\/+/, ""));
  if (!file) return null;
  const data = await readFile(file).catch(() => null);
  return data ? { data, mimeType: mimeOf(file) } : null;
};

/** 項目ごとに、絵が合っているかを確かめる。labels は絵を付ける項目、srcs は項目の言葉 → 絵。 */
export const checkImageLabels = async (labels: string[], srcs: Record<string, string>): Promise<ImageLabelCheck[]> => {
  const { askJson } = await import("./ai");
  return Promise.all(
    labels.map(async (label): Promise<ImageLabelCheck> => {
      const src = srcs[label] ?? null;
      if (!src) return { label, src: null, result: "missing" };
      const image = await readImage(src);
      if (!image) return { label, src, result: "unchecked", reason: "絵のファイルを読めませんでした" };
      const answer = await askJson({
        model: MATCH_MODEL,
        label: "枠の絵と項目の言葉",
        parts: [{ inlineData: { mimeType: image.mimeType, data: image.data.toString("base64") } }, { text: IMAGE_MATCH_PROMPT(label) }],
        timeoutMs: 120_000,
        schema: {
          type: Type.OBJECT,
          properties: { seen: { type: Type.STRING }, fits: { type: Type.BOOLEAN }, reason: { type: Type.STRING } },
          required: ["seen", "fits", "reason"],
        },
        parse: z.object({ seen: z.string().catch(""), fits: z.boolean(), reason: z.string().catch("") }),
      }).catch((error: unknown) => {
        console.warn("[枠の絵] AIに頼めませんでした", error);
        return null;
      });
      if (!answer) return { label, src, result: "unchecked", reason: "AIに頼めませんでした" };
      return { label, src, result: answer.fits ? "ok" : "mismatch", seen: answer.seen, reason: answer.reason };
    })
  );
};
