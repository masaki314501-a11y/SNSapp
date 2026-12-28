import "@/lib/gemini/usageLog";
import { assertGeminiAllowed } from "@/lib/local/localMode";
import { GoogleGenAI, type Part } from "@google/genai";
import {
  CAPTION_ANIMATION_OPTIONS,
  CAPTION_STYLE_OPTIONS,
} from "@video/shared/schema";
import { SFX_PRESETS } from "@/components/editor/audioPresets";
import { runWithGeminiRateLimit } from "./rateLimiter";
import { isRetryableApiError, toFriendlyGeminiError } from "./geminiErrors";
import { separateCaptionsInBreakdown } from "./captionOverlays";
import { mergeBreakdowns } from "./breakdownMerge";
import { autoEditResponseSchema, rawAutoEditPlanSchema, type RawAutoEditPlan } from "./autoEditTypes";
import {
  editExampleMediaPath,
  updateEditExampleBreakdown,
  uploadExampleVideo,
  type EditExample,
} from "./editExamplesStore";

/**
 * 学習データ(学習動画=素材、正解動画=プロの完成版)の正解動画を、自動編集と同じJSONの形に
 * 「書き起こす」。自動編集のお手本として、動画を見比べさせるだけでなく「この素材ならこう答える」
 * という答えの実例を見せるため(editExamplesStore.tsのloadEditFewShotContext参照)。
 * 以前は2本の動画を低解像度で見せて「差を読み取って」と頼むだけで、文字の位置・色・大きさや
 * 寄りの倍率のような数値まで落とし込めず、自動編集の結果が正解動画に近づかなかった。
 * 書き起こしは学習データ1件につき1回だけ作って保存する(毎回作ると時間とお金がかかるため)。
 * 細部の読み取りが肝なので自動編集と同じProモデルを使い、正解動画は既定の解像度で見せる。
 */
const DEFAULT_MODEL = "gemini-pro-latest";
const GEMINI_TIMEOUT_MS = 420_000;
const MAX_ATTEMPTS = 3;
/** 1件の正解動画を何回書き起こして多数決にするか。 */
const BREAKDOWN_PASSES = 3;
const RETRY_BASE_DELAY_MS = 8_000;

const hints = (options: { value: string; label: string }[]): string =>
  options.map((o) => `- ${o.value}: ${o.label}`).join("\n");

