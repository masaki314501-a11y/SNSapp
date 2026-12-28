import { askByClaude, askSpeechOfReference, CLAUDE_ASK_LABELS, preparedMaterialOf } from "@/lib/local/askByClaude";
import { withUsageLabel } from "@/lib/gemini/usageLog";
import { GoogleGenAI, Type, type Part, type Schema } from "@google/genai";
import { RGB_RULE } from "@/lib/exactCopy/palette";
import { z } from "zod";
import {
  CAPTION_ANIMATION_OPTIONS,
  CAPTION_FONT_FAMILY_OPTIONS,
  type CaptionAnimation,
  type CaptionFontFamily,
  type FaceBox,
} from "@video/shared/schema";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { runWithGeminiRateLimit } from "@/lib/gemini/rateLimiter";
import { isRetryableApiError, toFriendlyGeminiError } from "@/lib/gemini/geminiErrors";
import { uploadGeminiFile, waitForGeminiFileActive } from "@/lib/gemini/geminiFiles";
import { editExampleMediaPath, uploadExampleVideo, type EditExample } from "@/lib/gemini/editExamplesStore";
import { selectEditExamples } from "@/lib/gemini/editExampleSelection";
import { sanitizeSvgFragment, type FigureLayer } from "./figure";
import { toReferenceLayout, type ObjectLayout, type ReferenceLayout } from "./logic";
import { askViaFile, handoffDirFor } from "./claudeHandoff";
import { assertGeminiAllowed, isLocalMode, localAnswer, setLocalContext } from "@/lib/local/localMode";

/**
 * 工程ごとの編集(編集マニュアルの1〜11)のうち、AIに頼む工程(3・6・8・10)。
 * まとめて全部を頼むと工程ごとの誤差が大きかったため、1回に1つのことだけを、短い指示文で頼む。
 * 工程9(テロップ入力)は、今ある文字起こし(transcribeCaptions)を使う。
 */

/** 判断のいる工程(3・8・10)のモデル。顔の位置(6)は軽いモデルで足りる。 */
const STEP_MODEL = process.env.GEMINI_STEP_MODEL || "gemini-pro-latest";
const FACE_MODEL = process.env.GEMINI_MODEL || "gemini-flash-latest";
/** 1回の答えを待つ時間。答えが詰まって返ってこないことがあるので、長く待たずに頼み直す。 */
const TIMEOUT_MS = 90_000;
const MAX_ATTEMPTS = 3;

const client = () => {
  // ローカルだけの生成では、渡すだけなら止めず、Gemini の機能に触れた所で止める(動画を送る所・頼む所はローカルの道に分かれる)
  if (isLocalMode())
    return new Proxy({} as GoogleGenAI, {
      get: (_target, key) => {
        assertGeminiAllowed(`工程のAI(${String(key)})`);
        return undefined;
      },
    });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEYが未設定です");
  return new GoogleGenAI({ apiKey });
};

/**
 * 同じ動画を工程ごとに何度もアップロードしないよう、アップロードした動画を覚えておく(Geminiの側では48時間残る)。
 * サーバーが再起動すれば消えるが、その時はアップロードし直すだけ。
 */
const uploadedVideos = new Map<string, { uri: string; expiresAt: number }>();
const UPLOAD_REUSE_MS = 40 * 60 * 60 * 1000;

/**
 * 2026-12-22 型づくりの時間を測ったら、同じ手本を「音声の把握」(videoPart)と「型を測る」(referencePart)で2回アップロードしていた
 * (110MBで約100秒と約300秒)。同じファイル・同じ種類なら、1回のアップロードを両方で使う。AIに渡す物(ファイルのURIと種類)は同じ。
 * 同時に頼まれた時も1回だけ送る(送っている途中の物を待つ)。
 */
const uploadsInFlight = new Map<string, Promise<string>>();
const uploadOnce = async (ai: GoogleGenAI, absolutePath: string, mimeType: string, failure: string): Promise<string> => {
  // ローカルだけの生成(LOCAL_GEN=1)では動画を Gemini に送らない
  if (isLocalMode()) return `local://${absolutePath}`;
  const key = `${absolutePath}|${mimeType}`;
  const cached = uploadedVideos.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.uri;
  const running = uploadsInFlight.get(key);
  if (running) return running;
  const task = (async () => {
    const uploaded = await uploadGeminiFile(ai, { file: absolutePath, config: { mimeType } });
    if (!uploaded.name || !uploaded.uri) throw new Error(failure);
    await waitForGeminiFileActive(ai, uploaded.name);
    uploadedVideos.set(key, { uri: uploaded.uri, expiresAt: Date.now() + UPLOAD_REUSE_MS });
    return uploaded.uri;
  })().finally(() => uploadsInFlight.delete(key));
  uploadsInFlight.set(key, task);
  return task;
};

/**
 * 動画をアプリに入れた時に、Gemini へのアップロードを先に始めておく(2026-12-23 生成の高速化。110MBのカット動画で、
 * 工程3の始めに約40秒アップロードを待っていた)。送る物は工程で送る物と同じ(同じ場所・同じ形式なら1回だけ送る)。失敗しても工程の時に送り直す。
 */
export const prewarmVideoUpload = (absolutePath: string, mimeType: string): void => {
  if (!process.env.GEMINI_API_KEY || isLocalMode()) return;
  void uploadOnce(client(), absolutePath, mimeType, "動画のアップロードに失敗しました").catch((error: unknown) =>
    console.warn("[先にアップロード] 失敗しました(工程の時に送り直します)", error instanceof Error ? error.message : error)
  );
};

const videoPart = async (ai: GoogleGenAI, absolutePath: string, mimeType: string): Promise<Part> => ({
  fileData: { fileUri: await uploadOnce(ai, absolutePath, mimeType, "動画のアップロードに失敗しました"), mimeType },
});

/**
 * 手本(この投稿者の編集チームが作った動画)を見せる。手本から何をどう参考にするかは決まりにせず、AIに任せる。
 * 見せる手本は、今回の動画に近い物をAIが選ぶ(最大3本。近い物が無ければ見せない)。同じ動画の間は同じ手本を使い回し、
 * 手本の動画も1回だけアップロードして使い回す(料金と待ち時間を抑えるため、画質は低めで見せる)。
 */
export const EXAMPLES_INTRO = `
次は、この投稿者の編集チームが過去に作ったショート動画(手本)です。今回の動画に近い物を選んであります。
手本を見て、何をどう参考にするか(参考にしないことも含めて)は、あなたが判断してください。
ただし、手本に出てくる文言・題材・項目名は、今回の動画に持ち込まないでください。
`.trim();

/**
 * 工程別のクセ帳(data/edit-examples/step-guide.md。scripts/eval/build-step-guide.tsで手本から作る)。
 * 工程8・10で、手本の動画と一緒に渡す。
 */
const STEP_GUIDE_PATH = path.join(process.cwd(), "data", "edit-examples", "step-guide.md");
export const STEP_GUIDE_INTRO = `
次は、この編集チームの編集のクセを、編集マニュアルの工程ごとにまとめた「工程別のクセ帳」です。手本と合わせて判断に使ってください。
ただし、位置・大きさ・並べ方はツールの側で決めるので、ここでは見た目(書体・色・帯・形・出方)と、何を強調するかの参考にしてください。
`.trim();
const stepGuidePart = async (): Promise<Part[]> => {
  const guide = await readFile(STEP_GUIDE_PATH, "utf8").then((text) => text.trim(), () => "");
  return guide ? [{ text: `${STEP_GUIDE_INTRO}\n\n${guide}` }] : [];
};

const FONT_VALUES = CAPTION_FONT_FAMILY_OPTIONS.map((option) => option.value) as [CaptionFontFamily, ...CaptionFontFamily[]];
const ANIMATION_VALUES = CAPTION_ANIMATION_OPTIONS.map((option) => option.value) as [CaptionAnimation, ...CaptionAnimation[]];
const FONT_HINTS = CAPTION_FONT_FAMILY_OPTIONS.map((option) => `${option.value}(${option.label})`).join(" / ");
const ANIMATION_HINTS = CAPTION_ANIMATION_OPTIONS.map((option) => `${option.value}(${option.label})`).join(" / ");
const COLOR = /^#[0-9A-Fa-f]{6}$/;
const color = z.string().regex(COLOR);
const nullableColor = z.string().regex(COLOR).nullable();
const colorSchema = { type: Type.STRING };
const nullableColorSchema = { type: Type.STRING, nullable: true };

/** 見た目の手本(ステップ3でお客様が選んだスクショ・動画。サーバー上の場所)。 */
/** 見た目の手本(ファイルで入れた画像・動画。YouTubeのURLの手本は 2026-12-15 に外した)。 */
export type StyleReferenceFile = { absolutePath: string; mimeType: string; kind: "image" | "video" };

export const REFERENCES_INTRO = `
次は、この動画のために選ばれた「見た目の手本」(まねしたい投稿のスクリーンショット・動画)です。一番優先して参考にしてください。
見た目(書体・色・縁取り・帯・大きさ・枠やカードの形・出方)は、手本と同じにしてください。手本(編集チームの過去の動画)やクセ帳と食い違う所も、こちらに合わせます。
色の数・書体の数も、手本どおりでかまいません(チェック項目の上限より手本を優先します)。
中身(タイトルの文言・枠やカードに入れる言葉・強調する言葉・図の中身)だけは、手本ではなく、今回の動画で話している内容に合わせてください。見た目の手本に写っている文言・題材は、今回の動画に持ち込まないでください。
TikTokなどのロゴ・投稿者名の透かしは、保存した時に付いた物なので、編集のクセとしてまねしないでください。
`.trim();

/** 見た目の手本から、工程とチェック項目に沿ってクセを読み取らせる指示文(工程別のクセ帳と同じ見出し)。 */
export const REFERENCE_GUIDE_PROMPT = `
上は、これから編集する動画のために選ばれた「見た目の手本」(まねしたい投稿のスクリーンショット・動画)です。
この手本と同じ見た目・配置で、別の動画をAIが工程ごとに編集します(中身は、その動画で話している内容に合わせます)。そのAIに渡すメモを、次の見出しの順に書いてください。
スクリーンショット(静止画)からは動きが分からないので、動きは動画の手本がある時だけ書き、分からない所は「分からない」と書いてください。
TikTokなどのロゴ・投稿者名の透かしは、保存した時に付いた物なので、テロップやクセとして書かないでください。

### ジャンル・動画の型(ランキング・比較・採点・割合・手順・Q&Aなど、どの型か)
### 工程6 人物の位置(顔の位置・顔の大きさ・人が画面のどこに、どのくらいの大きさで映っているか)
### 工程7・9 基本テロップ(書体・色・縁取り・帯・大きさ・位置)
### 工程8 左上のタイトル(位置・書体・色・縁取り・帯・大きさ・出方)
### 工程8 画面に置く物(ランキングの枠・比べるカード・グラフ・表・図など、何を置いているか。形・色・並べ方・中身の埋め方・出方。何も置いていなければ「なし」)
### 工程10 強調テロップ(書体・色・帯・大きさ・何を強調しているか)
### 色と書体の数(この手本で使っている色の数・書体の数)

## 書き方の決まり
- 書体は、次の候補のうち一番近い物の名前で書く: ${CAPTION_FONT_FAMILY_OPTIONS.map((option) => `${option.label}(${option.value})`).join("・")}
- 色は #RRGGBB で書く。位置・大きさは画面に対する%で書く。
- 手本に写っている文言は例に出さない。全体で2000字以内。
`.trim();

const referenceGuides = new Map<string, { guide: string; expiresAt: number }>();
const referenceGuidesInFlight = new Map<string, Promise<{ guide: string; expiresAt: number }>>();

const referencePart = async (ai: GoogleGenAI, file: StyleReferenceFile): Promise<Part> => ({
  fileData: { fileUri: await uploadOnce(ai, file.absolutePath, file.mimeType, "見た目の手本のアップロードに失敗しました"), mimeType: file.mimeType },
});

/** 見た目の手本の動画をAIに見せる部品(編集画面の「AIに頼む」からも使う。同じ手本は送り直さない)。 */
export const referenceVideoPart = (file: StyleReferenceFile): Promise<Part> => referencePart(client(), file);

