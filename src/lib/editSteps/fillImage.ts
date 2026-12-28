import { createHash } from "node:crypto";
import { assertGeminiAllowed } from "@/lib/local/localMode";
import { GoogleGenAI } from "@google/genai";
import "@/lib/gemini/usageLog";
import { runWithGeminiRateLimit } from "@/lib/gemini/rateLimiter";
import { isRetryableApiError, toFriendlyGeminiError } from "@/lib/gemini/geminiErrors";
import { addToImageLibrary, libraryImageSrc, loadImageLibrary } from "@/lib/imageLibrary";

/**
 * 枠・カードの絵で、画像の棚に合う絵が無い項目の絵を作る(2026-12-17 ピース: このワード・NG習慣で、枠の絵が全部出なかった)。
 * 10月に作った仕組み(cc29389。11/8 に前の自動編集と一緒に消した)を、枠の絵だけに使う形で戻した。
 * - 医療・歯の話なので、写真のようには描かず、やさしい色のイラストにする(本物の症例写真に見せない)
 * - 作った絵は、項目の名前で画像の棚に足す。次から同じ名前の項目は、作らずに棚の絵を使う(1枚の出力は約1,460トークン。1Mトークン60ドルなら約13円の見積もり)
 * - 文字は入れない(動画側で項目名を重ねるため)
 */
export const FILL_IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-image";
/** 指示文を変えたら上げる(前の指示で作った絵と分けるため)。 */
const PROMPT_VERSION = 1;
const TIMEOUT_MS = 120_000;
const MAX_ATTEMPTS = 2;

export const FILL_IMAGE_PROMPT = (label: string, topic: string) =>
  `縦型ショート動画の、画面の左に並ぶ小さな四角い枠の中に入れる絵を1枚作ってください。
描く内容: 「${label}」を表す絵(動画の話題: ${topic})
画風: 清潔感のある、やさしい色のフラットなイラスト。写真のようなリアルな描き方はしない。背景は白か淡い単色。
- 枠は小さく、数秒しか映らない。「${label}」が一目でわかるよう、特徴を大げさなくらいはっきり、画面の真ん中に大きく描く。関係ない物は省いて単純にする
- 歯・口の話なら、その歯や口元そのものを描く。言葉に動物・物の名前が比喩として入っていても、その動物や物は描かない
- 文字・数字・記号・ロゴは一切入れない(動画側で文字を重ねるため)
- 画面は正方形。描く物は、上下左右に1割ほどの余白を残して、全体が画面の中に収まるようにする
- 枠線や飾りは付けない`;

const EXTENSION_BY_MIME: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/**
 * その項目を話した字幕の文(2026-12-19 MASAKIさん: 「硬いもの」が、硬い物で割れた歯の絵になった)。
 * 上の指示文は変えずに、後ろへ別の段として足す。
 */
export const SPOKEN_PART = (label: string, spoken: string) =>
  `この「${label}」は、動画の中で次のように話されています: 「${spoken}」
話している意味に合う絵にしてください(言葉だけを見て別の意味に取らない)。`;

const generateOne = async (label: string, topic: string, spoken?: string): Promise<{ buffer: Buffer; extension: string }> => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEYが未設定です");
  const ai = (assertGeminiAllowed("絵を作る"), new GoogleGenAI({ apiKey }));
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await runWithGeminiRateLimit(() =>
        Promise.race([
          ai.models.generateContent({
            model: FILL_IMAGE_MODEL,
            contents: [{ role: "user", parts: [{ text: FILL_IMAGE_PROMPT(label, topic) }, ...(spoken ? [{ text: SPOKEN_PART(label, spoken) }] : [])] }],
            config: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1", imageSize: "1K" } },
          }),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Gemini API timeout")), TIMEOUT_MS)),
        ])
      );
      const image = response.candidates?.[0]?.content?.parts?.find((part) => part.inlineData?.data)?.inlineData;
      if (!image?.data) throw new Error("絵が返ってきませんでした");
      return { buffer: Buffer.from(image.data, "base64"), extension: EXTENSION_BY_MIME[image.mimeType ?? ""] ?? "png" };
    } catch (error) {
      lastError = error;
      if (isRetryableApiError(error) && attempt < MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, 8_000 * attempt));
        continue;
      }
    }
  }
  throw toFriendlyGeminiError(lastError);
};

/**
 * 絵の無い項目の絵を作り、棚に足して { 項目名: 絵の場所 } を返す。作れなかった項目は入れない(文字のまま)。
 * 同じ項目名・同じ話題で前に作った絵があれば、作らずに使う。
 */
export const makeFillImages = async (
  labels: string[],
  topic: string,
  options: {
    /** 項目ごとの、その項目を話した字幕の文。 */
    spoken?: Record<string, string>;
    /** 作り直し(確かめで合わなかった絵の代わり)。前に作った絵を使わず、別の絵として作る。 */
    remake?: boolean;
  } = {}
): Promise<{ srcs: Record<string, string>; made: number; reused: number; failed: string[] }> => {
  const library = await loadImageLibrary().catch(() => []);
  const result: Record<string, string> = {};
  let made = 0;
  let reused = 0;
  const failed: string[] = [];
  await Promise.all(
    labels.map(async (label) => {
      const spoken = options.spoken?.[label]?.trim() || undefined;
      // 字幕の文を渡す時・作り直しの時は、前に作った絵と別の絵にする(渡さない時は前と同じ名前で、前に作った絵を使う)
      const extra = `${spoken ? ` spoken:${spoken}` : ""}${options.remake ? " remake" : ""}`;
      const id = createHash("sha256").update(`fill v${PROMPT_VERSION} ${FILL_IMAGE_MODEL} ${label} ${topic}${extra}`).digest("hex").slice(0, 32);
      const known = library.find((image) => image.id === id);
      if (known) {
        result[label] = libraryImageSrc(known);
        reused++;
        return;
      }
      try {
        const { buffer, extension } = await generateOne(label, topic, spoken);
        const image = await addToImageLibrary(
          { id, name: label, description: `「${label}」を表すイラスト(話題: ${topic}${spoken ? `・話した文: ${spoken}` : ""})。作った絵`, style: "illustration" },
          buffer,
          extension
        );
        result[label] = libraryImageSrc(image);
        made++;
      } catch (error) {
        console.warn(`[枠の絵] 「${label}」の絵を作れませんでした(文字のままにします)`, error);
        failed.push(label);
      }
    })
  );
  return { srcs: result, made, reused, failed };
};