const buildPrompt = (example: EditExample): string =>
  `
最初の動画は編集前の素材(学習動画)、2本目はプロがその素材を編集した完成版(正解動画)です
(タイトル: ${example.label}${example.notes ? ` / メモ: ${example.notes}` : ""})。
正解動画の編集を、素材に対する「編集の指示書」としてJSONに正確に書き起こしてください。
これは別の動画を自動編集するときに、この編集者の癖をそのまま真似するためのお手本になります。
推測で盛ったり省いたりせず、正解動画で実際に起きていることだけを、できるだけ細かく正確に書いてください。

## 書き起こし方(画面は縦1920×横1080として測る)
- clips: 正解動画を、場面が切り替わる所(カット)ごとに区切り、再生順に並べる。各クリップが素材のどこから
  どこまでを使っているかを、素材(1本目)上の秒数でsourceStartSeconds/sourceEndSecondsに書く。
  素材の間・言い淀みが切られている所は、その分だけクリップを分ける。
- speech: そのクリップで話している言葉。改行は入れない。
- face: そのクリップで話している人の顔の位置(素材の画面に対する割合)。xPercent/yPercentは顔の中心、
  widthPercent/heightPercentは顔(髪・あごを含む)の幅・高さ。顔が映っていなければnull。
- テロップ(話している言葉を出す字幕)について:
  - theme.captionPosition: テロップの位置(top=上部 / middle=中央 / bottom=下部)
  - theme.captionStyle: テロップの背景の付き方。候補:
${hints(CAPTION_STYLE_OPTIONS)}
  - theme.primaryColor: テロップの差し色(#RRGGBB)
  - captionAnimation: テロップの出方。候補:
${hints(CAPTION_ANIMATION_OPTIONS)}
  - speechを2行で出しているなら、画面と同じ所に「\n」を入れる。
  使われていない場合(テロップが無い等)の候補も、正解動画に一番近いものを選ぶ。
- overlays: 字幕(showCaptionsの所を参照)とは別に、そのクリップの間だけ画面に出ている文字(強調・ツッコミ・見出し・数字・ラベル・注釈)。
  話している言葉をそのまま出している字幕は、ここに書かない(書くと、字幕と同じ文字が二重に出る動画を真似してしまう)。
  上部などにずっと出ているタイトルも、ここではなくtitleに書く。
  文言は画面の通りに書き、改行も画面の通り「\\n」で書く。xPercent/yPercentは文字の中心の位置(0〜100)、
  fontSizePxは横1080pxの画面での文字の高さ、color/strokeColor(縁取り)/backgroundColor(帯)は#RRGGBB、
  rotationDegは傾き、startOffsetSeconds/durationInSecondsはクリップ先頭からの表示タイミング。animationは候補から選ぶ。
  文字の周りが光っている(にじんでいる)ならglowColor、斜体ならitalic、縁取りの見える太さはstrokeWidthPx(px)。
  色・縁取り・光は文字ごとに違うことが多いので、1つずつ画面の通りに書く。
  途中で出てから動画の最後まで残り続ける文字(ランキングの空枠に、発表のたびに入っていく項目名など)は、
  出始めたクリップのoverlaysに書いてkeepUntilEnd=trueにする(それ以外はnull)。最後まで残る物を書き漏らさないこと。
  クリップをまたいで出続ける文字(今話している項目名のラベルなど)は、出始めたクリップに書き、
  durationInSecondsに出ている長さ(秒)を書く(クリップより長くてよい)。同じ文字をクリップごとに書き直さない。
- images: 素材に無い画像(写真・図・イラスト)が重なっていれば、出始めたクリップに書く。imageNumberはnull、
  descriptionに何の画像かを具体的に書く(例: 「八重歯の口元のアップ写真」)。xPercent/yPercentは画像の中心、
  widthPercentは画面幅に対する画像の幅、cornerRadiusPxは角の丸み、startOffsetSecondsはクリップ先頭からの秒、
  durationInSecondsは出ている長さ(クリップより長くてよい)。最後まで残る画像(ランキングの枠に入った写真など)は
  keepUntilEnd=true、ランキングの枠に入れた物はslotRank(何位の枠か)も書く。画像が大きく出てから小さくなって別の場所(枠など)へ移る場合は、別々の2つの画像として書く。
- framing: 正解動画の映像が素材より寄っていて、人物が片側に寄せられているなら、全体の寄せ方。scaleは素材に対する倍率、
  focusXPercent/focusYPercentは拡大の中心(その点は動かず、ほかは点から離れる方向へ広がる)。素材の背景の物(額・ハンガー等)が
  正解動画のどこに映っているかから計算する。寄せていなければnull。
- showCaptions: 画面に出ている文字のうち、本人が話している言葉と同じか、それを少し縮めた・言い換えた文言を、話に合わせて
  次々に出している物は「字幕」。字幕があればtrue(字幕の文言はspeechに画面どおりに書き、overlaysには書かない)。
  字幕の位置・帯・大きさ・色はtheme(captionPosition・captionStyle・captionFontSize・primaryColor)に書く。
  字幕の一部の語だけ色を変えていても、それは字幕(overlaysに分けない)。話している言葉と関係の無い要点だけを出していればfalse。
- shapes(クリップ): 途中で出る図形(結論の所で重ねる〇印など)は、出始めたクリップに書く。kindは丸ならcircle(widthPercentが直径)。
- globalShapes: ずっと出ている図形(ランキングの空の枠・箱・帯など)。位置は中心、widthPercent/heightPercentは画面に対する幅・高さ、
  borderColor/borderWidthPx(横1080pxの画面での線の太さ)/fillColor/fillOpacity/cornerRadiusPxを測って書く。
- title: 動画の最初からずっと出ている、動画のテーマを表すタイトル(上部のタイトル帯など)の文言。無ければnull。
- globalOverlays: 動画の最初からずっと出ている文字(上部のタイトル帯、ランキングの空枠の「1位」〜など)。秒数は動画の先頭から、最後まで出ているならdurationInSecondsはnull。
- zoom: 素材より画面が寄っているクリップだけ。scaleは素材に対する倍率、punch=切り替わった瞬間から寄っている /
  slow=クリップの中でゆっくり寄っていく、focusXPercent/focusYPercentは寄っている中心。寄っていなければnull。
- sfx: 効果音が鳴っている所。一番近いものを候補から選び、offsetSecondsはクリップ先頭からの秒。候補:
${hints(SFX_PRESETS.map((p) => ({ value: p.id, label: p.label })))}
- narration: 素材に無い声(ナレーション・読み上げ)が足されていれば、その文。無ければnull。
- hook: 冒頭で大きく出している見出しがあれば。無ければnull。
- cta: 最後に出している締めの一言(「保存してね」等)があれば。無ければnull。
- referenceNotes: この編集者の癖を日本語2〜3文で(何をどのくらいの頻度で入れているか、見た目の特徴)。
- summary: どこを切り、何をフックにし、どこで山を作っているかを日本語1〜2文で。

JSON以外の文字列は出力しないでください。
`.trim();

/**
 * 学習動画(素材)が無く、完成動画だけの手本の時に、書き起こしの頼み方の前に付ける断り書き。
 * 素材と見比べられないので、秒数は完成動画上で書かせる(何を・どこに・どの大きさで・どのくらいの頻度で出すかは分かる)。
 */