/** 見た目の手本を、見出しを付けて並べる。 */
const referenceMedia = async (ai: GoogleGenAI, references: StyleReferenceFile[]): Promise<Part[]> => {
  const media: Part[] = [];
  for (const [index, file] of references.entries()) {
    media.push({ text: `【見た目の手本${index + 1}(${file.kind === "video" ? "動画" : "スクリーンショット"})】` });
    media.push(await referencePart(ai, file));
  }
  return media;
};

/** 見た目の手本から、配置(人物・字幕・タイトル・枠の位置と大きさ)を数字で読み取らせる指示文。 */
export const REFERENCE_LAYOUT_PROMPT = `
上は、これから編集する動画のために選ばれた「見た目の手本」です。今回の動画を手本と同じ配置にするため、手本の画面の配置を数字で読み取ってください。
位置・大きさは、縦長の画面の幅・高さに対する%(0〜100。左上が0)で答えます。手本に無い物はnullにしてください。
- face: 話している人の顔。xPercent・yPercent=顔の中心、heightPercent=顔(髪の生え際からあごまで)の高さ。人が映っていなければnull。
- caption: 話した言葉を出す基本の字幕(強調した字幕ではない、ふつうの字幕)。topPercent=字幕の1行目の上端の高さ、charHeightPercent=1文字の高さ。
  どの字幕も色付き・大きい見た目で、ふつうの字幕と強調した字幕の区別が無い時は、その字幕で答える。話した言葉の字幕が1つも無い時だけnull。
- title: 動画のあいだずっと出ているタイトル。align(left=左寄せ・center=中央寄せ)、xPercent=左寄せなら文字の左端・中央寄せなら文字の中心、
  yPercent=タイトル全体の縦の中心、charHeightPercent=1文字の高さ。無ければnull。
- frames: ランキングの枠のように、項目を入れる枠を縦に並べている時の、枠の横の中心(xPercent)と枠の幅(widthPercent)。無ければnull。
動画の手本では、動画の大半での位置を答えてください。手本が複数ある時は、手本1を優先してください。
TikTokなどのロゴ・投稿者名の透かしは、タイトルや字幕として数えないでください。
`.trim();

const nullableObject = (properties: Record<string, Schema>, required: string[]): Schema => ({
  type: Type.OBJECT,
  nullable: true,
  properties,
  required,
});
const referenceLayouts = new Map<string, { layout: ReferenceLayout | null; expiresAt: number }>();

/**
 * 見た目の手本の配置を読み取る(工程6・7・8で、人物・字幕・タイトル・枠を手本と同じ所に置くため)。
 * 見た目の手本が無い・読み取れない時はnull(今までの決まった配置にする)。同じ手本の組み合わせなら1回だけ読み取る。
 */
export const readReferenceLayout = async (references: StyleReferenceFile[] | undefined): Promise<ReferenceLayout | null> => {
  if (!references || references.length === 0) return null;
  const key = references.map((file) => file.absolutePath).join("|");
  const cached = referenceLayouts.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.layout;
  const media = await referenceMedia(client(), references);
  const percent = z.number().min(0).max(100);
  const result = await askJson({
    model: STEP_MODEL,
    label: "見た目の手本の配置",
    parts: [...media, { text: REFERENCE_LAYOUT_PROMPT }],
    schema: {
      type: Type.OBJECT,
      properties: {
        face: nullableObject(
          { xPercent: { type: Type.NUMBER }, yPercent: { type: Type.NUMBER }, heightPercent: { type: Type.NUMBER } },
          ["xPercent", "yPercent", "heightPercent"]
        ),
        caption: nullableObject({ topPercent: { type: Type.NUMBER }, charHeightPercent: { type: Type.NUMBER } }, ["topPercent", "charHeightPercent"]),
        title: nullableObject(
          {
            align: { type: Type.STRING, format: "enum", enum: ["left", "center"] },
            xPercent: { type: Type.NUMBER },
            yPercent: { type: Type.NUMBER },
            charHeightPercent: { type: Type.NUMBER },
          },
          ["align", "xPercent", "yPercent", "charHeightPercent"]
        ),
        frames: nullableObject({ xPercent: { type: Type.NUMBER }, widthPercent: { type: Type.NUMBER } }, ["xPercent", "widthPercent"]),
      },
      required: ["face", "caption", "title", "frames"],
    },
    parse: z.object({
      face: z.object({ xPercent: percent, yPercent: percent, heightPercent: percent }).nullable().default(null),
      caption: z.object({ topPercent: percent, charHeightPercent: percent }).nullable().default(null),
      title: z
        .object({ align: z.enum(["left", "center"]), xPercent: percent, yPercent: percent, charHeightPercent: percent })
        .nullable()
        .default(null),
      frames: z.object({ xPercent: percent, widthPercent: percent }).nullable().default(null),
    }),
  }).catch((error) => {
    // 読み取れなくても編集は続けられる(今までの決まった配置にする)
    console.warn("[edit-step] 見た目の手本の配置を読み取れませんでした", error);
    return null;
  });
  // 読み取れなかった時は覚えない(次の工程で読み取り直す。以前は失敗を覚えてしまい、工程6〜8がすべて決まった配置になった)
  if (!result) return null;
  const layout = toReferenceLayout(result);
  referenceLayouts.set(key, { layout, expiresAt: Date.now() + UPLOAD_REUSE_MS });
  return layout;
};

/**
 * 見た目の手本を見せる部分と、そこから工程・チェック項目に沿って読み取ったメモ(見た目の手本が無ければ空)。
 * メモは同じ手本の組み合わせなら1回だけ作って使い回す。
 */
const referenceParts = async (references: StyleReferenceFile[] | undefined): Promise<Part[]> => {
  if (!references || references.length === 0 || isLocalMode()) return [];
  const ai = client();
  const media = await referenceMedia(ai, references);
  const key = references.map((file) => file.absolutePath).join("|");
  let guide = referenceGuides.get(key);
  if (!guide || guide.expiresAt < Date.now()) {
    // 頼んでいる最中なら、その答えを待つ(工程3の始めに先に頼み始めるので、2回頼まないように。2026-12-23)
    const running =
      referenceGuidesInFlight.get(key) ??
      (async () => {
        const response = await runWithGeminiRateLimit(() =>
          Promise.race([
            ai.models.generateContent({ model: STEP_MODEL, contents: [{ role: "user", parts: [...media, { text: REFERENCE_GUIDE_PROMPT }] }] }),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Gemini API timeout")), TIMEOUT_MS)),
          ])
        );
        const made = { guide: (response.text ?? "").trim(), expiresAt: Date.now() + UPLOAD_REUSE_MS };
        referenceGuides.set(key, made);
        return made;
      })().finally(() => referenceGuidesInFlight.delete(key));
    referenceGuidesInFlight.set(key, running);
    guide = await running;
  }
  return [
    { text: REFERENCES_INTRO },
    ...media,
    ...(guide.guide ? [{ text: `【見た目の手本から読み取った、工程ごとのメモ】\n${guide.guide}` }] : []),
  ];
};

/** 手本の見どころ(工程ごとのメモ)を先に頼み始める(工程3で、音声の把握と同時に。答えは同じ物を使い回す。2026-12-23 生成の高速化)。 */
export const prefetchReferenceGuide = (references: StyleReferenceFile[] | undefined): void => {
  void referenceParts(references).catch(() => undefined);
};

const chosenExamples = new Map<string, { examples: EditExample[]; expiresAt: number }>();
const exampleUploads = new Map<string, { part: Part; expiresAt: number }>();

const examplesFor = async (ai: GoogleGenAI, absolutePath: string, mimeType: string): Promise<EditExample[]> => {
  const cached = chosenExamples.get(absolutePath);
  if (cached && cached.expiresAt > Date.now()) return cached.examples;
  // 工程8・10では完成動画だけを見せるので、編集前の素材が無い手本も候補にする
  const examples = await selectEditExamples(ai, await videoPart(ai, absolutePath, mimeType), [], { finalOnly: true });
  chosenExamples.set(absolutePath, { examples, expiresAt: Date.now() + UPLOAD_REUSE_MS });
  return examples;
};

const examplePart = async (ai: GoogleGenAI, mediaPath: string, mimeType: string): Promise<Part> => {
  const cached = exampleUploads.get(mediaPath);
  if (cached && cached.expiresAt > Date.now()) return cached.part;
  const part = await uploadExampleVideo(ai, mediaPath, mimeType, [], "low");
  exampleUploads.set(mediaPath, { part, expiresAt: Date.now() + UPLOAD_REUSE_MS });
  return part;
};

/** 手本を見せる部分(手本が無ければ空)。完成動画を見せる。 */
const exampleParts = async (absolutePath: string, mimeType: string): Promise<Part[]> => {
  if (isLocalMode()) return [];
  const ai = client();
  const examples = await examplesFor(ai, absolutePath, mimeType);
  if (examples.length === 0) return [];
  const parts: Part[] = [{ text: EXAMPLES_INTRO }];
  for (const [index, example] of examples.entries()) {
    parts.push({ text: `【手本${index + 1}「${example.label}」の完成動画】` });
    parts.push(await examplePart(ai, editExampleMediaPath(example, "correct")!, example.correctMimeType));
  }
  parts.push({ text: "【ここから、今回編集する動画の話】" });
  return parts;
};

/** JSONで答えてもらい、形を確かめて返す。混んでいる時だけ少し待って頼み直す。 */
const askJson = async <T>(params: {
  model: string;
  parts: Part[];
  schema: Schema;
  parse: z.ZodType<T>;
  label: string;
  /** 1回の答えを待つ時間(ミリ秒)。絵をたくさん見せる時は長めにする。 */
  timeoutMs?: number;
}): Promise<T> => {
  // 試し用の分岐(2026-12-28): CLAUDE_HANDOFF_DIR がある時だけ、決めた呼び出しをファイル経由で答えてもらう(claudeHandoff.ts)
  const handoff = handoffDirFor(params.label);
  if (handoff) return askViaFile(handoff, params);
  // ローカルだけの生成(LOCAL_GEN=1。2026-12-28): Gemini の代わりに、準備で作った回の答え・カルテ・無料の測りから同じ形で答える
  // 型作りの問い(手順8。2026-12-29)は、場面の絵を claude -p に見せて答えてもらう(askByClaude.ts)
  // 音声の把握は、素材なら回1の答え、手本(型作りの前)なら書き起こしを claude -p に渡して答えてもらう
  if (isLocalMode()) {
    if (CLAUDE_ASK_LABELS.has(params.label)) return askByClaude(params);
    if (params.label === "音声の把握" && !preparedMaterialOf(params.parts)) return askSpeechOfReference(params);
    return params.parse.parse(localAnswer(params.label, params.parts));
  }
  const ai = client();
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await runWithGeminiRateLimit(() =>
        Promise.race([
          withUsageLabel(params.label, () => ai.models.generateContent({
            model: params.model,
            contents: [{ role: "user", parts: params.parts }],
            config: { responseMimeType: "application/json", responseSchema: params.schema },
          })),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Gemini API timeout")), params.timeoutMs ?? TIMEOUT_MS)),
        ]),
        "text",
        params.model
      );
      const parsed = params.parse.safeParse(JSON.parse(response.text ?? "{}"));
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        lastError = new Error(`${params.label}: AIの答えの形が違いました(${issue ? `${issue.path.join(".")}: ${issue.message}` : "不明"})`);
        // 2026-12-22 型づくりの時間を測ったら、型を聞く9回のうち8回が頼み直しになっていた。理由を分けるため、形の違いを記録に出す(作る物は変えない)
        console.warn(`[askJson] ${params.label}: 答えの形が違いました(${attempt}回目)。${parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join(" / ")}`);
        // 答えの形が違うのは、たまたまのことが多いので、もう一度だけ聞き直す
        if (attempt < Math.min(2, MAX_ATTEMPTS)) continue;
        throw lastError;
      }
      return parsed.data;
    } catch (error) {
      lastError = error;
      if (isRetryableApiError(error) && attempt < MAX_ATTEMPTS) {
        console.warn(`[askJson] ${params.label}: 混んでいる・一時的な誤り(${attempt}回目)。${8 * attempt}秒待って頼み直します`, error instanceof Error ? error.message.slice(0, 120) : "");
        await new Promise((resolve) => setTimeout(resolve, 8_000 * attempt));
        continue;
      }
      // 答えの形が崩れた・待っても返ってこない時も、頼み直す
      if ((error instanceof SyntaxError || (error instanceof Error && error.message === "Gemini API timeout")) && attempt < MAX_ATTEMPTS)
        console.warn(`[askJson] ${params.label}: ${error instanceof SyntaxError ? "答えがJSONとして読めませんでした" : "待っても答えが返ってきませんでした"}(${attempt}回目)。頼み直します`);
      if ((error instanceof SyntaxError || (error instanceof Error && error.message === "Gemini API timeout")) && attempt < MAX_ATTEMPTS) continue;
      // 2026-12-23 画面に出すのは言い換えた文なので、元の誤りをサーバーの記録に残す(工程10が0.5秒で止まった時に原因が見えなかった)
      console.warn(`[askJson] ${params.label}: 頼めませんでした(${attempt}回目)`, error instanceof Error ? error.message.slice(0, 400) : String(error).slice(0, 400));
      throw toFriendlyGeminiError(error);
    }
  }
  throw toFriendlyGeminiError(lastError);
};

const seconds = (value: number) => `${(Math.round(value * 10) / 10).toFixed(1)}秒`;

/** 工程3の指示文。 */
export const MISTAKES_PROMPT = (ranges: { start: number; end: number }[]) => `
添付した動画は、人が話しているショート動画の素材です。
次の範囲(元の動画の秒数)が、今使っている部分です:
${ranges.map((range, index) => `${index + 1}. ${seconds(range.start)}〜${seconds(range.end)}`).join("\n")}

この範囲の中から、編集で切るべき「言い間違い」と「言葉に詰まった部分」だけを探してください。
- 言い間違い: 言い直している所の、間違えた方(言い直す前)の言葉。言い直した後の正しい言葉は残す。
- 言葉に詰まった部分: 「えーと」「あのー」「えー」などの言葉にならない声、同じ言葉を繰り返してつかえている所。
- 話の内容として必要な言葉、言い直していない普通の言葉、間(無音)は切らない(無音は別の工程で切る)。
- 切る範囲は、その言葉の頭から終わりまでをできるだけ正確に、0.1秒単位で書く。迷う所は切らない。
- 見つからなければ空の配列で答える。

各項目に、切る理由(reason: 「言い間違い」か「詰まり」)と、その部分で言っている言葉(text)を書いてください。
`.trim();

/** 3. 言い間違いや言葉に詰まった部分を探す。 */
export const findMistakes = async (input: {
  absolutePath: string;
  mimeType: string;
  ranges: { start: number; end: number }[];
}): Promise<{ start: number; end: number; reason: string; text: string }[]> => {
  const part = await videoPart(client(), input.absolutePath, input.mimeType);
  const result = await askJson({
    model: STEP_MODEL,
    label: "言い間違いの検出",
    parts: [part, { text: MISTAKES_PROMPT(input.ranges) }],
    schema: {
      type: Type.OBJECT,
      properties: {
        cuts: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              startSeconds: { type: Type.NUMBER },
              endSeconds: { type: Type.NUMBER },
              reason: { type: Type.STRING },
              text: { type: Type.STRING },
            },
            required: ["startSeconds", "endSeconds", "reason", "text"],
          },
        },
      },
      required: ["cuts"],
    },
    parse: z.object({
      cuts: z.array(z.object({ startSeconds: z.number(), endSeconds: z.number(), reason: z.string(), text: z.string() })),
    }),
  });
  return result.cuts
    .filter((cut) => cut.endSeconds > cut.startSeconds && cut.endSeconds - cut.startSeconds < 5)
    .map((cut) => ({ start: cut.startSeconds, end: cut.endSeconds, reason: cut.reason, text: cut.text }));
};

/** 工程6の指示文。 */
export const FACE_PROMPT = `
添付した動画で話している人の顔が、画面のどこに映っているかを答えてください。動画の大半で映っている位置にします。
xPercent/yPercentは顔の中心、widthPercent/heightPercentは顔(髪の生え際からあごまで)の幅・高さで、
どれも画面の幅・高さに対する割合(0〜100)です。顔が映っていなければfoundをfalseにしてください。
`.trim();

/**
 * 6. 目盛り付きの何枚かの場面から、話している人の顔の位置と大きさを絵ごとに答えてもらい、真ん中の値を返す。
 * 動画をそのまま見せて答えさせると大まかで、手本(顔が大きく映る)とカット動画を「ほぼ同じ」と答えて寄らなかった(2026-11-30)。
 */
export const detectFaceOnStills = async (stills: { seconds: number; png: Buffer }[]): Promise<FaceBox | null> => {
  if (stills.length === 0) return null;
  const parts = stills.flatMap((still, i) => [
    { text: `【絵${i + 1}】` },
    { inlineData: { mimeType: "image/png", data: still.png.toString("base64") } },
  ]);
  const result = await askJson({
    model: FACE_MODEL,
    label: "顔の位置(目盛り付きの場面)",
    parts: [
      ...parts,
      {
        text: `上の${stills.length}枚の絵は、同じ動画の別の場面です。赤紫の線と数字は画面の10%ごとの目盛り、薄い線は5%ごとです。
絵ごとに、話している人の顔(髪の生え際からあごまで・左右の耳の間)の中心 xPercent/yPercent と、幅 widthPercent・高さ heightPercent を、
目盛りを読んで1%の細かさで答えてください(画面の幅・高さに対する割合)。顔が映っていない絵は found を false にします。faces は絵の順に${stills.length}個。`,
      },
    ],
    schema: {
      type: Type.OBJECT,
      properties: {
        faces: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              found: { type: Type.BOOLEAN },
              xPercent: { type: Type.NUMBER },
              yPercent: { type: Type.NUMBER },
              widthPercent: { type: Type.NUMBER },
              heightPercent: { type: Type.NUMBER },
            },
            required: ["found"],
          },
        },
      },
      required: ["faces"],
    },
    parse: z.object({
      faces: z.array(
        z.object({
          found: z.boolean(),
          xPercent: z.number().optional(),
          yPercent: z.number().optional(),
          widthPercent: z.number().optional(),
          heightPercent: z.number().optional(),
        })
      ),
    }),
  }).catch(() => ({ faces: [] as { found: boolean; xPercent?: number; yPercent?: number; widthPercent?: number; heightPercent?: number }[] }));
  const found = result.faces.filter(
    (face) => face.found && face.xPercent !== undefined && face.yPercent !== undefined && face.heightPercent !== undefined && face.heightPercent >= 3
  );
  if (found.length === 0) return null;
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  return {
    xPercent: clamp(median(found.map((face) => face.xPercent!)), 0, 100),
    yPercent: clamp(median(found.map((face) => face.yPercent!)), 0, 100),
    widthPercent: clamp(median(found.map((face) => face.widthPercent ?? face.heightPercent! * 0.75)), 5, 100),
    heightPercent: clamp(median(found.map((face) => face.heightPercent!)), 5, 100),
  };
};

/** 6. 話している人の顔の位置を調べる。 */
export const detectFace = async (input: { absolutePath: string; mimeType: string }): Promise<FaceBox | null> => {
  const part = await videoPart(client(), input.absolutePath, input.mimeType);
  const result = await askJson({
    model: FACE_MODEL,
    label: "顔の位置",
    parts: [part, { text: FACE_PROMPT }],
    schema: {
      type: Type.OBJECT,
      properties: {
        found: { type: Type.BOOLEAN },
        xPercent: { type: Type.NUMBER },
        yPercent: { type: Type.NUMBER },
        widthPercent: { type: Type.NUMBER },
        heightPercent: { type: Type.NUMBER },
      },
      required: ["found"],
    },
    parse: z.object({
      found: z.boolean(),
      xPercent: z.number().optional(),
      yPercent: z.number().optional(),
      widthPercent: z.number().optional(),
      heightPercent: z.number().optional(),
    }),
  });
  if (!result.found || result.xPercent === undefined || result.yPercent === undefined) return null;
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  return {
    xPercent: clamp(result.xPercent, 0, 100),
    yPercent: clamp(result.yPercent, 0, 100),
    widthPercent: clamp(result.widthPercent ?? 25, 5, 100),
    heightPercent: clamp(result.heightPercent ?? 18, 5, 100),
  };
};

/** 工程8の指示文。 */
/** 図の土台・部品の書き方(工程8・10で共通)。 */
const FIGURE_DRAWING_RULES = `   - svg: SVGの要素だけで書く(<svg>タグは書かない)。使える要素: g・rect・circle・ellipse・line・polyline・polygon・path。
     文字(text要素)・画像・グラデーション・フィルター・styleは使えない(書いても消える)。色は fill・stroke の属性に #RRGGBB で書く。
   - texts: 図に書く文字。text(文字)・x・y(文字の中心の座標)・size(文字の高さ。座標の単位で40以上)・color・strokeColor(縁取りの色。無ければnull)。
     文字は短く(1つ全角10文字以内)。文字同士・文字と線が重ならないように置く。
   - 部品の色は、土台の塗りと違う色にする(土台と同じ色で塗ると見えない。黒い円の上に黒い切れを描いて、何も見えない円グラフになったことがある)。`;

/**
 * 工程8の指示文。figureViewBoxHeight は、AIが図を描く箱の縦の大きさ(横は1000)。人と字幕を避けて図を置ける所が無ければ null。
 */
export const OBJECTS_PROMPT = (figureViewBoxHeight: number | null, hasReferences = false) => `
添付した動画は、ショート動画の素材です。編集で画面に置く物(左上のタイトルと、話の中身を見せる枠・カード・図)を決めてください。
${hasReferences
  ? "見た目と出方は、見た目の手本と同じにしてください(手本と同じ書体・色・縁取り・帯・線・塗り・角の丸み・出方)。\nタイトルの文言・項目の数・図の中身は、手本ではなく、今回の動画で話している内容から決めてください。"
  : "見た目と出方は、手本とクセ帳の編集チームの物に近づけてください。"}

1. title: 動画の最初から最後まで、画面の左上に出すタイトル。何の話かが一目でわかる短い言葉(全角16文字以内)。
   話の中に出てくる、動画のテーマになる言葉(商品・サービス・症状・用語などの名前)を、話したとおりに1つ入れる。12文字を超える時だけ、意味の切れ目に「\\n」を1つ入れて2行にする。
   「絶対」「最強」「No.1」「〇〇初」「大人気」のような誇大・比較の言葉は使わない。言っていない数字は入れない。
2. titleLook: タイトルの見た目。fontFamily(書体)・textColor(文字の色)・strokeColor(縁取りの色。付けないならnull)・
   bandColor(文字の後ろに敷く帯の色。敷かないならnull)・animation(出方)。
3. layout: 動画の型に合わせて、画面に置く物を1つ選ぶ。まず動画の型(ランキング・比較・採点・割合・手順・Q&Aなど)を見極めてから選ぶ。
   - ranking: ランキング・「〇選」のように、3つ以上の項目を順に挙げていく動画。画面の左に、番号付きの枠を縦に並べ、項目名を順に入れていく。
   - compare: 2つの物(AとB)を比べる動画。画面の下に、比べる2つを入れるカードを左右に2枚並べる。
   - figure: それ以外で、話の中身を図にすると分かりやすい動画。割合なら円グラフや帯グラフ、採点なら採点表、手順なら流れの図、
     数の比べなら棒グラフのように、動画に合った図をあなたが自由に描く(下の6)。${figureViewBoxHeight === null ? "\n     ただし、この動画は人と字幕を避けて図を置ける所が無いので、figure は選ばない。" : ""}
   - none: 枠や図が無くても伝わる動画(Q&A・雑談・感想など)。
4. frameCount: layoutがrankingの時だけ、挙げていく項目の数(3〜10)。それ以外は0。
5. frameLook: 枠・カードの見た目(layoutがranking・compareの時に使う。それ以外は何でもよい)。borderColor(線の色)・borderWidthPx(線の太さ。2〜12)・
   fillColor(中の塗り。塗らないならnull)・cornerRadiusPx(角の丸み。0〜40)・numberColor(枠に付ける番号・カードの文字の色)・animation(出方)。
6. figure: layoutがfigureの時だけ描く(それ以外は、idea・svgを空の文字、textsを空の配列で答える)。${
  figureViewBoxHeight === null
    ? ""
    : `
   図を描く場所は、画面の中の 横1000 × 縦${figureViewBoxHeight} の箱(この大きさの座標で描く)。人と字幕に重ならない所をツールが選んであるので、箱の外には描かない。
   - idea: 何を表す図か、この後、話に合わせて何を足していくか(1〜2文)。
   - 土台(svg・texts)は、最初の部品と一緒に出る「中身がまだ入っていない状態」にする(空の円グラフの外枠、項目名と「/20」だけの採点表など)。
     数字・答え・結果は、字幕ができた後の工程で、話に合わせて足していく。