const CORRECT_ONLY_NOTE = `※今回は編集前の素材(学習動画)がありません。添付したのは、プロが編集した完成版(正解動画)1本だけです。
下の説明で「素材(1本目)上の秒数」とある所は、すべて正解動画上の秒数として書いてください(クリップは正解動画の場面の
切り替わりごとに区切り、sourceStartSeconds/sourceEndSecondsは正解動画上の秒数)。素材と比べられないので、framingはnull、
zoomは画面が途中ではっきり寄った所だけ書いてください。

`;

/** 学習データ1件の正解動画を書き起こし、保存して返す。学習動画(素材)が無い手本は、完成動画だけから書き起こす。 */
export const breakdownEditExample = async (example: EditExample): Promise<EditExample | null> => {
  const rawPath = editExampleMediaPath(example, "raw");
  const hasRaw = Boolean(rawPath && example.rawMimeType);
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEYが未設定です");

  const ai = (assertGeminiAllowed("手本の分解"), new GoogleGenAI({ apiKey }));
  const model = process.env.GEMINI_AUTO_EDIT_MODEL || DEFAULT_MODEL;
  const uploadedFileNames: string[] = [];
  try {
    const parts: Part[] = [
      ...(hasRaw
        ? [
            { text: "【学習動画(編集前の素材)】" },
            await uploadExampleVideo(ai, rawPath!, example.rawMimeType!, uploadedFileNames),
          ]
        : []),
      { text: "【正解動画(プロが編集した完成版)】" },
      await uploadExampleVideo(
        ai,
        editExampleMediaPath(example, "correct")!,
        example.correctMimeType,
        uploadedFileNames,
        "detailed"
      ),
      { text: (hasRaw ? "" : CORRECT_ONLY_NOTE) + buildPrompt(example) },
    ];

    const requestOnce = async (): Promise<RawAutoEditPlan> => {
      let lastError: unknown;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
          const response = await runWithGeminiRateLimit(() =>
            Promise.race([
              ai.models.generateContent({
                model,
                contents: [{ role: "user", parts }],
                config: { responseMimeType: "application/json", responseSchema: autoEditResponseSchema },
              }),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error("Gemini API timeout")), GEMINI_TIMEOUT_MS)
              ),
            ])
          );
          const parsed = rawAutoEditPlanSchema.safeParse(JSON.parse(response.text ?? "{}"));
          if (!parsed.success) throw new Error(`書き起こしのスキーマ検証に失敗: ${parsed.error.message}`);
          if (parsed.data.clips.length === 0) throw new Error("書き起こしにクリップがありませんでした");
          // 字幕を強調テキストとして書いてしまうことがあるので、字幕と同じ文言の物は字幕に分ける(captionOverlays.ts)
          return separateCaptionsInBreakdown(parsed.data satisfies RawAutoEditPlan);
        } catch (error) {
          lastError = error;
          if (isRetryableApiError(error) && attempt < MAX_ATTEMPTS) {
            await new Promise((resolve) => setTimeout(resolve, RETRY_BASE_DELAY_MS * attempt));
            continue;
          }
          throw error;
        }
      }
      throw lastError;
    };

    // 同じ動画を何回か書き起こして多数決でまとめる(1回だけだと、読むたびに取りこぼす物が変わるため。breakdownMerge.ts)。
    // 書き起こしは学習データ1件につき1回だけ作る物なので、自動編集1回ごとの料金は増えない
    const results = await Promise.allSettled(Array.from({ length: BREAKDOWN_PASSES }, () => requestOnce()));
    const plans = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
    if (plans.length === 0) {
      throw toFriendlyGeminiError(results.find((result) => result.status === "rejected")?.reason);
    }
    return updateEditExampleBreakdown(example.id, mergeBreakdowns(plans));
  } finally {
    for (const name of uploadedFileNames) {
      await ai.files.delete({ name }).catch(() => {});
    }
  }
};

/**
 * 書き起こしがまだ無い学習データの分を作り、作れたものに差し替えた一覧を返す。自動編集の直前に
 * 呼ぶので、一度作れば次からは待たない。作るのに失敗しても自動編集は止めず、その学習データは
 * 従来どおり動画を見せるだけにする。
 */
export const ensureEditExampleBreakdowns = async (examples: EditExample[]): Promise<EditExample[]> => {
  const result: EditExample[] = [];
  for (const example of examples) {
    if (example.breakdown) {
      result.push(example);
      continue;
    }
    try {
      console.info(`[editExampleBreakdown] 学習データ「${example.label}」の正解動画を書き起こします`);
      result.push((await breakdownEditExample(example)) ?? example);
    } catch (error) {
      console.warn(`[editExampleBreakdown] 学習データ「${example.label}」の書き起こしに失敗しました`, error);
      result.push(example);
    }
  }
  return result;
};