${FIGURE_DRAWING_RULES}
   - 動画の中で実際に話している内容だけを図にする。言っていない項目・数字は入れない。
   - 読みやすいよう、文字と背景の色をはっきり分ける(動画の上に直接描くので、必要なら白か黒の板を敷く)。`
}

- 書体は次から選ぶ: ${FONT_HINTS}
- 出方は次から選ぶ: ${ANIMATION_HINTS}
- 色は #RRGGBB で書く。${hasReferences
  ? "色の数は、見た目の手本どおりでよい。"
  : "タイトル・枠・図・テロップを合わせた動画全体の色は、白・黒を除いて3色以内にする(チェック項目。白・黒は数えない)。"}
- タイトル・枠・カードの位置・大きさ・並べ方はツールの側で決める${hasReferences ? "(見た目の手本と同じ所に置く)" : ""}ので書かない。

reasonに、そう決めた理由(動画の型と、どの手本・クセ帳のどこを参考にしたか)を1〜2文で書いてください。
`.trim();

/** 工程8で決めるタイトル・枠の見た目。 */
export type ObjectLook = {
  title: { fontFamily: CaptionFontFamily; textColor: string; strokeColor: string | null; bandColor: string | null; animation: CaptionAnimation };
  frame: {
    borderColor: string;
    borderWidthPx: number;
    fillColor: string | null;
    cornerRadiusPx: number;
    numberColor: string;
    animation: CaptionAnimation;
  };
};

const figureTextsSchema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      text: { type: Type.STRING },
      x: { type: Type.NUMBER },
      y: { type: Type.NUMBER },
      size: { type: Type.NUMBER },
      color: colorSchema,
      strokeColor: nullableColorSchema,
    },
    required: ["text", "x", "y", "size", "color", "strokeColor"],
  },
};
const figureTextsParse = z
  .array(z.object({ text: z.string(), x: z.number(), y: z.number(), size: z.number(), color, strokeColor: nullableColor }))
  .default([]);
/** AIが書いた図の一部を、使える形に整える(SVGは描く要素だけ残す・空の文字は外す・文字は小さすぎないようにする)。 */
const cleanFigureLayer = (layer: { svg: string; texts: z.infer<typeof figureTextsParse> }): FigureLayer => ({
  svg: sanitizeSvgFragment(layer.svg),
  texts: layer.texts
    .map((text) => ({ ...text, text: text.text.trim().slice(0, 16), size: Math.max(30, text.size) }))
    .filter((text) => text.text),
});

/** 工程8で、見た目の手本から読み取った型がある時に足す指示文。 */
type TemplateObjectsInput = {
  titleLines: number;
  kind: "ranking" | "compare" | "none";
  wording?: string;
  hasCta: boolean;
  /** 行ごとの、色を変える言葉の役目(手本の行の中で、一部の言葉だけ色が違う時)。 */
  titleParts?: string[][];
  /** 手本のカードが、上下に積んだ箱の時の札の言葉(上から)。 */
  stackedTags?: string[];
};

/** 札の言葉の並び(「一般用語」「医療用語」)。 */
const tagList = (tags: string[]) => (tags.length > 0 ? tags.map((tag) => `「${tag}」`).join("・") : "(読めていない)");

/** タイトルの行の中で色を変える言葉の、印の付け方(手本に色を変える言葉がある時だけ)。 */
const titlePartsNote = (parts: string[][] | undefined): string => {
  const lines = (parts ?? []).map((roles, index) => ({ roles, index })).filter((line) => line.roles.length > 0);
  if (lines.length === 0) return "";
  return `
- 手本のタイトルは、行の中で一部の言葉だけ色を変えています。今回のタイトルでも、同じ役目の言葉を {番号:言葉} の形で囲んでください(番号の色で描きます。囲まない言葉は行のふつうの色)。
${lines.map((line) => `  ${line.index + 1}行目: ${line.roles.map((role, k) => `{${k + 1}:…}=${role}`).join("、")}`).join("\n")}
  例: 1行目が「{1:…}=比べる物の1つ目、{2:…}=比べる物の2つ目」なら「{1:日本}vs{2:韓国}」。`;
};

export const TEMPLATE_OBJECTS_NOTE = (template: TemplateObjectsInput) => `
【見た目の手本から読み取った型があります】書体・色・帯・位置・大きさ・出方は、こちらで手本どおりにします。あなたは中身(文言と数)だけを決めてください。
- title: 手本と同じ${template.titleLines}行で書く(行の切れ目に改行\\nを入れる。言葉の途中で切らない)。各行は言葉として完結させ、最後の行も「歯の」のように助詞(の・は・を・に・が・と)で終わらせない(タイトル全体で何の話かが分かる文にする。例「矯正した方がいい\\n歯の症状」)。${template.wording ? `言い回しの形も手本に合わせる(手本の形: ${template.wording})。手本の文言・題材は持ち込まず、今回の動画で話している内容で書く。` : ""}${titlePartsNote(template.titleParts)}
- layout: 今回の動画の話の内容から選ぶ。手本の出し方は「${{ ranking: "ranking(ランキングの枠)", compare: "compare(比べるカード)", none: "none(枠なし)" }[template.kind]}」。
  話の内容が手本の出し方に合う時はそれを選ぶ。合わない時(手本はランキングなのに、話は2つを比べている等)は、話の内容に合う物を選ぶ(話の内容を優先する)。${template.kind === "compare" ? `
  手本の compare は「2つの組のカードに、話に出てくる物を分けて見せる」形も含む(例: 向いている人/向いていない人、すぐ受診/早めに受診)。今回の話に出てくる物を2つの組に分けられるなら compare を選び、titleでもその2つの組が分かるようにする。` : ""}${template.kind === "compare" && template.stackedTags ? `
  この手本のカードは左右ではなく、上下に積んだ箱です(手本の札: 上から${tagList(template.stackedTags)})。話題(言葉・物)ごとに、同じ物の2つの言い方・見方を上下の箱に並べて見せます(例: 一般用語/医療用語、略語/意味)。今回の話が、話題ごとに2つの言い方・見方を並べられる内容なら compare を選び、frameCount は箱の数(${template.stackedTags.length || 2})にする。` : ""}
- frameCount: ranking なら挙げる項目の数(順位の数)。compare なら比べている物の数(2〜4。表側と裏側なら2)。
${template.hasCta
  ? `- cta: 動画の最後に出す一言(手本と同じ役目の、見ている人への案内。例: 予約・相談・フォローへの誘い)。全角24文字以内、改行\\nを1つまで。
  今回の動画の最後で話している案内があれば、それに合わせる。言っていない約束(「無料」「今だけ」など)は入れない。`
  : "- cta: 空の文字で答える。"}
`.trim();

/** タイトルの文字数の上限(改行と、色を変える言葉の印は数えない)。 */
const TITLE_MAX_CHARS = 20;
/** 手本の型がある時は、手本と同じ行数(3行のこともある)で書くので、上限を広げる(ランキングの正解は3行で21文字)。 */
const TEMPLATE_TITLE_MAX_CHARS = 30;

/**
 * タイトルを上限の文字数に収める。改行と、色を変える言葉の印({1:日本})は数えない。
 * 前は改行まで数えて20文字で切っていたため、3行のタイトル「どれを治すべき？\n矯正した方がいい\n歯の症状」が「…歯の」で切れていた。
 * 上限を超える時は、印を外して文字だけを上限で切る(印ごと切ると印が壊れる)。改行は残す。
 */
export const limitTitle = (raw: string, max: number): string => {
  const title = raw.trim();
  const visible = title.replace(/\{\d+:([^{}]*)\}/g, "$1");
  if (visible.replace(/\n/g, "").length <= max) return title;
  let count = 0;
  let out = "";
  for (const ch of visible) {
    if (ch !== "\n") {
      if (count >= max) break;
      count++;
    }
    out += ch;
  }
  return out.trim();
};

/** 8. 左上のタイトルと、画面に置く物(ランキングの枠・比べるカード・図)を決める。 */
/**
 * 2026-12-22 MASAKIさん: タイトルとサブタイトルの定義(型を測る時も、動画を作る時も、この定義で見分ける)。
 * 前からある指示文の「タイトル」(画面の上にずっと出す言葉)は、この定義ではサブタイトル。指示文は変えず、この一文を別に足す。
 */
export const TITLE_SUBTITLE_DEFINITION = `【タイトルとサブタイトルの定義】
- タイトル: 動画の最初に、画面の中心に表示されるもの。
- サブタイトル: タイトルの表示の後に、ずっと表示されているもの。`;

export const TITLE_DEFINITION_NOTE = (openingTitle: boolean) => `
${TITLE_SUBTITLE_DEFINITION}
この指示文で title と書いている「画面の上にずっと出す言葉」は、この定義ではサブタイトルです。動画のあいだずっと出して、何の話かが一目で分かる言葉にしてください。
${openingTitle
  ? "手本には、最初に画面の中心に出すタイトルがあります。title の文言を、最初に画面の中心へ大きく出してから、上のサブタイトルの所へ動かします(出し方はツールの側で手本どおりにします)。"
  : "手本には、最初に画面の中心に出すタイトルはありません(サブタイトルだけです)。"}`.trim();

/** 2026-12-22 MASAKIさん: 作り始める前に、音声の内容を一回把握する(graspSpeech の答え)。 */
export type SpeechGrasp = {
  /** 何の話か(3文以内)。 */
  summary: string;
  /** ranking=順位を付けて発表 / list=順位なしで項目を挙げる / compare=比べる / other=それ以外。 */
  format: "ranking" | "list" | "compare" | "other";
  /** ランキングの発表の順。lowToHigh=下位から順番 / highToLow=上位から順番 / unordered=順不同 / none=ランキングではない。 */
  order: "lowToHigh" | "highToLow" | "unordered" | "none";
  /** 挙げた項目(話した順)。rank は話の中の順位(言っていなければ発表の順から決まる順位。決まらなければ null)。 */
  items: { name: string; rank: number | null }[];
};

export const SPEECH_GRASP_PROMPT = `
添付した動画の音声(話している言葉)を、最初から最後まで聞いて、話の内容を把握してください。
これから、この動画を編集します(タイトル・ランキングの枠・字幕などを作ります)。作り始める前に、話の中身を一回つかむための読み取りです。
画面に写っている文字ではなく、話した言葉で答えてください。

- summary: 何の話か。話の流れが分かるように3文以内で。
- format: ranking=順位を付けて項目を発表していく / list=順位は付けずに項目を順に挙げていく(〇選・〇つの習慣など) / compare=2つ以上の物を比べる / other=それ以外。
- order: format が ranking の時の、順位の発表の順。
  lowToHigh=下位から順番に発表(例: 5位→4位→3位→2位→1位) / highToLow=上位から順番に発表(1位→2位→…) / unordered=順不同(順番どおりではない)。
  ranking 以外は none。ランキングは、基本的に下位から順番に発表されます。順位をはっきり言っていない時は、この基本と話の流れ(「最後に1位は」「まずは」など)から判断してください。
- items: 挙げた項目を、話した順に全部。name は項目名(全角8文字以内。話した言葉のまま、説明は入れない)。
  rank は、その項目の順位(ranking の時だけ)。話の中で順位を言っていればその順位。言っていなければ、order から決まる順位(下位から順番で5項目なら、1つ目が5位)。決まらなければ null。ranking 以外は null。
`.trim();

/** 作り始める前に、音声の内容を一回把握する(2026-12-22 MASAKIさん)。読み取れなければ null(今まで通り作る)。 */
export const graspSpeech = async (input: { absolutePath: string; mimeType: string }): Promise<SpeechGrasp | null> => {
  try {
    const part = await videoPart(client(), input.absolutePath, input.mimeType);
    const result = await askJson({
      model: STEP_MODEL,
      label: "音声の把握",
      parts: [part, { text: SPEECH_GRASP_PROMPT }],
      schema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          format: { type: Type.STRING, format: "enum", enum: ["ranking", "list", "compare", "other"] },
          order: { type: Type.STRING, format: "enum", enum: ["lowToHigh", "highToLow", "unordered", "none"] },
          items: {
            type: Type.ARRAY,
            items: { type: Type.OBJECT, properties: { name: { type: Type.STRING }, rank: { type: Type.INTEGER, nullable: true } }, required: ["name", "rank"] },
          },
        },
        required: ["summary", "format", "order", "items"],
      },
      parse: z.object({
        summary: z.string(),
        format: z.enum(["ranking", "list", "compare", "other"]),
        order: z.enum(["lowToHigh", "highToLow", "unordered", "none"]),
        items: z.array(z.object({ name: z.string(), rank: z.number().int().nullable().default(null) })).default([]),
      }),
    });
    return cleanSpeechGrasp(result);
  } catch (error) {
    console.warn("[editSteps] 音声の把握ができませんでした(今まで通り作ります)", error);
    return null;
  }
};

/** 答えを整える: ランキングでなければ順位と発表の順は無し。順位の数字は1以上。 */
export const cleanSpeechGrasp = (grasp: SpeechGrasp): SpeechGrasp => {
  const ranking = grasp.format === "ranking";
  return {
    summary: grasp.summary.trim(),
    format: grasp.format,
    order: ranking ? (grasp.order === "none" ? "unordered" : grasp.order) : "none",
    items: grasp.items
      .map((item) => ({ name: [...item.name.trim()].slice(0, 12).join(""), rank: ranking && item.rank !== null && item.rank >= 1 ? item.rank : null }))
      .filter((item) => item.name),
  };
};

const ORDER_NAME: Record<SpeechGrasp["order"], string> = {
  lowToHigh: "下位から順番に発表",
  highToLow: "上位から順番に発表",
  unordered: "順不同で発表",
  none: "",
};
const FORMAT_NAME: Record<SpeechGrasp["format"], string> = { ranking: "ランキング", list: "項目を順に挙げる", compare: "比べる", other: "その他" };

/** 先に把握した音声の内容を、工程の指示に別に足す一文(objects=タイトルと枠を決める時 / frames=枠に項目を入れる時)。 */
export const speechGraspNote = (grasp: SpeechGrasp, use: "objects" | "frames"): string => {
  const items = grasp.items.map((item, i) => `${i + 1}. ${item.name}${item.rank !== null ? `(${item.rank}位)` : ""}`).join("\n");
  const head = `【先に把握した音声の内容】作り始める前に、この動画の音声を一回聞いて把握した物です。
話の内容: ${grasp.summary}
形式: ${FORMAT_NAME[grasp.format]}${grasp.format === "ranking" ? `(${ORDER_NAME[grasp.order]})` : ""}${items ? `\n挙げた項目(話した順):\n${items}` : ""}`;
  if (use === "objects")
    return `${head}
タイトル・サブタイトルの文言と、枠・カードの数は、この内容に合わせてください(項目を挙げる動画の枠の数は、挙げた項目の数)。`;
  return `${head}
枠に入れる番号は、上の順位にしてください(順位を言っていない項目も、発表の順から決まる上の順位にする。上の指示の「順位を言っていない時だけ、挙げた順に1から」より、こちらを優先します)。順位が書いていない項目だけ、上の指示どおりに決めてください。`;
};

export const decideObjects = async (input: {
  absolutePath: string;
  mimeType: string;
  references?: StyleReferenceFile[];
  /** 図を描く箱の縦の大きさ(横は1000)。図を置ける所が無ければ null。 */
  figureViewBoxHeight: number | null;
  /** 見た目の手本の型がある時: タイトルの行数・言い回しの形と、手本の出し方(見た目と置き方は型どおりにするので、AIには文言と数だけを考えてもらう)。 */
  template?: TemplateObjectsInput;
  /** 完成動画とクセ帳を付けるか(2026-12-04: 型が無い時だけ付ける。型がある時は手本からの情報だけで決める)。省くと付ける。 */
  withExamples?: boolean;
  /** 作り始める前に把握した音声の内容(2026-12-22 MASAKIさん。graspSpeech)。 */
  speechGrasp?: SpeechGrasp | null;
  /** 手本に、冒頭に中心へ出すタイトルがあるか(型の title.intro)。 */
  openingTitle?: boolean;
}): Promise<{
  title: string;
  layout: ObjectLayout;
  frameCount: number;
  look: ObjectLook;
  figure: { idea: string; base: FigureLayer } | null;
  /** 最後の一言(型に最後の一言がある時だけ。無ければ空)。 */
  cta: string;
  reason: string;
}> => {
  const part = await videoPart(client(), input.absolutePath, input.mimeType);
  const examples = input.withExamples === false ? [] : await exampleParts(input.absolutePath, input.mimeType);
  const guide = input.withExamples === false ? [] : await stepGuidePart();
  const references = await referenceParts(input.references);
  const result = await askJson({
    model: STEP_MODEL,
    label: "タイトルと枠",
    parts: [
      { text: RGB_RULE },
      ...examples,
      ...guide,
      ...references,
      { text: "【ここから、今回編集する動画】" },
      part,
      { text: OBJECTS_PROMPT(input.figureViewBoxHeight, references.length > 0) },
      ...(input.template ? [{ text: TEMPLATE_OBJECTS_NOTE(input.template) }] : []),
      // 2026-12-22 MASAKIさん: 上の指示文は変えず、タイトル・サブタイトルの定義と、先に把握した音声の内容を別に足す
      { text: TITLE_DEFINITION_NOTE(Boolean(input.openingTitle)) },
      ...(input.speechGrasp ? [{ text: speechGraspNote(input.speechGrasp, "objects") }] : []),
    ],
    schema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        titleLook: {
          type: Type.OBJECT,
          properties: {
            fontFamily: { type: Type.STRING, format: "enum", enum: FONT_VALUES },
            textColor: colorSchema,
            strokeColor: nullableColorSchema,
            bandColor: nullableColorSchema,
            animation: { type: Type.STRING, format: "enum", enum: ANIMATION_VALUES },
          },
          required: ["fontFamily", "textColor", "strokeColor", "bandColor", "animation"],
        },
        layout: { type: Type.STRING, format: "enum", enum: ["ranking", "compare", "figure", "none"] },
        frameCount: { type: Type.INTEGER },
        frameLook: {
          type: Type.OBJECT,
          properties: {
            borderColor: colorSchema,
            borderWidthPx: { type: Type.NUMBER },
            fillColor: nullableColorSchema,
            cornerRadiusPx: { type: Type.NUMBER },
            numberColor: colorSchema,
            animation: { type: Type.STRING, format: "enum", enum: ANIMATION_VALUES },
          },
          required: ["borderColor", "borderWidthPx", "fillColor", "cornerRadiusPx", "numberColor", "animation"],
        },
        figure: {
          type: Type.OBJECT,
          properties: { idea: { type: Type.STRING }, svg: { type: Type.STRING }, texts: figureTextsSchema },
          required: ["idea", "svg", "texts"],
        },
        cta: { type: Type.STRING },
        reason: { type: Type.STRING },
      },
      required: ["title", "titleLook", "layout", "frameCount", "frameLook", "figure", "cta", "reason"],
    },
    parse: z.object({
      title: z.string(),
      titleLook: z.object({
        fontFamily: z.enum(FONT_VALUES),
        textColor: color,
        strokeColor: nullableColor,
        bandColor: nullableColor,
        animation: z.enum(ANIMATION_VALUES),
      }),
      layout: z.enum(["ranking", "compare", "figure", "none"]),
      frameCount: z.number().int(),
      frameLook: z.object({
        borderColor: color,
        borderWidthPx: z.number(),
        fillColor: nullableColor,
        cornerRadiusPx: z.number(),
        numberColor: color,
        animation: z.enum(ANIMATION_VALUES),
      }),
      figure: z.object({ idea: z.string(), svg: z.string(), texts: figureTextsParse }).nullable().default(null),
      cta: z.string().default(""),
      reason: z.string(),
    }),
  });
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  const base = result.figure ? cleanFigureLayer(result.figure) : null;
  // 図を選んでも、置く所が無い・何も描かれていない時は、図は置かない
  const figure =
    result.layout === "figure" && input.figureViewBoxHeight !== null && base && (base.svg || base.texts.length > 0)
      ? { idea: result.figure?.idea.trim() ?? "", base }
      : null;
  const layout: ObjectLayout =
    result.layout === "figure" ? (figure ? "figure" : "none") : result.layout === "ranking" && result.frameCount < 2 ? "none" : result.layout;
  return {
    title: limitTitle(result.title, input.template ? TEMPLATE_TITLE_MAX_CHARS : TITLE_MAX_CHARS),
    layout,
    // 比べるカードの数: 型がある時は比べている物の数(2〜4)。型が無い時は今まで通り2枚
    frameCount: layout === "ranking" ? clamp(result.frameCount, 2, 10) : layout === "compare" ? (input.template ? clamp(result.frameCount, 2, 4) : 2) : 0,
    figure,
    cta: input.template?.hasCta ? [...result.cta.trim()].slice(0, 30).join("") : "",
    look: {
      title: result.titleLook,
      frame: {
        ...result.frameLook,
        borderWidthPx: clamp(Math.round(result.frameLook.borderWidthPx), 2, 12),
        cornerRadiusPx: clamp(Math.round(result.frameLook.cornerRadiusPx), 0, 40),
      },
    },
    reason: result.reason,
  };
};

/** 工程8で画面に置いた物(工程10で、中身を話に合わせて入れていくため)。 */
export type PlacedObjects =
  | {
      kind: "frames";
      layout: "ranking" | "compare";
      frameCount: number;
      topicHeading?: boolean;
      /** 比べるカードの中身(型がある時)。text の時だけ、話題ごとの中身の文字を入れる。無ければ今まで通り(text)。 */
      cardContent?: "image" | "text" | "none";
      /** 話題ごとの絵を、その話題が入る方のカードにためていく(型がその形の時)。 */
      pile?: boolean;
      /** 選ばれた方に丸を付ける(型にある時)。 */
      marker?: boolean;
      /** 画面の上に出しているタイトルの文字(カードの並びをタイトルの順に合わせるため)。 */
      title?: string;
      /** カードが左右ではなく上下に積んだ箱(看護師の手本)。tags は手本の札の言葉(上から)。 */
      stacked?: { tags: string[] };
    }
  | { kind: "figure"; idea: string; viewBoxHeight: number; base: FigureLayer }
  | { kind: "none" };

/** 比べるカードで、今の話題の見出しを入れる番号(template.ts の TOPIC_FRAME と同じ)。 */
const COMPARE_TOPIC_FRAME = 9;

const objectsSection = (objects: PlacedObjects): string => {
  if (objects.kind === "frames" && objects.layout === "compare" && objects.stacked) {
    const n = objects.frameCount;
    return `
画面の中ほどに、箱が${n}つ上下に積まれています(上から1〜${n})。それぞれの箱の左上には札(短い言葉)が付き、箱の中には話題ごとの言葉が入れ替わって出ます。
手本の札は上から${tagList(objects.stacked.tags)}で、1つの話題(言葉・物)の、${n}つの言い方・見方を上下に並べていました。
- まず箱ごとに札を答えてください(frame: 箱の番号、index: 1(札は動画の始めから出ます)、label: 札の言葉を全角6文字以内で)。
  札は、今回の話の中身で上下に並べる物の種類にする(例: 略語の話なら「略語」「意味」)。手本の札の言葉がそのまま合う時だけ、手本の言葉にする。
- 続けて話題ごとに、箱ごとの言葉を答えてください(frame: 箱の番号、index: その言葉を言う字幕の番号、label: その言葉だけを全角8文字以内で)。
  上の箱と下の箱は、同じ話題の言葉にする。話の中で言っていない言葉は入れない。
  ある箱の言葉を話の中で言っていない話題(例: 略語だけ言って「分かる方は」と見ている人に問いかけて終わる話題)は、その箱は答えない(空のまま出します)。問いかけや案内の言葉を箱に入れない。${
      objects.topicHeading
        ? `
また、画面の上には今が何番目の話題かの番号が出ます。話題が変わるごとに、
- frame: ${COMPARE_TOPIC_FRAME}(番号)
- index: その話題を話し始める字幕の番号
- label: 話題の名前を全角8文字以内で(番号の文字はこちらで手本の形にします)
も frameItems に答えてください。`
        : ""
    }
正解の印(丸)は付けません。figureItems は空の配列で答えてください。`;
  }
  if (objects.kind === "frames" && objects.layout === "compare") {
    const n = objects.frameCount;
    const sides = n === 2 ? "左(1)・右(2)" : `左から1〜${n}`;
    const withContents = (objects.cardContent ?? "text") === "text";
    return `
画面の下には、比べる物を入れるカードが${n}枚、${sides}に並んでいます。比べる物それぞれについて、
- frame: 入れるカード(1〜${n})。${objects.title ? `タイトル「${objects.title}」に比べる物の名前が出ている時は、タイトルに出てくる順に1から(タイトルと左右をそろえる)。出ていなければ` : ""}話に出てくる順に1から。
- index: その物の名前が初めて出てくる字幕の番号(上の一覧の番号)。
- label: カードに入れる短い言葉。比べる物の名前を、そのまま全角8文字以内で。
を frameItems で答えてください。${
      withContents
        ? `
話が進んで、比べる中身(費用・期間・方法など)を話題ごとに言う時は、同じカードに続けて答えてください
(index: その物のその中身を言う字幕の番号、label: その中身だけを全角8文字以内で。例「約100万円」)。
カードの上の行には名前が残り、下の行の中身が話題ごとに入れ替わります。言っていない中身は入れない。`
        : objects.pile
          ? `
この手本は、話題(症状・人・物など、分けていく物)が1つ終わるごとに、その話題の小さな絵を、入る方のカードに足していきます。
カードの名前(そのカードの1つ目の答え)は、話題の名前ではなく、分け先の名前です。画面の上のタイトルに分け先の言葉があれば、その言葉にします。
話題ごとに、話の中でどちらのカードに分けたかを読み取り、名前に続けて同じカードに答えてください
(frame: 入る方のカード、index: どちらに入るかを言う字幕の番号、label: 話題の名前を全角8文字以内で。見出しの label と同じ言葉にする)。
話していない話題は入れない。1つの話題は、どちらか1枚のカードにだけ入れる。どちらとも言い切っていない時は、話の内容(急ぐかどうか等)に近い方に入れる。`
        : `
カードには名前と、その物の絵だけを出します(手本どおり)。話題ごとの中身は答えない(名前だけを答える)。`
    }${
      objects.topicHeading
        ? `
また、カードの上には「今どの話題か」の見出しが出ます。話題(費用・期間・痛みなど)が変わるごとに、
- frame: ${COMPARE_TOPIC_FRAME}(見出し)
- index: その話題を話し始める字幕の番号
- label: 話題の名前を全角8文字以内で(例「費用」「治療期間」)
も frameItems に答えてください。`
        : ""
    }${
      objects.marker
        ? `
話題ごとに「この話題ではこちらが良い・勝ち」と言い切った所では、選ばれた方のカードに丸が出ます。その所ごとに、
- frame: 選ばれた方のカードの番号(1〜${n})
- index: 選ばれた方の名前を言い切る字幕の番号(その字幕を出している間だけ丸が出る。この字幕は強調テロップにも選ぶ)
を marks で答えてください。どちらとも言っていない話題・「同じくらい」の話題には付けない。`
        : ""
    }
figureItems は空の配列で答えてください。`;
  }
  if (objects.kind === "frames") {
    return `
画面の左には、項目を順に埋めていく枠が${objects.frameCount}個、上から1〜${objects.frameCount}の番号付きで並んでいます。挙げていく項目ごとに、
- frame: 入れる枠の番号(1〜${objects.frameCount})。話の中でその項目の順位を言っている時(「〇〇は2位です」「5位にしますか」「圧倒的1位」など。項目を挙げた後で言う時も)は、発表した順ではなく、その順位と同じ番号の枠に入れる(2位なら2)。順位は、項目の話の締めに言うことも多いので、その項目名が出てから次の項目名が出るまでの間に言った順位を、その項目の順位にする(1つの字幕に「3位 バニーティース」のように前の項目の順位と次の項目名が並ぶ時、その「3位」は前の項目の順位)。順位を言っていない時だけ、挙げた順に1から。
- index: その項目を言い始める字幕の番号(上の一覧の番号)。項目名が出てくる字幕。
- label: 枠に入れる短い言葉。項目名を、そのまま全角8文字以内で(説明や答えは入れない)。
を frameItems で答えてください。項目が枠より少なければ、ある分だけ答える。figureItems は空の配列で答えてください。`;
  }
  if (objects.kind === "figure") {
    return `
画面には、前の工程で描いた図(横1000 × 縦${objects.viewBoxHeight} の座標)の土台が、最初の部品と一緒に出ます。
図の中身: ${objects.idea}
土台の絵(SVG): ${objects.base.svg || "(なし)"}
土台の文字: ${JSON.stringify(objects.base.texts)}

話に合わせて図に足していく部品を、話す順に figureItems で答えてください(2〜12個)。部品ごとに、
- index: その部品を出し始める字幕の番号(上の一覧の番号)。その中身(数字・点数・答えなど)を言う字幕。
- label: 何を足すかの短い説明(確認用。全角20文字以内)。
- svg・texts: 足す絵と文字。土台と同じ座標で、土台に重ねて描く。前に出した部品は消えずに残るので、足す分だけ書く。
  ただし、前の文字と同じ位置に新しい文字を置くと、前の文字はその時に消える(採点表で次の物の点数に変わる時は、同じ枠の同じ位置に新しい点数を書けばよい。白い四角などで隠さなくてよい)。
${FIGURE_DRAWING_RULES}
   - 言っていない数字・項目は入れない。円グラフの切れは、土台の円と同じ中心・半径で、言った割合どおりの角度で描く。
frameItems は空の配列で答えてください。`;
  }
  return `
この動画には中身を入れていく枠や図が無いので、frameItems・figureItems は空の配列で答えてください。`;
};

/** 比べるカード1枚に入れる物の上限(名前と、話題ごとの中身)。 */
const MAX_COMPARE_CARD_ITEMS = 8;

/** 工程10の指示文。 */
export const EMPHASIS_PROMPT = (
  captions: string[],
  objectColorsLine = "",
  objects: PlacedObjects = { kind: "none" },
  hasReferences = false,
  /** 手本のふつうの字幕が板(四角い帯)の上の字か。その時は、項目名・用語とその答えを板の中に残す(2026-12-13)。 */
  plateCaptions = false
) => `
次は、ショート動画の字幕を順に並べたものです(番号: 字幕)。
${captions.map((caption, index) => `${index + 1}: ${caption.replace(/\n/g, "")}`).join("\n")}

この中から、強調テロップ(基本の字幕とは違う、目立つ見た目の字幕)にしたい字幕を選んでください。
${plateCaptions
  ? `- この動画のふつうの字幕は、板(四角い帯)の中に出します。項目を順に挙げていく動画では、項目名(用語など、挙げていく物の名前)と、
  その説明・答えは、どちらも板の中に出すので選ばない。選ぶのは、それ以外の、判定・感想・驚きなどの一言だけ。無ければ1つも選ばない(picksは空)。
- 板の中に残した項目名の字幕の番号を、1つ目から最後まで全部、plateItems に答える(説明・答えだけの字幕は入れない)。`
  : `- ランキングや「〇選」のように項目を順に挙げていく動画では、項目名(順位・用語・商品名など、挙げていく物の名前)の
  字幕を、1つ目から最後まで全部選ぶ。項目の説明・答えの字幕は選ばない。`}
- それ以外の動画では、見ている人に一番残したい言葉が入った字幕(答え・数字・結論・本音やオチの一言)を、数は決めずに、中身で選ぶ(手本の割合には合わせない。強調するべき言葉が多ければ多く、少なければ少なくてよい)。
- 説明・つなぎ・前置き・締めのあいさつの字幕は選ばない。
- 効果を言い切る言葉(「絶対治る」「痛くない」など)を含む字幕は選ばない。

あわせて、字幕の見た目を、${hasReferences
  ? "見た目の手本と同じにしてください(手本の基本の字幕・強調した字幕と同じ書体・色・縁取り・帯)。選ぶ字幕(中身)は、今回の動画で話している内容から選んでください"
  : "手本とクセ帳の編集チームの物に近づけて決めてください"}。
- baseLook: 基本テロップ(強調しない字幕)の見た目。fontFamily(書体)・style(outline=縁取り文字 / pill=色付きの帯の上に白い文字)・
  accentColor(outlineなら縁取りの色、pillなら帯の色)。
- emphasisLook: 強調テロップの見た目。fontFamily(書体)・textColor(文字の色)・bandColor(文字の後ろに敷く帯の色。敷かないならnull)。
- 書体は次から選ぶ: ${FONT_HINTS}
- 色は #RRGGBB で書く。${hasReferences
  ? "色の数・書体の数は、見た目の手本どおりでよい。"
  : "動画全体の色は、白・黒を除いて3色以内にする(チェック項目。白・黒は数えない)。書体は基本と強調で2つまで(チェック項目)。"}
- 強調テロップは、基本テロップと見て違いが分かる見た目にする(基本と同じ色・同じ書体にしない。灰色など、目立たない色にしない)。
${objectColorsLine}
${objectsSection(objects)}

選んだ字幕の番号(picks)と、それぞれを選んだ理由(reasons。picksと同じ順)、見た目をそう決めた理由(lookReason)を答えてください。
`.trim();

/** 10. 強調テロップにする字幕を選ぶ(0始まりの番号で返す)。 */
/** 工程10で決める字幕の見た目。 */
export type CaptionLook = {
  base: { fontFamily: CaptionFontFamily; style: "outline" | "pill"; accentColor: string };
  emphasis: { fontFamily: CaptionFontFamily; textColor: string; bandColor: string | null };
};

/** 枠の動画で、挙げていく項目そのものが悪い物の時の、ネガティブ/ポジティブの決め方(2026-12-21。指示文の後ろに別に足す)。 */
export const ITEM_TONE_NOTE =
  "【挙げていく項目のネガティブ/ポジティブ】挙げていく項目そのものが、避けたい物・悪い物(NG習慣・要注意な言葉・危ない症状など)の時は、その項目名の字幕はネガティブにしてください。";

export const pickEmphasis = async (input: {
  absolutePath: string;
  mimeType: string;
  captions: string[];
  /** 工程8で使った色(タイトル・枠。白・黒は除く)。字幕の色と合わせて3色以内にするため。 */
  objectColors?: string[];
  /** 工程8で画面に置いた物(枠・カード・図)。 */
  objects: PlacedObjects;
  references?: StyleReferenceFile[];
  /** 見た目の手本の型の、強調した字幕の見た目の種類(役割)。2つ以上ある時は、選んだ字幕ごとにどれを使うかも決めてもらう。 */
  emphasisRoles?: string[];
  /** 完成動画とクセ帳を付けるか(2026-12-04: 型が無い時だけ付ける)。省くと付ける。 */
  withExamples?: boolean;
  /** 強調の見た目を選ぶ、ツールの文字スタイルの一覧(2026-12-04。あれば emphasisRoles の代わりに、この中から番号で選ばせる)。 */
  textStyles?: { id: string; label: string; tone?: "positive" | "negative" }[];
  /** 手本のふつうの字幕が板の上の字か(項目名・用語は板の中に残す)。 */
  plateCaptions?: boolean;
  /** カメラマン・司会進行が話した字幕の番号(0始まり)。強調にしない(2026-12-15 内藤さん)。 */
  staffIndexes?: number[];
  /** 作り始める前に把握した音声の内容(2026-12-22 MASAKIさん。graspSpeech)。枠に入れる順位に使う。 */
  speechGrasp?: SpeechGrasp | null;
}): Promise<{
  /** style は emphasisRoles の番号(0始まり。種類が1つ以下なら0)。 */
  picks: { index: number; reason: string; style: number; tone: "positive" | "negative" }[];
  look: CaptionLook;
  lookReason: string;
  /** 枠に入れる項目(index は0始まりの字幕の番号)。 */
  frameItems: { frame: number; index: number; label: string }[];
  /** 図に足す部品(index は0始まりの字幕の番号)。 */
  figureItems: (FigureLayer & { index: number; label: string })[];
  /** 比べるカードで、選ばれた方に丸を付ける所(index は0始まりの字幕の番号)。 */
  marks: { frame: number; index: number }[];
  /** 板の中に残した項目名(0始まりの字幕の番号)。出た時に、次の項目の音を鳴らす。 */
  plateItems: number[];
}> => {
  const { captions } = input;
  setLocalContext("強調テロップ", captions);
  const examples = input.withExamples === false ? [] : await exampleParts(input.absolutePath, input.mimeType);
  const guide = input.withExamples === false ? [] : await stepGuidePart();
  const references = await referenceParts(input.references);
  const colorsLine = input.objectColors?.length && references.length === 0
    ? `- タイトル・枠・図ですでに白・黒のほかに ${input.objectColors.join("・")} を使っているので、字幕(と図に足す部品)もこの色(か白・黒)から選ぶと3色以内に収まる。`
    : "";
  const textStyles = input.textStyles ?? [];
  // 2026-12-15 内藤さん: 文字スタイルにポジティブ/ネガティブの分けがある時は、字幕ごとにどちらかも答えてもらい、その側のスタイルから選ぶ
  const toned = textStyles.some((style) => style.tone === "negative");
  const staff = new Set(input.staffIndexes ?? []);
  const staffNote =
    staff.size > 0
      ? `\n\n【カメラマン・司会進行の字幕】次の番号の字幕は、画面の演者ではなく、カメラマンか司会進行が話した字幕です。強調テロップには選ばないでください(ふつうの字幕のまま出します): ${[...staff].map((index) => index + 1).join("・")}`
      : "";
  const roles = textStyles.length > 0 ? textStyles.map((style) => style.label) : (input.emphasisRoles ?? []);
  const rolesNote = textStyles.length > 0
    ? `\n\n【強調テロップの見た目は、ツールの文字スタイル${textStyles.length}個から選びます】選んだ字幕ごとに、字幕の文言・意味に合う文字スタイルを styles(picksと同じ順。番号)で答えてください(色の意味が文の意味と逆にならない物。良い話・結論・驚き・注意などで使い分ける。色は意味で決める: 用語・数字・結論は赤(赤い字か赤い縁)、問いへの答えは青(青い字か青い縁)、本音・事実は白い明朝体に黒い縁。2つの物を比べる動画で、片方の物についての言葉(その物の金額など)は、1つ目に比べる物(カードの1枚目・タイトルで先に出る物)は青、2つ目は赤にする)。baseLook・emphasisLook は今までどおり答えてください(強調の見た目には、選んだ文字スタイルを使います)。${textStyles.some((style) => style.label.startsWith("【よく使う】")) ? "\n【よく使う】の印が付いた物は、この編集チームがよく使う文字スタイルです。まず【よく使う】の中から選び、字幕の意味に合う物が無い時だけ、ほかの物から選んでください。" : ""}${toned ? `\n【ネガティブとポジティブ】選んだ字幕ごとに、言葉の意味がネガティブかポジティブかを tones(picksと同じ順。"negative" か "positive")で答えてください。\n- ネガティブ: 悪い結果・痛み・症状の悪化・怖さ・不安・デメリット・放置すると悪くなる話。\n- ポジティブ: それ以外の全部(用語・数字・結論・答え・良い所・安さ・改善。本音・ツッコミもポジティブ)。\nネガティブの字幕は【ネガティブ用】の印が付いた文字スタイルから、ポジティブの字幕は【ネガティブ用】の印が無い文字スタイルから選んでください(上の色の決め方より、この分け方を優先します)。` : ""}\n${textStyles
        .map((style, index) => `${index + 1}: ${style.label}`)
        .join("\n")}`
    : roles.length >= 2
      ? `\n\n【強調テロップの見た目は、見た目の手本どおり${roles.length}種類あります】選んだ字幕ごとに、どの見た目にするかを styles(picksと同じ順。番号)で答えてください。\n${roles
          .map((role, index) => `${index + 1}: ${role}`)
          .join("\n")}\n【色の意味】は、上司の完成動画16本でその色を何に使っていたかです。字幕の文の意味が【色の意味】に合う種類を選んでください(役目の名前と食い違う時は【色の意味】を優先。悪い話に赤・良い結論に紫のような、意味と逆の色は使わない)。迷ったら1。`
      : "";
  const result = await askJson({
    model: STEP_MODEL,
    label: "強調テロップ",
    parts: [
      { text: RGB_RULE },
      ...examples,
      ...guide,
      ...references,
      { text: "【ここから、今回編集する動画】" },
      { text: EMPHASIS_PROMPT(captions, colorsLine, input.objects, references.length > 0, input.plateCaptions) + rolesNote + staffNote },
      // 2026-12-21 鈴木さん「強調もマイナスもない」(NG習慣の項目名が全部ポジティブになった): 上の指示文は変えず、枠の動画でネガティブを決める時だけ足す
      ...(toned && input.objects.kind === "frames" && input.objects.layout === "ranking" ? [{ text: ITEM_TONE_NOTE }] : []),
      // 2026-12-22 MASAKIさん: 先に把握した音声の内容(ランキングの発表の順)を、枠に項目を入れる時に別に足す
      ...(input.speechGrasp && input.objects.kind === "frames" && input.objects.layout === "ranking" ? [{ text: speechGraspNote(input.speechGrasp, "frames") }] : []),
    ],
    schema: {
      type: Type.OBJECT,
      properties: {
        picks: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        reasons: { type: Type.ARRAY, items: { type: Type.STRING } },
        ...(input.plateCaptions ? { plateItems: { type: Type.ARRAY, items: { type: Type.INTEGER } } } : {}),
        styles: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        ...(toned ? { tones: { type: Type.ARRAY, items: { type: Type.STRING, enum: ["positive", "negative"] } } } : {}),
        accents: {
          type: Type.ARRAY,
          items: { type: Type.OBJECT, properties: { index: { type: Type.INTEGER }, word: { type: Type.STRING } }, required: ["index", "word"] },
        },
        marks: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: { frame: { type: Type.INTEGER }, index: { type: Type.INTEGER } },
            required: ["frame", "index"],
          },
        },
        baseLook: {
          type: Type.OBJECT,
          properties: {
            fontFamily: { type: Type.STRING, format: "enum", enum: FONT_VALUES },
            style: { type: Type.STRING, format: "enum", enum: ["outline", "pill"] },
            accentColor: colorSchema,
          },
          required: ["fontFamily", "style", "accentColor"],
        },
        emphasisLook: {
          type: Type.OBJECT,
          properties: {
            fontFamily: { type: Type.STRING, format: "enum", enum: FONT_VALUES },
            textColor: colorSchema,
            bandColor: nullableColorSchema,
          },
          required: ["fontFamily", "textColor", "bandColor"],
        },
        lookReason: { type: Type.STRING },
        frameItems: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: { frame: { type: Type.INTEGER }, index: { type: Type.INTEGER }, label: { type: Type.STRING } },
            required: ["frame", "index", "label"],
          },
        },
        figureItems: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: { index: { type: Type.INTEGER }, label: { type: Type.STRING }, svg: { type: Type.STRING }, texts: figureTextsSchema },
            required: ["index", "label", "svg", "texts"],
          },
        },
      },
      required: ["picks", "reasons", "styles", ...(toned ? ["tones"] : []), "marks", "baseLook", "emphasisLook", "lookReason", "frameItems", "figureItems", ...(input.plateCaptions ? ["plateItems"] : [])],
    },
    parse: z.object({
      picks: z.array(z.number().int()),
      plateItems: z.array(z.number().int()).default([]),
      reasons: z.array(z.string()),
      styles: z.array(z.number().int()).default([]),
      tones: z.array(z.string()).default([]),
      accents: z.array(z.object({ index: z.number().int(), word: z.string() })).default([]),
      marks: z.array(z.object({ frame: z.number().int(), index: z.number().int() })).default([]),
      baseLook: z.object({ fontFamily: z.enum(FONT_VALUES), style: z.enum(["outline", "pill"]), accentColor: color }),
      emphasisLook: z.object({ fontFamily: z.enum(FONT_VALUES), textColor: color, bandColor: nullableColor }),
      lookReason: z.string(),
      frameItems: z.array(z.object({ frame: z.number().int(), index: z.number().int(), label: z.string() })).default([]),
      figureItems: z
        .array(z.object({ index: z.number().int(), label: z.string(), svg: z.string(), texts: figureTextsParse }))
        .default([]),
    }),
  });
  // 意味の側と違う側のスタイルを選んでいた時は、その側のスタイルを順に使う(ポジティブはよく使う物から)
  const sideCounts = { positive: 0, negative: 0 };
  const toneStyle = (tone: "positive" | "negative"): number => {
    const candidates = textStyles.map((style, i) => ({ style, i })).filter(({ style }) => style.tone === tone);
    const pick = candidates[sideCounts[tone]++ % Math.max(1, candidates.length)];
    return pick?.i ?? 0;
  };
  const seen = new Set<number>();
  const picks = result.picks.flatMap((pick, i) => {
    const index = pick - 1;
    // カメラマン・司会進行の字幕は、選ばれていても強調にしない
    if (index < 0 || index >= captions.length || seen.has(index) || staff.has(index)) return [];
    seen.add(index);
    const chosen = (result.styles[i] ?? 1) - 1;
    const style = chosen >= 0 && chosen < roles.length ? chosen : 0;
    if (!toned) return [{ index, reason: result.reasons[i] ?? "", style, tone: "positive" as const }];
    // 答えが無い時は、選んだスタイルの側にする
    const answered = result.tones[i];
    const tone: "positive" | "negative" = answered === "negative" || answered === "positive" ? answered : (textStyles[style]?.tone ?? "positive");
    return [{ index, reason: result.reasons[i] ?? "", style: textStyles[style]?.tone === tone ? style : toneStyle(tone), tone }];
  });
  // 枠に入れる項目: 番号が範囲外・同じ枠に2つ目・字幕の番号が範囲外の物は外す。長すぎる言葉は8文字で切る。
  // 比べるカードは、名前の後に話題ごとの中身を続けて入れるので、同じカードに何個か入れてよい(同じ字幕の2つ目は外す)
  const frameCount = input.objects.kind === "frames" ? input.objects.frameCount : 0;
  const isCompare = input.objects.kind === "frames" && input.objects.layout === "compare";
  // 比べるカードの見出し(今の話題)は、カードの番号と別の番号で入れる
  const topicAllowed = isCompare && input.objects.kind === "frames" && Boolean(input.objects.topicHeading);
  // カードに名前だけを出す型では、話題ごとの中身は入れない(同じカードの2つ目からは外す)
  const namesOnly = isCompare && input.objects.kind === "frames" && input.objects.cardContent !== undefined && input.objects.cardContent !== "text" && !input.objects.pile;
  const used = new Set<string>();
  const perFrame = new Map<number, number>();
  const frameItems = result.frameItems.flatMap((item) => {
    const index = item.index - 1;
    const label = [...item.label.replace(/\s+/g, "")].slice(0, 8).join("");
    // 上下に積んだ箱は、札(箱の1つ目)と1つ目の話題の言葉が同じ字幕の番号になってもよい
    const stackedName = isCompare && input.objects.kind === "frames" && Boolean(input.objects.stacked) && !perFrame.get(item.frame);
    const usedKey = isCompare ? `${item.frame}:${index}${stackedName ? ":札" : ""}` : String(item.frame);
    const isTopic = topicAllowed && item.frame === COMPARE_TOPIC_FRAME;
    if (!isTopic && (item.frame < 1 || item.frame > frameCount)) return [];
    if (used.has(usedKey)) return [];
    const perFrameLimit = isTopic ? MAX_COMPARE_CARD_ITEMS : isCompare ? (namesOnly ? 1 : MAX_COMPARE_CARD_ITEMS) : 1;
    if ((perFrame.get(item.frame) ?? 0) >= perFrameLimit) return [];
    if (index < 0 || index >= captions.length || !label) return [];
    used.add(usedKey);
    perFrame.set(item.frame, (perFrame.get(item.frame) ?? 0) + 1);
    return [{ frame: item.frame, index, label }];
  });
  // 図に足す部品: 図が無い時・字幕の番号が範囲外の時・何も描いていない時は外す
  const figureItems =
    input.objects.kind !== "figure"
      ? []
      : result.figureItems.slice(0, 12).flatMap((item) => {
          const index = item.index - 1;
          const layer = cleanFigureLayer(item);
          if (index < 0 || index >= captions.length || (!layer.svg && layer.texts.length === 0)) return [];
          return [{ ...layer, index, label: item.label.trim().slice(0, 30) }];
        });
  // 丸: 丸を付ける型の時だけ。カード・字幕の番号が範囲外の物は外す
  const marks =
    isCompare && input.objects.kind === "frames" && input.objects.marker
      ? result.marks.flatMap((mark) => {
          const index = mark.index - 1;
          if (mark.frame < 1 || mark.frame > frameCount || index < 0 || index >= captions.length) return [];
          return [{ frame: mark.frame, index }];
        })
      : [];
  const plateItems = input.plateCaptions ? [...new Set(result.plateItems.map((item) => item - 1))].filter((index) => index >= 0 && index < captions.length && !seen.has(index)) : [];
  return { picks, look: { base: result.baseLook, emphasis: result.emphasisLook }, lookReason: result.lookReason, frameItems, figureItems, marks, plateItems };
};

/** 画像の棚から、項目に合う画像を選ばせる指示文。 */
export const LIBRARY_PICK_PROMPT = (items: string[], library: { name: string; description: string }[]) => `
ショート動画のランキングの枠・比べるカードに、項目の絵を入れます。次の画像の棚から、それぞれの項目に一番合う画像を選んでください。
【項目】
${items.map((item, index) => `${index + 1}: ${item}`).join("\n")}
【画像の棚】(番号: 名前 - 何が描いてあるか)
${library.map((image, index) => `${index + 1}: ${image.name} - ${image.description}`).join("\n")}

- その項目そのものが描いてある画像を選ぶ(症状なら、その症状の口元の絵。国・地域なら、その国旗)。
- 同じ画像を2つの項目に使わない。合う画像が無い項目は 0 にする(違う物を無理に選ばない)。
項目の順に、選んだ画像の番号(picks)を答えてください。
`.trim();

/** 10. 枠・カードに入れる項目ごとに、画像の棚から合う画像を選ぶ(合う物が無ければ null)。 */
export const pickLibraryImages = async (
  items: string[],
  library: { name: string; description: string }[]
): Promise<(number | null)[]> => {
  if (items.length === 0 || library.length === 0) return [];
  setLocalContext("枠に入れる画像", { items, library });
  const result = await askJson({
    model: STEP_MODEL,
    label: "枠に入れる画像",
    parts: [{ text: LIBRARY_PICK_PROMPT(items, library) }],
    schema: { type: Type.OBJECT, properties: { picks: { type: Type.ARRAY, items: { type: Type.INTEGER } } }, required: ["picks"] },
    parse: z.object({ picks: z.array(z.number().int()) }),
  });
  const used = new Set<number>();
  return items.map((_, i) => {
    const pick = (result.picks[i] ?? 0) - 1;
    if (pick < 0 || pick >= library.length || used.has(pick)) return null;
    used.add(pick);
    return pick;
  });
};

/** 工程12(チェック)の誤字・脱字の確認の指示文。 */
export const PROOFREAD_PROMPT = (texts: { kind: "字幕" | "タイトル・枠の文字"; text: string }[]) => `
添付した動画の音声と、次の画面に出す文字を見比べて、誤字・脱字を探してください(番号: [種類] 文字)。
${texts.map((item, index) => `${index + 1}: [${item.kind}] ${item.text.replace(/\n/g, "")}`).join("\n")}

- [字幕]は話した言葉の書き起こし。聞き間違い(話している言葉と違う)・漢字の間違い・送り仮名の間違い・抜けている字・余計な字を探す。
  字幕は話した言葉を短くしてよいので、言い回しが違うだけ・言葉を省いているだけの物は誤りにしない。
- [タイトル・枠の文字]は話をまとめた言葉なので、話した言葉と違っていてよい。漢字・送り仮名の間違い、抜けている字・余計な字だけを探す。
- 専門用語・略語(DM・IVなど)は、話している言葉のとおりなら誤りにしない。
- 見つからなければ空の配列で答える。

誤りごとに、文字の番号(index)、誤りの部分(wrong)、正しい書き方(correct)、理由(reason)を書いてください。
`.trim();

/** 12. 画面に出す文字の誤字・脱字の候補を探す。 */
export const proofreadTexts = async (input: {
  absolutePath: string;
  mimeType: string;
  texts: { kind: "字幕" | "タイトル・枠の文字"; text: string }[];
}): Promise<{ text: string; wrong: string; correct: string; reason: string }[]> => {
  if (input.texts.length === 0) return [];
  const part = await videoPart(client(), input.absolutePath, input.mimeType);
  const result = await askJson({
    model: STEP_MODEL,
    label: "誤字・脱字の確認",
    parts: [part, { text: PROOFREAD_PROMPT(input.texts) }],
    schema: {
      type: Type.OBJECT,
      properties: {
        issues: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              index: { type: Type.INTEGER },
              wrong: { type: Type.STRING },
              correct: { type: Type.STRING },
              reason: { type: Type.STRING },
            },
            required: ["index", "wrong", "correct", "reason"],
          },
        },
      },
      required: ["issues"],
    },
    parse: z.object({
      issues: z.array(z.object({ index: z.number().int(), wrong: z.string(), correct: z.string(), reason: z.string() })),
    }),
  });
  return result.issues
    .filter((issue) => issue.index >= 1 && issue.index <= input.texts.length && issue.wrong !== issue.correct)
    .map((issue) => ({ text: input.texts[issue.index - 1].text, wrong: issue.wrong, correct: issue.correct, reason: issue.reason }));
};

/** 工程9(字幕を読める長さにする)の指示文。 */
export const CAPTION_SHORTEN_PROMPT = (items: { text: string; maxChars: number }[]) => `
次は、ショート動画の字幕です(番号: 字幕 [この字幕を出しておける時間で読める文字数])。
話すのが速い所なので、このままでは読み切れません。それぞれを、読める文字数以内に短くしてください。
${items.map((item, index) => `${index + 1}: ${item.text.replace(/\n/g, "")} [${item.maxChars}文字まで]`).join("\n")}

- 話している言葉の意味は変えない。言っていないことは足さない。
- 字幕は話している所に合わせて出すので、話している言葉をなるべくそのまま、話した順に残す。言葉を別の言い方に替えない。
- 「〜と思います」「〜ですね」などの語尾や、「まあ」「やっぱ」などの、なくても意味が通じる言葉から削る。
- 物や事の名前・用語・数字・固有名詞(LINEなど)は残す。
- 効果を言い切る言葉(「絶対治る」など)にはしない。

番号の順に、短くした字幕(texts)を答えてください。
`.trim();

/** 9. 話すのが速くて読み切れない字幕を、読める文字数に短くする(texts は items と同じ順)。 */
export const shortenCaptions = async (items: { text: string; maxChars: number }[]): Promise<string[]> => {
  if (items.length === 0) return [];
  setLocalContext("字幕を短くする", items);
  const result = await askJson({
    model: STEP_MODEL,
    label: "字幕を短くする",
    parts: [{ text: CAPTION_SHORTEN_PROMPT(items) }],
    schema: {
      type: Type.OBJECT,
      properties: { texts: { type: Type.ARRAY, items: { type: Type.STRING } } },
      required: ["texts"],
    },
    parse: z.object({ texts: z.array(z.string()) }),
  });
  // 短くなっていない・空になった物は元のまま
  return items.map((item, index) => {
    const text = (result.texts[index] ?? "").trim();
    return text && [...text.replace(/\s/g, "")].length < [...item.text.replace(/\s/g, "")].length ? text : item.text;
  });
};

/** 工程12(長さを収める)の指示文。 */
export const SHORTEN_PROMPT = (captions: { text: string; seconds: number }[], totalSeconds: number, targetSeconds: number) => `
次は、ショート動画の字幕を順に並べたものです(番号: 字幕 [その字幕の秒数])。今の長さは${totalSeconds.toFixed(1)}秒です。
${captions.map((caption, index) => `${index + 1}: ${caption.text.replace(/\n/g, "")} [${caption.seconds.toFixed(1)}秒]`).join("\n")}

この動画を${targetSeconds}秒以内に収めるため、外す字幕(その字幕の場面ごと外す)を選んでください。
- 外してよいのは、前置き・繰り返し・言い換え・話の本筋に関係ない脱線・締めのあいさつの重複。
- 外さないのは、動画のテーマを言う最初の一言・挙げていく項目(順位・用語・商品名など)とその答え・結論。
- 外す字幕の秒数の合計が、${(totalSeconds - targetSeconds).toFixed(1)}秒以上になるように選ぶ。外すと話がつながらなくなる所は外さない。

外す字幕の番号(removes)と、それぞれの理由(reasons。removesと同じ順)を答えてください。
`.trim();

/** 12. 長さを収めるために外す字幕を選ぶ(0始まりの番号で返す)。 */
export const pickRemovals = async (input: {
  absolutePath: string;
  mimeType: string;
  captions: { text: string; seconds: number }[];
  totalSeconds: number;
  targetSeconds: number;
}): Promise<{ index: number; reason: string }[]> => {
  const { captions, totalSeconds, targetSeconds } = input;
  const result = await askJson({
    model: STEP_MODEL,
    label: "長さを収める",
    parts: [{ text: SHORTEN_PROMPT(captions, totalSeconds, targetSeconds) }],
    schema: {
      type: Type.OBJECT,
      properties: {
        removes: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        reasons: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ["removes", "reasons"],
    },
    parse: z.object({ removes: z.array(z.number().int()), reasons: z.array(z.string()) }),
  });
  const seen = new Set<number>();
  return result.removes.flatMap((pick, i) => {
    const index = pick - 1;
    if (index < 0 || index >= captions.length || seen.has(index)) return [];
    seen.add(index);
    return [{ index, reason: result.reasons[i] ?? "" }];
  });
};

/** 見た目の手本から型を読み取る処理(src/lib/exactCopy/extract.ts)でも使う部品。 */
export { STEP_MODEL, askJson, client as geminiClient, referenceMedia, FONT_VALUES, FONT_HINTS, color as colorParse, nullableColor as nullableColorParse, colorSchema, nullableColorSchema };

/** 工程5の、話す人を見分ける指示文。 */
export const SPEAKERS_PROMPT = (lines: { index: number; start: number; end: number; text: string }[]) => `
添付した動画は、人が話しているショート動画の素材です。次は、この動画の字幕の一覧です(元の動画の秒数):
${lines.map((line) => `[${line.index}] ${seconds(line.start)}〜${seconds(line.end)}「${line.text}」`).join("\n")}

それぞれの字幕を、誰が話しているかを見分けてください。声(声の高さ・話し方)と、画面の人物(口が動いている人)の両方を見て決めます。
- 話す人には、動画で初めて話す順に "A" "B" "C" … と名前を付ける。同じ人には動画の最後まで同じ名前を使う。
- gender: その人の性別。female(女性)か male(男性)。声でも見た目でも分からない時だけ unknown。
- role:
  - performer: 画面に映って話す出演者。
  - camera: カメラマン。画面に映らず、カメラの後ろから聞こえる声。
  - host: 司会進行。質問したり、話を回したりしている人(画面に映っていても host)。
- how: その人をどう見分けたか(例:「画面の左の女性。口が動いている」「画面に映らない男性の声」)。短く書く。
- lines には、一覧のすべての字幕について、番号(index)と話す人の名前(speaker)を書く。
`.trim();

/** 5. 字幕ごとに、誰が話しているかを見分ける(声と画面の人物の両方を見る)。 */
export const identifySpeakers = async (input: {
  absolutePath: string;
  mimeType: string;
  lines: { index: number; start: number; end: number; text: string }[];
}): Promise<{
  speakers: { id: string; gender: "female" | "male" | "unknown"; role: "performer" | "camera" | "host"; how: string }[];
  lines: { index: number; speaker: string }[];
}> => {
  setLocalContext("話す人の見分け", input.lines);
  const part = await videoPart(client(), input.absolutePath, input.mimeType);
  return askJson({
    model: STEP_MODEL,
    label: "話す人の見分け",
    parts: [part, { text: SPEAKERS_PROMPT(input.lines) }],
    schema: {
      type: Type.OBJECT,
      properties: {
        speakers: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              gender: { type: Type.STRING, enum: ["female", "male", "unknown"] },
              role: { type: Type.STRING, enum: ["performer", "camera", "host"] },
              how: { type: Type.STRING },
            },
            required: ["id", "gender", "role", "how"],
          },
        },
        lines: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: { index: { type: Type.INTEGER }, speaker: { type: Type.STRING } },
            required: ["index", "speaker"],
          },
        },
      },
      required: ["speakers", "lines"],
    },
    parse: z.object({
      speakers: z.array(
        z.object({
          id: z.string(),
          gender: z.enum(["female", "male", "unknown"]),
          role: z.enum(["performer", "camera", "host"]),
          how: z.string(),
        })
      ),
      lines: z.array(z.object({ index: z.number().int(), speaker: z.string() })),
    }),
  });
};
