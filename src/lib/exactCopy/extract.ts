/**
 * 工程順の生成で使う、見た目の手本の型の読み取り(手本の画面から測る)。
 * 古い作り方(src/lib/editSteps/templateExtract.ts。2026-12-15に削除)の写しから始め、直しはこちらに入れてきた。
 */
import { isLocalMode } from "@/lib/local/localMode";
import { REFERENCE_STORE_DIR, readStoredText, writeStoredText } from "@/lib/referenceStore";
import { noteFfCall, timed } from "./templateTiming";
import { Type, type Part, type Schema } from "@google/genai";
import { RenderInternals } from "@remotion/renderer";
import { readFile } from "node:fs/promises";
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { CAPTION_FONT_SIZE_SCALE, type CaptionFontFamily } from "@video/shared/schema";
import {
  STEP_MODEL,
  askJson,
  colorParse,
  colorSchema,
  FONT_HINTS,
  FONT_VALUES,
  geminiClient,
  nullableColorParse,
  nullableColorSchema,
  referenceMedia,
  graspSpeech,
  TITLE_SUBTITLE_DEFINITION,
  type SpeechGrasp,
  type StyleReferenceFile,
} from "@/lib/editSteps/ai";
import { drawGrid, encodePng } from "@/lib/editSteps/gridImage";
import { colorsNotInPalette, missedLooks, ReferencePalette, RGB_RULE, snapToReference } from "./palette";
import { bestLook, MIN_MATCH_SCORE } from "./drawMatch";
import { MEASURE_RUNS, settleMeasurements, wobbleOf } from "./measureSettle";
import { findTitleLayers, stableImageOf, type TitleBox, type TitleLineLayers } from "./stableTitle";
import { commonTelop, isTelopLook, measureTelopAt, measureTelopBothSizes } from "./telopPixels";
import { toReferenceLayout } from "@/lib/editSteps/logic";
import { lineStepPercent, type ReferenceTemplate, type TemplateTextLook } from "@/lib/editSteps/template";
import { patternKeySuffix, usesDirectColors, usesTemplateEmphasisOnly } from "./suzukiPattern";
import { applyPromptVariant, promptKeySuffix, withoutStills } from "./experimentSwitch";
import { captionChangeTimes, cutReferenceSounds, matchReferenceSounds, screenChangeSeries, soundsPerTenSeconds, withReferenceSounds } from "./referenceSounds";

/**
 * お客様が添付した見た目の手本(動画・スクリーンショット)から、型(template.ts)を自動で読み取る。
 * 1. 手本から場面をいくつか絵として取り出し、手本の動画と一緒にAIに見せて、何がどこにどう出るかを数字で答えてもらう。
 * 2. 色はAIの答えだけに任せず、その場面の絵から実際の色を測り、AIの答えに一番近い色に合わせる
 *    (以前、タイトルの「白い文字に青い縁取り」が「青い文字に白い縁取り」に入れ替わるなど、色の取り違えがあったため)。
 * 3. 読み取った型は手本ごとに覚えておき、次からは読み取り直さない。
 * 型に入れるのは見た目と「並べ方・出し方の決まり」だけ。数・文言は動画ごとにAIが決める(template.ts参照)。
 */

/** 読み取り方を変えたら上げる(前の読み取り結果を使わないように)。 */
// 33: 手本から効果音とBGMを自動で切り出して型に入れる
// 34: 画面が変わらない音を捨て、毎回同じに鳴らす音(見出し・次の項目)も型に入れる
// 35: タイトルの縦の位置・帯の上下・透け方を画面から測る
// 36: タイトルの縁の太さと、縁の外側のもう1本の線を画面から測る
// 37: タイトル・字幕の中で、一部の言葉だけ色を変えているのを読み取る
// 38: タイトルの行ごとの字の大きさを測る・下に物がある時は字幕の下の端を固定する
// 39: ふつうの字幕の横の中心と幅を画面から測る
// 40: 行ごとに大きさが違うタイトルの縦の位置を、最初と最後の行の位置から出す
// 41: 手本の10秒あたりの効果音の数を型に入れる
// 42: タイトルの行ごとの縦横の範囲を、画面の字と縁の色の組から測る
// 43: 字の高さの2割より太いタイトルの縁は使わない
// 69: 順位の数字の字の色を縁に囲まれた画素から測り、1位の字の高さを向きを決めた後で測り直す。AIの答えに無い順位(4位まで)も測って足す
const EXTRACT_VERSION = 85;
const CACHE_DIR = path.join(REFERENCE_STORE_DIR, "sns-exact-copy-templates");

/** 完成型(凍結した型)の置き場所。手本ごとに1つ。 */
/** 色を測るための絵の大きさ。 */
const SAMPLE_WIDTH = 540;
const SAMPLE_HEIGHT = 960;
/** AIに見せる場面の数(動画の手本)。 */
const STILL_COUNT = 16;
/** 絵をたくさん見せるので、1回の答えを待つ時間を長めにする。 */
const EXTRACT_TIMEOUT_MS = 240_000;

const percent = z.number().transform((value) => Math.min(100, Math.max(0, value)));
const positive = z.number().transform((value) => Math.max(0, value));
const boxParse = z.object({ xPercent: percent, yPercent: percent, widthPercent: percent, heightPercent: percent });
/** 書体の名前を、使える書体の候補に合わせる(答えの形の指定に候補を全部並べると、AIが受け付けないほど大きくなるため、名前で受け取る)。 */
const fontParse = z.string().transform((value): CaptionFontFamily => {
  const normalized = value.trim().toLowerCase();
  const found = FONT_VALUES.find((font) => font.toLowerCase() === normalized) ?? FONT_VALUES.find((font) => normalized.includes(font.toLowerCase()) || font.toLowerCase().includes(normalized));
  return found ?? "Noto Sans JP";
});
const lookParse = z.object({
  fontFamily: fontParse,
  color: colorParse,
  strokeColor: nullableColorParse,
  bandColor: nullableColorParse,
  glowColor: nullableColorParse,
  seconds: positive,
  box: boxParse,
  /** 画面から測った、見える縁の太さ(横1080pxでのpx)。AIには聞かない。 */
  strokeWidthPx: z.number().optional(),
  /** 画面から測った、縁の外側のもう1本の線。AIには聞かない。 */
  outerStroke: z.object({ color: z.string(), widthPx: z.number() }).optional(),
  /** タイトルの行の、1行目に対する字の大きさの倍(画面から測った物。AIには聞かない)。 */
  sizeScale: z.number().optional(),
});
type RawLook = z.infer<typeof lookParse>;

const num = { type: Type.NUMBER };
const str = { type: Type.STRING };
const obj = (properties: Record<string, Schema>, nullable = false): Schema => ({
  type: Type.OBJECT,
  ...(nullable ? { nullable: true } : {}),
  properties,
  required: Object.keys(properties),
});
const boxSchema = obj({ xPercent: num, yPercent: num, widthPercent: num, heightPercent: num });
const lookSchema = obj({
  fontFamily: str,
  color: colorSchema,
  strokeColor: nullableColorSchema,
  bandColor: nullableColorSchema,
  glowColor: nullableColorSchema,
  seconds: num,
  box: boxSchema,
});

export const TEMPLATE_EXTRACT_PROMPT = (stillTimes: number[]) => `
上は、お客様が「この見た目にしたい」と選んだ見た目の手本です${stillTimes.length > 0 ? `(動画と、そこから取り出した場面の絵。絵の秒数: ${stillTimes.map((t) => `${t.toFixed(1)}秒`).join("・")})` : ""}。
場面の絵には、位置を読むための目盛りを描いてあります(赤紫の線。濃い線と数字が10%ごと、薄い線が5%ごと。左上が0)。位置・大きさは、この目盛りで測って答えてください(目盛りは手本の一部ではありません)。
このツールは、別の素材動画(人が話している動画)を、この手本と「並べたら同じ作りで、話している中身だけ違う」動画に編集します。
そのために、手本の見た目と、並べ方・出し方の決まりを、数字で細かく読み取ってください。

## 手本から読み取るもの(見た目と決まり)
- 人物の顔の位置と大きさ。字幕・タイトル・枠・カード・見出し・最後の一言の位置・大きさ・書体・色・縁取り・帯・光。
- ランキングの枠・比べるカードの形、並べ方(どの範囲に、どう並ぶか)、番号の書き方と順位ごとの色。
- 項目の出し方(言った時に、まず大きく出してから枠へ入るか等)、枠・カードの中身が絵・写真か文字か。
- 強調した字幕の見た目。手本に何種類かあれば、種類ごとに、どんな字幕に使っているか(役割)。
- 選ばれた方に丸などの印を付けているか、その見た目。最後の一言(予約への案内など)があるか、その見た目と出ている秒数。
- タイトルの言い回しの形。手本の文言そのものではなく、形だけを書く(例「1行目に問いかけ、2行目に答えの予告」「1行目に数、2行目に〇〇の方法」)。

## 読み取らないもの(動画ごとに変わるので、型に入れない)
- 手本に写っている文言・題材・人の名前・項目の名前・数字。項目・カード・見出しの数。
- TikTokなどのロゴ・投稿者名の透かしと、最後に出るTikTokの画面(保存した時に付いた物なので、まねしない)。

## 答え方
- 位置・大きさは、縦長の画面の幅・高さに対する%(0〜100。左上が0)。箱は中心の位置(xPercent・yPercent)と幅・高さ。
- 文字の大きさは charHeightPercent(1文字の高さ。画面の高さに対する%)で答える。
- 文字の見た目(look)は、fontFamily(書体)・color(文字の色)・strokeColor(縁取りの色。無ければnull)・bandColor(文字の後ろの帯・板の色。無ければnull)・
  glowColor(文字の周りの光・にじみの色。無ければnull)。あわせて、その見た目がはっきり見える場面の秒数(seconds)と、その文字の箱(box)を答える(ツールがその場面の色を測って確かめる)。
- 色は #RRGGBB。文字の色と縁取りの色を取り違えない。color は字の線の内側(真ん中)の色、strokeColor はその外側を囲む縁の色。
  例: 黄色い字を黒い太い縁が囲んでいれば color=黄・strokeColor=黒。黒い字を白い縁が囲んでいれば color=黒・strokeColor=白。よく見て区別する。
- 書体は次から一番近い物: ${FONT_HINTS}
  明朝体(Noto Serif JP など)は、縦の線が太く横の線が細く、線の終わりに「うろこ」(三角の飾り)がある。ゴシック体は線の太さが一定。丸ゴシック(M PLUS Rounded 1c)は線の端が丸い。
  飾りや崩しの無い、ふつうの太いゴシックは Noto Sans JP(標準ゴシック)。ポップな書体(Mochiy Pop One・Reggae One・Potta One・Dela Gothic One など)は、
  字の形が丸く崩してある・極端に太い・飾りがある、とはっきり分かる時だけ選ぶ(太い縁取りが付いているだけなら、ふつうのゴシック)。
  ふつうの字幕・タイトル・強調した字幕・枠の文字で、書体が違うことがよくあるので、それぞれ別に見分ける。
- 枠・カードの中が透けて、後ろの人や部屋が見えるなら fillColor は null(塗りつぶしにしない)。
- 文字の大きさ(charHeightPercent)は、漢字1文字の上の端から下の端までの高さを、目盛りで測る(縁取りは含めない)。
- 手本に無い物は null。

## 項目
- kind: ranking=番号付きの枠を縦に並べて項目を順に入れる / compare=カードを横に並べて比べる(同じ形の板を上下に積んで、話題ごとに2つの言い方・見方を並べる形も compare。その時は compare の yPercent を2枚全体の中心にし、note に積んでいる事を書く) / none=どちらでもない。
- face: 話している人の顔(中心と、髪の生え際からあごまでの高さ)。
- caption: 話した言葉のふつうの字幕。動画の中で一番多く・長く出ている字幕の見た目がふつうの字幕(場面の絵を全部見比べて決める)。
  それより少ない回数だけ出る、目立つ見た目の字幕は emphasisStyles に入れる。caption の look.seconds には、ふつうの字幕が出ている場面の秒数を答える。
  topPercent=1行目の上端、xPercent=字幕の横の中心、maxWidthPercent=字幕1行の幅の上限、charHeightPercent、
  style(outline=縁取り文字 / pill=色の帯の上の文字)、look、lines(よく出る行数。1か2)、vertical(字が上から下へ並ぶ縦書きなら true、横書きなら false)、
  accentWords(ふつうの字幕の中で、一部の言葉だけ色を変えている時(「日本で【全体矯正】」の【】だけ赤い等)の、その言葉の色(color)と、どんな言葉に使っているか(when。例「数字・治療の名前・結論の言葉」)。
  字幕まるごとの色が違う物は emphasisStyles に入れ、ここには入れない。無ければnull)。
- emphasisStyles: 強調した字幕(ふつうの字幕より目立つ見た目の字幕)。種類ごとに、role(どんな字幕に使っているか。例「数字・金額」「話の要点・強い言葉」「問いかけ」)、
  look、scale(ふつうの字幕に対する文字の大きさの倍)。よく使う物から順に。強調が無ければ空。
- title: 動画のあいだずっと出ているタイトル。align、xPercent(中央寄せなら中心・左寄せなら左端)、yPercent(全体の縦の中心)、charHeightPercent、maxWidthPercent(1行の幅)、
  lines(行ごとの look。行の数=タイトルの行数。行の中で色の違う言葉がある時は、色を変えていない言葉の見た目)、
  wordColors(行の中で一部の言葉だけ色が違う時、その言葉ごとに、line(何行目か。1から)・role(その言葉の役目。例「比べる物の1つ目」「テーマの言葉」。手本の文言は書かない)・color・strokeColor。
  「日本(赤い字)vs韓国(青い字)」なら、1行目に「比べる物の1つ目=赤」「比べる物の2つ目=青」の2つ。行の言葉がすべて同じ色なら空)、wording(言い回しの形)、vertical(縦書きなら true、横書きなら false。縦書きの時は、1列を1行として lines に1つずつ入れ、box は列ごとに答える)、band(タイトルの後ろの、画面の端から端までの帯。color・topPercent・heightPercent。無ければnull)、
  intro(冒頭に、別の所に大きく出してから、いつもの所へ動くなら、その秒数と、大きく出した時の中心と文字の高さ。無ければnull)。
- frames(kind=rankingの時): 枠を並べる範囲(xPercent・widthPercent・topPercent=1つ目の上端・bottomPercent=最後の下端・gapPercent=枠の間)、count(手本の枠の数)、
  枠の形(borderColor・borderWidthPx(横1080pxでの太さ)・fillColor・cornerRadiusPx)、numberFormat(番号の書き方。数字を{n}に。例「{n}位」)、numberCharHeightPercent、
  numberLooks(上の順位から順に、番号の見た目。順位で色が違えば順位ごとに。4位以降が同じなら4つ目まででよい)、numberPosition(枠の中のどこに番号があるか)、
  content(枠の中身: image=絵・写真 / text=文字)、label(content=textの時の文字。look と charHeightPercent)、
  popup(項目を言った時に、まず別の所に大きく出してから枠へ入るなら、その箱と秒数と、一緒に出る名前の文字(look・charHeightPercent・yPercent)。無ければnull)。
- compare(kind=compareの時): カードを並べる範囲(yPercent=カードの縦の中心・heightPercent・leftPercent=左端のカードの左端・rightPercent=右端のカードの右端・gapPercent=カードの間)、
  カードの形(borderColor・borderWidthPx・fillColor・cornerRadiusPx)、content(カードの中身: image=比べる物の絵 / text=話題ごとに変わる文字 / none=名前だけ)、
  name(比べる物の名前の文字。look・charHeightPercent・fromBottomPercent=カードの下端から名前の文字の中心までの高さ)、contentText(content=textの時。無ければnull)、
  topic(カードの上に出る「今の話題」の見出し。xPercent・yPercent・charHeightPercent・look。無ければnull)、
  marker(選ばれた方のカードに付ける丸などの印。color・strokeWidthPx(線の太さ)・when(どんな時に付けているか)。無ければnull)。
- cta: 最後の一言(予約への案内など)。xPercent・yPercent・charHeightPercent・maxWidthPercent・look・seconds(動画の終わりの何秒前から出ているか)。無ければnull。
- note: 読み取りで迷った所(1〜3文)。
`.trim();

const textBlock = (extra: Record<string, Schema> = {}) => obj({ look: lookSchema, charHeightPercent: num, ...extra });

export const RESPONSE_SCHEMA: Schema = obj({
  kind: { type: Type.STRING, format: "enum", enum: ["ranking", "compare", "none"] },
  face: obj({ xPercent: num, yPercent: num, heightPercent: num }, true),
  caption: obj({
    topPercent: num,
    xPercent: num,
    maxWidthPercent: num,
    charHeightPercent: num,
    style: { type: Type.STRING, format: "enum", enum: ["outline", "pill"] },
    look: lookSchema,
    lines: num,
    vertical: { type: Type.BOOLEAN },
    accentWords: obj({ color: colorSchema, when: str }, true),
  }),
  emphasisStyles: { type: Type.ARRAY, items: obj({ role: str, look: lookSchema, scale: num }) },
  title: obj({
    align: { type: Type.STRING, format: "enum", enum: ["left", "center"] },
    xPercent: num,
    yPercent: num,
    charHeightPercent: num,
    maxWidthPercent: num,
    // 空の答えは読み取り側(min(1))で頼み直しになる。決まりにも書いて、初めから空で返さないようにする(2026-12-23 作り直し9本で頼み直し20回のうち2回)
    lines: { type: Type.ARRAY, items: lookSchema, minItems: "1" },
    wordColors: { type: Type.ARRAY, items: obj({ line: num, role: str, color: colorSchema, strokeColor: nullableColorSchema }) },
    wording: str,
    vertical: { type: Type.BOOLEAN },
    band: obj({ color: colorSchema, topPercent: num, heightPercent: num }, true),
    intro: obj({ seconds: num, xPercent: num, yPercent: num, charHeightPercent: num }, true),
  }),
  frames: obj(
    {
      xPercent: num,
      widthPercent: num,
      topPercent: num,
      bottomPercent: num,
      gapPercent: num,
      count: num,
      borderColor: nullableColorSchema,
      borderWidthPx: num,
      fillColor: nullableColorSchema,
      cornerRadiusPx: num,
      numberFormat: str,
      numberCharHeightPercent: num,
      // 空の答えで頼み直していた(2026-12-23 作り直し9本で頼み直し20回のうち18回)。決まりにも1つ以上と書く
      numberLooks: { type: Type.ARRAY, items: lookSchema, minItems: "1" },
      numberPosition: { type: Type.STRING, format: "enum", enum: ["bottom-left", "top-left", "left", "center"] },
      content: { type: Type.STRING, format: "enum", enum: ["image", "text"] },
      label: textBlock(),
      popup: obj({ xPercent: num, yPercent: num, widthPercent: num, heightPercent: num, seconds: num, name: textBlock({ yPercent: num }) }, true),
    },
    true
  ),
  compare: obj(
    {
      yPercent: num,
      heightPercent: num,
      leftPercent: num,
      rightPercent: num,
      gapPercent: num,
      borderColor: nullableColorSchema,
      borderWidthPx: num,
      fillColor: nullableColorSchema,
      cornerRadiusPx: num,
      content: { type: Type.STRING, format: "enum", enum: ["image", "text", "none"] },
      name: textBlock({ fromBottomPercent: num }),
      contentText: { ...textBlock(), nullable: true },
      topic: obj({ xPercent: num, yPercent: num, charHeightPercent: num, look: lookSchema }, true),
      marker: obj({ color: colorSchema, strokeWidthPx: num, when: str }, true),
    },
    true
  ),
  cta: obj({ xPercent: num, yPercent: num, charHeightPercent: num, maxWidthPercent: num, look: lookSchema, seconds: num }, true),
  note: str,
});

const textBlockParse = z.object({ look: lookParse, charHeightPercent: percent });
const RESPONSE_PARSE = z.object({
  kind: z.enum(["ranking", "compare", "none"]),
  face: z.object({ xPercent: percent, yPercent: percent, heightPercent: percent }).nullable().default(null),
  caption: z.object({
    topPercent: percent,
    xPercent: percent,
    maxWidthPercent: percent,
    charHeightPercent: percent,
    style: z.enum(["outline", "pill"]),
    look: lookParse,
    lines: z.number().default(1),
    vertical: z.boolean().default(false),
    /** 板の上の字幕の、板の範囲(AIには聞かない。画素から測る)。 */
    plate: z.object({ topPercent: z.number(), heightPercent: z.number(), leftPercent: z.number(), rightPercent: z.number() }).optional(),
    accentWords: z.object({ color: colorParse, when: z.string() }).nullable().default(null),
  }),
  emphasisStyles: z
    .array(
      z.object({
        role: z.string(),
        look: lookParse,
        scale: z.number().default(1),
        outerStroke: z.object({ color: z.string(), widthPx: z.number() }).optional(),
        /** その見た目の字幕を読んだ秒(1秒ごと。手本の効果音を結び付けるのに使う)。 */
        seen: z.array(z.number()).optional(),
        /** 2026-12-08 MASAKIさん: 手本では、話した言葉をそのまま出すふつうの字幕(通常テロップの2つ目の見た目)。強調ではない。 */
        normal: z.boolean().optional(),
      })
    )
    .default([]),
  title: z.object({
    align: z.enum(["left", "center"]),
    xPercent: percent,
    yPercent: percent,
    charHeightPercent: percent,
    maxWidthPercent: percent,
    lines: z.array(lookParse).min(1),
    wordColors: z.array(z.object({ line: z.number(), role: z.string(), color: colorParse, strokeColor: nullableColorParse })).default([]),
    wording: z.string().default(""),
    vertical: z.boolean().default(false),
    band: z
      .object({
        color: colorParse,
        topPercent: percent,
        heightPercent: percent,
        // 画素から測った時だけ入る(AIには聞かない)
        xPercent: percent.optional(),
        widthPercent: percent.optional(),
        opacity: z.number().optional(),
      })
      .nullable()
      .default(null),
    columns: z.array(z.object({ xPercent: percent, topPercent: percent, fontSizePx: z.number() })).optional(),
    seconds: z.number().optional(),
    intro: z.object({ seconds: positive, xPercent: percent, yPercent: percent, charHeightPercent: percent }).nullable().default(null),
  }),
  frames: z
    .object({
      xPercent: percent,
      widthPercent: percent,
      topPercent: percent,
      bottomPercent: percent,
      gapPercent: percent,
      count: z.number(),
      borderColor: nullableColorParse,
      borderWidthPx: positive,
      fillColor: nullableColorParse,
      cornerRadiusPx: positive,
      numberFormat: z.string(),
      numberCharHeightPercent: percent,
      numberLooks: z.array(lookParse).min(1),
      numberPosition: z.enum(["bottom-left", "top-left", "left", "center"]).default("bottom-left"),
      content: z.enum(["image", "text"]),
      label: textBlockParse,
      popup: z
        .object({
          xPercent: percent,
          yPercent: percent,
          widthPercent: percent,
          heightPercent: percent,
          seconds: positive,
          name: textBlockParse.extend({ yPercent: percent }),
          itemSeconds: z.array(positive).optional(),
          nameUntilNext: z.boolean().optional(),
        })
        .nullable()
        .default(null),
    })
    .nullable()
    .default(null),
  compare: z
    .object({
      yPercent: percent,
      heightPercent: percent,
      leftPercent: percent,
      rightPercent: percent,
      gapPercent: percent,
      borderColor: nullableColorParse,
      borderWidthPx: positive,
      fillColor: nullableColorParse,
      cornerRadiusPx: positive,
      content: z.enum(["image", "text", "none"]),
      name: textBlockParse.extend({ fromBottomPercent: percent }),
      /** カードごとの中の色と名前の字の色(AIには聞かない。画素から測って、ツールが入れる)。 */
      cards: z.array(z.object({ fill: z.object({ color: z.string(), opacity: z.number() }).optional(), nameColor: z.string().optional() })).optional(),
      contentText: textBlockParse.nullable().default(null),
      topic: z.object({ xPercent: percent, yPercent: percent, charHeightPercent: percent, look: lookParse }).nullable().default(null),
      marker: z
        .object({ color: colorParse, strokeWidthPx: positive, when: z.string(), diameterRatio: z.number().optional(), centerFromTopRatio: z.number().optional() })
        .nullable()
        .default(null),
    })
    .nullable()
    .default(null),
  cta: z
    .object({ xPercent: percent, yPercent: percent, charHeightPercent: percent, maxWidthPercent: percent, look: lookParse, seconds: positive, /** 終わりの場面だけを見て確かめた時の、出始めの秒(AIには聞かない)。 */ start: z.number().optional() })
    .nullable()
    .default(null),
  note: z.string().default(""),
  /** 締めの段(AIには聞かない。1秒ごとに測った字幕から、ツールが入れる)。 */
  ctaStages: z.array(z.object({ text: z.string(), look: lookParse, yPercent: percent, seconds: positive, charHeightPercent: percent.optional(), start: z.number().optional() })).optional(),
  /** 締めの段より前の字幕(文言ごとのまとまり)のうち、ふつうの字幕と違う見た目だった割合(AIには聞かない。1秒ごとに測った字幕から、ツールが入れる)。 */
  emphasisShare: z.number().min(0).max(1).optional(),
});
export type ExtractedTemplate = z.infer<typeof RESPONSE_PARSE>;

// ---------- 場面の絵 ----------

const callFf = async (bin: "ffmpeg" | "ffprobe", args: string[]) => {
  const started = Date.now();
  try {
    return await callFfNow(bin, args);
  } finally {
    noteFfCall(bin, Date.now() - started);
  }
};
const callFfNow = (bin: "ffmpeg" | "ffprobe", args: string[]) =>
  RenderInternals.callFf({
    bin,
    args,
    indent: false,
    logLevel: "error",
    binariesDirectory: null,
    cancelSignal: undefined,
    // 最後の改行を削らない(画素をそのまま受け取るので、最後のバイトが10の時に1バイト足りなくなった。12/16 インプラントの手本の2.8秒)
    options: { encoding: "buffer", maxBuffer: 64 * 1024 * 1024, stripFinalNewline: false },
  });

export const durationOf = async (absolutePath: string): Promise<number> => {
  const result = await callFf("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", absolutePath]);
  const seconds = Number(String(result.stdout).trim());
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
};

/** 指定した秒の場面の生の画素(RGB。静止画の手本は seconds を使わない)。 */
export const rgbFrameAt = async (file: StyleReferenceFile, seconds: number, width: number, height: number): Promise<Buffer> => {
  const seek = file.kind === "video" ? ["-ss", String(seconds)] : [];
  const result = await callFf("ffmpeg", [
    "-v", "error", ...seek, "-i", file.absolutePath, "-frames:v", "1", "-vf", `scale=${width}:${height}`, "-pix_fmt", "rgb24", "-c:v", "rawvideo", "-f", "image2pipe", "-",
  ]);
  return Buffer.from(result.stdout as unknown as Uint8Array);
};

/** AIに見せる場面の絵(位置を読むための目盛り付きのPNG)。 */
const STILL_WIDTH = 540;
const STILL_HEIGHT = 960;
const stillAt = async (file: StyleReferenceFile, seconds: number): Promise<Buffer | null> => {
  const pixels = await rgbFrameAt(file, seconds, STILL_WIDTH, STILL_HEIGHT);
  if (pixels.length < STILL_WIDTH * STILL_HEIGHT * 3) return null;
  return encodePng(drawGrid(pixels, STILL_WIDTH, STILL_HEIGHT), STILL_WIDTH, STILL_HEIGHT);
};

/**
 * 動画から、間の離れた count 枚の場面を目盛り付きで取り出す(冒頭3秒と最後3秒は避ける)。工程6で、話している人の顔の
 * 位置と大きさを、手本とカット動画で同じやり方で測るのに使う。
 */
export const gridStillsOf = async (file: StyleReferenceFile, count = 5): Promise<{ seconds: number; png: Buffer }[]> => {
  const duration = await durationOf(file.absolutePath).catch(() => 0);
  if (duration <= 0) return [];
  const from = Math.min(3, duration * 0.1);
  const to = Math.max(from, duration - 3);
  const stills: { seconds: number; png: Buffer }[] = [];
  for (let i = 0; i < count; i++) {
    const seconds = Math.round((from + ((to - from) * (i + 0.5)) / count) * 10) / 10;
    const png = await stillAt(file, seconds).catch(() => null);
    if (png) stills.push({ seconds, png });
  }
  return stills;
};

/** AIに見せる場面の秒数(冒頭は細かく、あとは等間隔。最後のTikTokの画面は避ける)。 */
const stillTimesOf = (duration: number): number[] => {
  if (duration <= 0) return [];
  const end = Math.max(1, duration - 3);
  const times = [0.5, 2.5, ...Array.from({ length: STILL_COUNT - 2 }, (_, i) => (end * (i + 1)) / (STILL_COUNT - 1))];
  return [...new Set(times.map((t) => Math.round(Math.min(end, t) * 10) / 10))];
};

// ---------- 色を測る ----------

type Rgb = [number, number, number];
const hexToRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const rgbToHex = (rgb: Rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
const distance = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** 箱の中で多い色(似た色をまとめて、多い順。全体の3%未満の色は除く)。 */
export const dominantColors = (pixels: Uint8Array, width: number, height: number, box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number }, minShare = 0.03): Rgb[] => {
  const x0 = Math.max(0, Math.floor(((box.xPercent - box.widthPercent / 2) / 100) * width));
  const x1 = Math.min(width, Math.ceil(((box.xPercent + box.widthPercent / 2) / 100) * width));
  const y0 = Math.max(0, Math.floor(((box.yPercent - box.heightPercent / 2) / 100) * height));
  const y1 = Math.min(height, Math.ceil(((box.yPercent + box.heightPercent / 2) / 100) * height));
  const buckets = new Map<string, { sum: Rgb; count: number }>();
  let total = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 3;
      const rgb: Rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
      const key = rgb.map((v) => Math.round(v / 32)).join(",");
      const bucket = buckets.get(key) ?? { sum: [0, 0, 0], count: 0 };
      bucket.sum = [bucket.sum[0] + rgb[0], bucket.sum[1] + rgb[1], bucket.sum[2] + rgb[2]];
      bucket.count++;
      buckets.set(key, bucket);
      total++;
    }
  }
  if (total === 0) return [];
  return [...buckets.values()]
    .filter((bucket) => bucket.count / total >= minShare)
    .sort((a, b) => b.count - a.count)
    .map((bucket) => bucket.sum.map((v) => v / bucket.count) as Rgb);
};

/** AIの答えた色を、その所で実際に多い色のうち一番近い物に合わせる(近い色が無ければAIの答えのまま)。 */
export const snapColor = (guess: string, measured: Rgb[], exclude: Rgb[] = []): string => {
  const target = hexToRgb(guess);
  const candidates = measured.filter((rgb) => exclude.every((other) => distance(rgb, other) > 40));
  const best = candidates.reduce<{ rgb: Rgb; d: number } | null>((acc, rgb) => {
    const d = distance(rgb, target);
    return !acc || d < acc.d ? { rgb, d } : acc;
  }, null);
  return best && best.d <= 110 ? rgbToHex(best.rgb) : guess.toUpperCase();
};


/**
 * 縁取り文字の「文字の色」と「縁取りの色」が入れ替わっていないかを、画素の並びで確かめる。
 * 本当の文字の色の画素からは、上下左右どちらへ進んでも、背景より先に縁取りの色に当たる(縁取りが文字を囲んでいるため)。
 * 縁取りの色の画素は、外へ進むと背景に当たる。囲まれている割合を比べて、縁取りの方が囲まれていれば入れ替える。
 * 戻り値: 入れ替えるべきなら true(どちらとも言えなければ false)。
 */
export const strokeLooksSwapped = (
  pixels: Uint8Array,
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  fill: string,
  stroke: string
): boolean => {
  const fillRgb = hexToRgb(fill);
  const strokeRgb = hexToRgb(stroke);
  if (distance(fillRgb, strokeRgb) < 60) return false;
  const x0 = Math.max(0, Math.floor(((box.xPercent - box.widthPercent / 2) / 100) * width));
  const x1 = Math.min(width, Math.ceil(((box.xPercent + box.widthPercent / 2) / 100) * width));
  const y0 = Math.max(0, Math.floor(((box.yPercent - box.heightPercent / 2) / 100) * height));
  const y1 = Math.min(height, Math.ceil(((box.yPercent + box.heightPercent / 2) / 100) * height));
  const classOf = (x: number, y: number): 0 | 1 | 2 => {
    if (x < 0 || y < 0 || x >= width || y >= height) return 0;
    const i = (y * width + x) * 3;
    const rgb: Rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const df = distance(rgb, fillRgb);
    const ds = distance(rgb, strokeRgb);
    if (Math.min(df, ds) > 50) return 0;
    return df <= ds ? 1 : 2;
  };
  const REACH = 20;
  /**
   * その画素から4方向へ進んで、背景より先に相手の色に当たる方向が3つ以上あるか。
   * 2色の境目には混ざった色の画素があるので、どちらでもない画素は2つまで飛ばす。
   */
  const enclosed = (x: number, y: number, self: 1 | 2): boolean => {
    const other = self === 1 ? 2 : 1;
    let hits = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let unknown = 0;
      for (let d = 1; d <= REACH; d++) {
        const c = classOf(x + dx * d, y + dy * d);
        if (c === self) {
          unknown = 0;
          continue;
        }
        if (c === other) {
          hits++;
          break;
        }
        if (++unknown > 2) break;
      }
    }
    return hits >= 3;
  };
  const counts = [0, 0, 0];
  const inside = [0, 0, 0];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const c = classOf(x, y);
      if (c === 0) continue;
      counts[c]++;
      if (enclosed(x, y, c)) inside[c]++;
    }
  }
  if (counts[1] < 30 || counts[2] < 30) return false;
  const fillInside = inside[1] / counts[1];
  const strokeInside = inside[2] / counts[2];
  if (strokeInside >= 0.25 && strokeInside > fillInside * 2) return true;
  if (fillInside >= 0.25 && fillInside > strokeInside * 2) return false;
  // どちらも相手に囲まれている(縁の外側にさらに文字の色と同じ細い縁がある等)時は、外側から見て決める
  return outerLayerSays(classOf, x0, x1, y0, y1) === "fill-is-stroke";
};

/** innerColorSays・measureOuterLayer の下ごしらえ: 箱の中を2色と背景に分け、同じ色のかたまりごとに外から何層目かを数える。 */
const colorLayers = (
  pixels: Uint8Array,
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  fill: string,
  stroke: string
) => {
  const fillRgb = hexToRgb(fill);
  const strokeRgb = hexToRgb(stroke);
  if (distance(fillRgb, strokeRgb) < 60) return null;
  // 字の外の背景が箱の縁に必ず出るよう、少し広げる
  const x0 = Math.max(0, Math.floor(((box.xPercent - box.widthPercent * 0.6) / 100) * width));
  const x1 = Math.min(width, Math.ceil(((box.xPercent + box.widthPercent * 0.6) / 100) * width));
  const y0 = Math.max(0, Math.floor(((box.yPercent - box.heightPercent * 0.7) / 100) * height));
  const y1 = Math.min(height, Math.ceil(((box.yPercent + box.heightPercent * 0.7) / 100) * height));
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (bw < 4 || bh < 4) return null;
  const cls = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const i = ((y0 + y) * width + x0 + x) * 3;
      const rgb: Rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
      const df = distance(rgb, fillRgb);
      const ds = distance(rgb, strokeRgb);
      cls[y * bw + x] = Math.min(df, ds) > 60 ? 0 : df <= ds ? 1 : 2;
    }
  }
  const comp = new Int32Array(bw * bh).fill(-1);
  const compCls: number[] = [];
  const compSize: number[] = [];
  const onBorder: boolean[] = [];
  const NEIGHBORS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (let start = 0; start < bw * bh; start++) {
    if (comp[start] >= 0) continue;
    const id = compCls.length;
    let size = 0;
    let border = false;
    const stack = [start];
    comp[start] = id;
    while (stack.length) {
      const k = stack.pop()!;
      size++;
      const x = k % bw;
      const y = (k - x) / bw;
      if (x === 0 || y === 0 || x === bw - 1 || y === bh - 1) border = true;
      for (const [dx, dy] of NEIGHBORS) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) continue;
        const n = yy * bw + xx;
        if (comp[n] < 0 && cls[n] === cls[start]) {
          comp[n] = id;
          stack.push(n);
        }
      }
    }
    compCls.push(cls[start]);
    compSize.push(size);
    onBorder.push(border);
  }
  const neighbors = compCls.map(() => new Set<number>());
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const k = y * bw + x;
      if (x + 1 < bw && comp[k] !== comp[k + 1]) {
        neighbors[comp[k]].add(comp[k + 1]);
        neighbors[comp[k + 1]].add(comp[k]);
      }
      if (y + 1 < bh && comp[k] !== comp[k + bw]) {
        neighbors[comp[k]].add(comp[k + bw]);
        neighbors[comp[k + bw]].add(comp[k]);
      }
    }
  }
  const level = compCls.map(() => -1);
  const queue: number[] = [];
  compCls.forEach((c, id) => {
    if (c === 0 && onBorder[id]) {
      level[id] = 0;
      queue.push(id);
    }
  });
  for (let h = 0; h < queue.length; h++) {
    for (const n of neighbors[queue[h]]) {
      if (level[n] < 0) {
        level[n] = level[queue[h]] + 1;
        queue.push(n);
      }
    }
  }
  return { x0, y0, bw, bh, cls, comp, compCls, compSize, level };
};

/**
 * E44: 縁取り文字の2色のうち、どちらが字の中の色かを、色のかたまりの重なりの順番で決める。
 * 箱の中を同じ色のつながったかたまりに分け、箱の縁に触れる背景を0層目として、外から何層目にあるかを数える。
 * 字の中の色は縁に囲まれているので、いちばん内側の層に出る(外側にもう1本細い縁がある3重の字でも、太さによらず決まる)。
 * 戻り値: "swap"=入れ替えるべき・"as-is"=そのまま・null=はっきりしない。
 */
export const innerColorSays = (
  pixels: Uint8Array,
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  fill: string,
  stroke: string
): "swap" | "as-is" | null => {
  const layers = colorLayers(pixels, width, height, box, fill, stroke);
  if (!layers) return null;
  const { compCls, compSize, level } = layers;
  // 層ごとの、2色それぞれの画素数(色の混ざった境目の小さなくずは数えない)
  const byLevel = new Map<number, [number, number]>();
  let total = 0;
  compCls.forEach((c, id) => {
    if (c === 0 || compSize[id] < 8 || level[id] < 1) return;
    const counts = byLevel.get(level[id]) ?? [0, 0];
    counts[c - 1] += compSize[id];
    byLevel.set(level[id], counts);
    total += compSize[id];
  });
  if (total < 150) return null;
  // ある程度の量(字の画素の8%以上)がある層のうち、いちばん内側の層で多い色を、字の中の色とする
  const deepest = [...byLevel.keys()].sort((a, b) => b - a).find((key) => {
    const [a, b] = byLevel.get(key)!;
    return a + b >= total * 0.08;
  });
  if (deepest === undefined || deepest < 2) {
    // 層が1つしかない(縁が途切れて字の中も背景に触れる)時は決めない
    return null;
  }
  const [fillCount, strokeCount] = byLevel.get(deepest)!;
  if (strokeCount >= fillCount * 1.5) return "swap";
  if (fillCount >= strokeCount * 1.5) return "as-is";
  return null;
};

/** 2つの字幕が同じ物か(空白・記号を除き、片方がもう片方を含むか、3文字続きの同じ所があれば同じとみなす。読み違いを許すため)。 */
export const sameCaption = (a: string, b: string): boolean => {
  const clean = (text: string) => text.replace(/[\s、。！？!?「」()()・…ー〜~]/g, "");
  const x = clean(a);
  const y = clean(b);
  if (!x || !y) return true;
  if (x.includes(y) || y.includes(x)) return true;
  for (let i = 0; i + 3 <= x.length; i++) if (y.includes(x.slice(i, i + 3))) return true;
  return false;
};

/**
 * E44: 縁の外側にもう1層あるか(「白い字・青い縁・外に細い白の線」や「黄色い字・黒い縁・外に黄色い光」)を測る。
 * 外側の層 = 字の中と同じ色で、背景に触れている1層目のかたまり。太さ = その画素数 ÷ 背景と接する長さ。
 * 字の中の色が縁の切れ目から背景に触れているだけの時(ふつうの字幕)は、太さが字の線ほどあるので外す。
 * 外側の層が縁より長く背景に接していれば、くっきりした線(line)。短ければ、ぼんやりした光(glow)。
 * 戻り値の太さは、横1080pxの画面でのpx。
 */
/**
 * 縁の外側の細い線の見える太さ(1080幅のpx)を、列ごとに上から見て数える。縁の色に当たった所から上へ、外側の色(距離60以内)が
 * 続く画素の数の真ん中の値。外側の線を「光」と読んだ時(日韓の正解のサブタイトルの白い3pxの線が12pxの光と出た)に使う。
 */
export const measureOuterLineWidth = (
  pixels: Uint8Array,
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  outerColor: string,
  strokeColors: string[]
): number | null => {
  const outer = hexToRgb(outerColor);
  const strokes = strokeColors.map(hexToRgb).filter((rgb) => distance(rgb, outer) > 150);
  const x0 = Math.max(0, Math.round(((box.xPercent - box.widthPercent / 2) / 100) * width));
  const x1 = Math.min(width, Math.round(((box.xPercent + box.widthPercent / 2) / 100) * width));
  const y0 = Math.max(0, Math.round(((box.yPercent - box.heightPercent) / 100) * height));
  const y1 = Math.min(height, Math.round(((box.yPercent + box.heightPercent) / 100) * height));
  const at = (x: number, y: number): Rgb => {
    const i = (y * width + x) * 3;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  };
  const runs: number[] = [];
  for (let x = x0; x < x1; x++)
    for (let y = y0 + 1; y < y1; y++) {
      if (strokes.every((stroke) => distance(at(x, y), stroke) >= 60)) continue;
      let run = 0;
      while (y - 1 - run >= y0 && distance(at(x, y - 1 - run), outer) < 60) run++;
      if (run > 0) runs.push(run);
      break;
    }
  if (runs.length < 5) return null;
  runs.sort((a, b) => a - b);
  return Math.round(runs[runs.length >> 1] * (1080 / width) * 10) / 10;
};

export const measureOuterLayer = (
  pixels: Uint8Array,
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  fill: string,
  stroke: string
): { kind: "line" | "glow"; color: string; widthPx: number } | null => {
  const layers = colorLayers(pixels, width, height, box, fill, stroke);
  if (!layers) return null;
  const { x0, y0, bw, bh, cls, comp, compSize, level } = layers;
  let outer = 0;
  let outerEdge = 0;
  let strokeEdge = 0;
  const sum = [0, 0, 0];
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const k = y * bw + x;
      const id = comp[k];
      if (level[id] !== 1 || compSize[id] < 8) continue;
      const touchesBackground = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => {
        const xx = x + dx;
        const yy = y + dy;
        return xx >= 0 && yy >= 0 && xx < bw && yy < bh && level[comp[yy * bw + xx]] === 0;
      });
      if (cls[k] === 1) {
        outer++;
        if (touchesBackground) outerEdge++;
        const i = ((y0 + y) * width + x0 + x) * 3;
        sum[0] += pixels[i];
        sum[1] += pixels[i + 1];
        sum[2] += pixels[i + 2];
      } else if (cls[k] === 2 && touchesBackground) {
        strokeEdge++;
      }
    }
  }
  if (outer < 100 || outerEdge === 0) return null;
  // 本当の二重の縁なら、縁より内側(2層目より奥)に字の中の色がたくさんある。少ない時は、縁(影)がぼやけて背景と
  // 見分けられず、字そのものが背景に触れているだけ(明朝の白い字に黒い影など)なので外す
  let innerFill = 0;
  layers.compCls.forEach((c, id) => {
    if (c === 1 && level[id] >= 2 && compSize[id] >= 8) innerFill += compSize[id];
  });
  if (innerFill < outer) return null;
  const thickness = outer / outerEdge;
  // 太さ(540幅の絵で12画素より太い物は、外側の層ではなく字の中そのもの)と、背景と接する長さ(縁の15%以上)で見分ける
  if (thickness > 12 || outerEdge < strokeEdge * 0.15) return null;
  const color = `#${sum.map((value) => Math.round(value / outer).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  return { kind: outerEdge > strokeEdge ? "line" : "glow", color, widthPx: Math.round(thickness * (1080 / width) * 10) / 10 };
};

/**
 * 縁の見える太さ(横1080pxでのpx)。縁の色のかたまりの画素数を、縁が他の色(背景・字の中・外側の線)と接する長さの半分で割る
 * (縁は字のまわりの輪なので、面積 ≒ 輪の長さ × 太さ。輪には外と内の2つの境目がある)。
 * タイトルの縁は、決め打ち(字の大きさの8%)だと手本の半分ほどの細さだった。
 */
export const measureStrokeWidth = (
  pixels: Uint8Array,
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  fill: string,
  stroke: string
): number | null => {
  const layers = colorLayers(pixels, width, height, box, fill, stroke);
  if (!layers) return null;
  const { bw, bh, cls, comp, compSize, level } = layers;
  let area = 0;
  let edges = 0;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const k = y * bw + x;
      if (cls[k] !== 2 || level[comp[k]] < 1 || compSize[comp[k]] < 8) continue;
      area++;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < bw && yy < bh && cls[yy * bw + xx] !== 2) edges++;
      }
    }
  }
  if (area < 100 || edges === 0) return null;
  // 縁の両側の境目は色がにじんで、どちらの色にも数えられない。その分(画素1つ分)を足す
  // (4pxで描いた縁を同じやり方で測ると2.5pxと出た)
  const thickness = (2 * area) / edges + 1;
  return Math.round(thickness * (1080 / width) * 10) / 10;
};

/**
 * 箱の各行・各列を、両端から内側へたどり、背景の次に出てくる色の並びで、どちらが縁かを多数決する。
 * ふつうは、背景のすぐ内側が縁の色。ただし、すぐ内側の色が細く、次の色が太く、その先にまた最初の色が出てくるなら、
 * 最初の色は外側の細い縁(文字と同じ色)で、次の色が縁。
 */
const outerLayerSays = (classOf: (x: number, y: number) => 0 | 1 | 2, x0: number, x1: number, y0: number, y1: number): "fill-is-stroke" | "as-is" | null => {
  const votes = [0, 0, 0];
  const scan = (points: [number, number][]) => {
    const runs: { c: 1 | 2; length: number }[] = [];
    let unknown = 0;
    let started = false;
    for (const [x, y] of points) {
      const c = classOf(x, y);
      if (c === 0) {
        if (started && ++unknown > 2) break;
        continue;
      }
      started = true;
      unknown = 0;
      const last = runs[runs.length - 1];
      if (last && last.c === c) last.length++;
      else runs.push({ c, length: 1 });
      if (runs.length >= 3) break;
    }
    if (runs.length < 2) return;
    const [first, second, third] = runs;
    const thinOuter = third && third.c === first.c && first.length * 2 <= second.length;
    votes[thinOuter ? second.c : first.c]++;
  };
  for (let y = y0; y < y1; y++) {
    const row: [number, number][] = [];
    for (let x = x0; x < x1; x++) row.push([x, y]);
    scan(row);
    scan([...row].reverse());
  }
  for (let x = x0; x < x1; x++) {
    const column: [number, number][] = [];
    for (let y = y0; y < y1; y++) column.push([x, y]);
    scan(column);
    scan([...column].reverse());
  }
  if (votes[1] + votes[2] < 10) return null;
  // 縁の色に多く票が入る。AIの答えた「文字の色」に多く入っていれば、入れ替わっている
  if (votes[1] > votes[2] * 1.5) return "fill-is-stroke";
  if (votes[2] > votes[1] * 1.5) return "as-is";
  return null;
};

const FULL_BOX = { xPercent: 50, yPercent: 50, widthPercent: 100, heightPercent: 100 };

/**
 * K-14: タイトルの1行が、縦・横のどこからどこまであるか(%)を画面から測る。
 * 範囲の中の各行で、字の色の画素の2画素以内に縁(か帯)の色がある所を数え、数の多い行が続くかたまりを探して、
 * 目安の縦の位置(expectY)に一番近いかたまりを、その行とする。色の組は、行のふつうの色と、色を変えた言葉の色の両方。
 * AIの答えた箱は字からずれていることが多く(書体を描いて比べた似かたが0.1〜0.2)、字の大きさを86px(正解は54px)と測った。
 */
export const measureTitleLine = (
  pixels: Uint8Array,
  width: number,
  height: number,
  region: { x0: number; x1: number; y0: number; y1: number },
  pairs: [string, string][],
  expectY: number,
  /** 伸ばす時に字の色として足す組。vertical は縦にも横にも、wide(黒・白など背景にもある色)は横にだけ使う */
  grow: { vertical: [string, string][]; wide: [string, string][] } = { vertical: [], wide: [] },
  /** この高さ(%)より下にあるかたまりだけを探す(前の行と同じ所を2回選ばないように) */
  below = 0
): { top: number; bottom: number; left: number; right: number } | null => {
  const toRgbPairs = (list: [string, string][]) =>
    list.map(([fill, edge]) => [hexToRgb(fill), hexToRgb(edge)] as const).filter(([fill, edge]) => distance(fill, edge) >= 60);
  const rgbPairs = toRgbPairs(pairs);
  if (rgbPairs.length === 0) return null;
  const verticalPairs = [...rgbPairs, ...toRgbPairs(grow.vertical)];
  const widePairs = [...verticalPairs, ...toRgbPairs(grow.wide)];
  const px = (percent: number, size: number) => Math.max(0, Math.min(size, Math.round((percent / 100) * size)));
  const X0 = px(region.x0, width);
  const X1 = px(region.x1, width);
  const Y0 = px(region.y0, height);
  const Y1 = px(region.y1, height);
  const at = (x: number, y: number): Rgb => {
    const i = (y * width + x) * 3;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  };
  const isPairOf = (list: (readonly [Rgb, Rgb])[], fillTolerance: number) => (x: number, y: number) => {
    const here = at(x, y);
    return list.some(([fill, edge]) => {
      if (distance(here, fill) > fillTolerance) return false;
      for (let d = 1; d <= 2; d++)
        for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < width && yy < height && distance(at(xx, yy), edge) <= 60) return true;
        }
      return false;
    });
  };
  const isPair = isPairOf(rgbPairs, 60);
  const hits: number[][] = [];
  for (let y = Y0; y < Y1; y++) {
    const row: number[] = [];
    for (let x = X0; x < X1; x++) if (isPair(x, y)) row.push(x);
    hits.push(row);
  }
  const minCount = Math.max(3, Math.round((X1 - X0) * 0.01));
  // 数の多い行が続くかたまり(1〜2行の切れ目はつなげる)
  const clusters: { from: number; to: number; ink: number }[] = [];
  let current: { from: number; to: number; ink: number } | null = null;
  hits.forEach((row, i) => {
    if (row.length >= minCount) {
      if (current && i - current.to <= 3) {
        current.to = i;
        current.ink += row.length;
      } else {
        if (current) clusters.push(current);
        current = { from: i, to: i, ink: row.length };
      }
    }
  });
  if (current) clusters.push(current);
  const centerOf = (cluster: { from: number; to: number }) => ((Y0 + (cluster.from + cluster.to) / 2) / height) * 100;
  const tall = clusters.filter((cluster) => cluster.to - cluster.from >= 3 && ((Y0 + cluster.from) / height) * 100 >= below - 0.3);
  if (tall.length === 0) return null;
  const best = tall.reduce((a, b) => (Math.abs(centerOf(a) - expectY) <= Math.abs(centerOf(b) - expectY) ? a : b));
  const xs = hits.slice(best.from, best.to + 1).flat().sort((a, b) => a - b);
  // 左右の端は、はずれの画素を除くため、端から2%の所
  let left = xs[Math.floor(xs.length * 0.02)];
  let right = xs[Math.min(xs.length - 1, Math.ceil(xs.length * 0.98))];
  let from = best.from;
  let to = best.to;
  // 伸ばす: AIが行の色を1色だけ答えた時(「矯正治療(金)どっちがいい？(黒)」を金だけ)や、金のグラデーションの明るい所は、
  // 上の組では拾えない。ほかの行・言葉の色や黒・白も字の色として、色の幅を広げて、見つけた所から続いている所まで上下左右に伸ばす
  if (widePairs.length > rgbPairs.length) {
    const isVertical = isPairOf(verticalPairs, 90);
    const isGrow = isPairOf(widePairs, 90);
    const rowCount = (i: number) => {
      const y = Y0 + i;
      if (y < 0 || y >= height) return 0;
      let count = 0;
      for (let x = left; x <= right; x++) if (isVertical(x, y)) count++;
      return count;
    };
    const span = to - from + 1;
    for (let i = from - 1; i >= best.from - Math.round(span * 0.6) && rowCount(i) >= minCount; i--) from = i;
    for (let i = to + 1; i <= best.to + Math.round(span * 0.6) && rowCount(i) >= minCount; i++) to = i;
    const columns = new Array<number>(width).fill(0);
    for (let i = from; i <= to; i++) for (let x = X0; x < X1; x++) if (isGrow(x, Y0 + i)) columns[x]++;
    const gap = Math.round(width * 0.03);
    const filled = (x: number) => columns[x] >= 2;
    for (let x = left - 1, miss = 0; x >= X0 && miss <= gap; x--) {
      if (filled(x)) {
        left = x;
        miss = 0;
      } else miss++;
    }
    for (let x = right + 1, miss = 0; x < X1 && miss <= gap; x++) {
      if (filled(x)) {
        right = x;
        miss = 0;
      } else miss++;
    }
  }
  return {
    top: ((Y0 + from) / height) * 100,
    bottom: ((Y0 + to + 1) / height) * 100,
    left: (left / width) * 100,
    right: ((right + 1) / width) * 100,
  };
};

/**
 * K-12: 字幕の文字が横のどこからどこまであるか(%)。箱の高さの行で、字の色の画素の2画素以内に縁(か帯)の色がある列を数え、
 * 列が続いている一番広いかたまりの左右の端にする(背景にたまたま同じ色が1列だけあっても数えない)。
 * 型を読む時のAIの見積もりは、ランキングの手本で字幕の幅を70%と答えたが、画面では45%ほどで、字幕が枠に重なった。
 */
export const measureTextSpan = (
  pixels: Uint8Array,
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  fill: string,
  edge: string
): { left: number; right: number } | null => {
  const fillRgb = hexToRgb(fill);
  const edgeRgb = hexToRgb(edge);
  if (distance(fillRgb, edgeRgb) < 60) return null;
  const y0 = Math.max(0, Math.floor(((box.yPercent - box.heightPercent * 0.6) / 100) * height));
  const y1 = Math.min(height, Math.ceil(((box.yPercent + box.heightPercent * 0.6) / 100) * height));
  const near = (x: number, y: number, rgb: Rgb) => {
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
        const i = (yy * width + xx) * 3;
        if (distance([pixels[i], pixels[i + 1], pixels[i + 2]], rgb) <= 60) return true;
      }
    return false;
  };
  const columns: number[] = [];
  for (let x = 0; x < width; x++) {
    let pairs = 0;
    for (let y = y0; y < y1; y++) {
      const i = (y * width + x) * 3;
      if (distance([pixels[i], pixels[i + 1], pixels[i + 2]], fillRgb) <= 60 && near(x, y, edgeRgb)) pairs++;
    }
    columns.push(pairs);
  }
  // 字の間のすき間(字の高さほど)はつなげて、列のかたまりを作る
  const gapLimit = Math.max(4, Math.round((y1 - y0) * 0.6));
  let best: { left: number; right: number; ink: number } | null = null;
  let start = -1;
  let last = -1;
  let ink = 0;
  for (let x = 0; x <= width; x++) {
    const on = x < width && columns[x] >= 2;
    if (on) {
      if (start < 0 || x - last > gapLimit) {
        if (start >= 0 && (!best || ink > best.ink)) best = { left: start, right: last, ink };
        start = x;
        ink = 0;
      }
      last = x;
      ink += columns[x];
    }
    if (x === width && start >= 0 && (!best || ink > best.ink)) best = { left: start, right: last, ink };
  }
  if (!best || best.right - best.left < width * 0.05) return null;
  return { left: (best.left / width) * 100, right: ((best.right + 1) / width) * 100 };
};

/**
 * 箱の中で「文字の色の画素で、2画素以内に縁取り(か帯)の色がある物」が、箱の広さの何割あるか。
 * その見た目の文字がどれだけ写っているかの目安(背景にたまたま同じ色があっても、2色が隣り合っていなければ数えない)。
 */
export const edgePairScore = (
  pixels: Uint8Array,
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  fill: string,
  edge: string,
  tolerance = 60
): number => {
  const fillRgb = hexToRgb(fill);
  const edgeRgb = hexToRgb(edge);
  if (distance(fillRgb, edgeRgb) < 60) return 0;
  const x0 = Math.max(0, Math.floor(((box.xPercent - box.widthPercent / 2) / 100) * width));
  const x1 = Math.min(width, Math.ceil(((box.xPercent + box.widthPercent / 2) / 100) * width));
  const y0 = Math.max(0, Math.floor(((box.yPercent - box.heightPercent / 2) / 100) * height));
  const y1 = Math.min(height, Math.ceil(((box.yPercent + box.heightPercent / 2) / 100) * height));
  if (x1 <= x0 || y1 <= y0) return 0;
  const near = (x: number, y: number, target: Rgb) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = (y * width + x) * 3;
    return distance([pixels[i], pixels[i + 1], pixels[i + 2]], target) <= tolerance;
  };
  let hits = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!near(x, y, fillRgb)) continue;
      let found = false;
      for (let d = 1; d <= 2 && !found; d++) {
        found = near(x + d, y, edgeRgb) || near(x - d, y, edgeRgb) || near(x, y + d, edgeRgb) || near(x, y - d, edgeRgb);
      }
      if (found) hits++;
    }
  }
  return hits / ((x1 - x0) * (y1 - y0));
};

/**
 * AIの答えた文字の箱が上下にずれていたら、文字のある所に合わせる(上下に4%まで動かして、文字の色と縁の色が一番多く並ぶ所)。
 * 箱がずれると、背景の色を測ってしまい、文字の色や縁の色を取り違えたため。
 */
export const alignBox = (
  pixels: Uint8Array,
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  fill: string,
  edge: string | null
) => {
  if (!edge) return box;
  const scoreAt = (dy: number) => edgePairScore(pixels, width, height, { ...box, yPercent: box.yPercent + dy }, fill, edge, 80);
  const current = scoreAt(0);
  let best = { dy: 0, score: current };
  for (let dy = -4; dy <= 4; dy += 0.5) {
    const score = scoreAt(dy);
    if (score > best.score) best = { dy, score };
  }
  // はっきり良くなる時だけ動かす
  return best.score > current * 1.3 && best.score > 0.01 ? { ...box, yPercent: box.yPercent + best.dy } : box;
};

/**
 * カードの下半分で、名前の文字の色の画素がある行の固まりのうち、一番下の物の縦の中心(画面の高さに対する%)。
 * カードの縁の線を数えないように、左右の端の1割と、下の端の3%は見ない。見つからなければ null。
 */
export const measureNameCenter = (
  pixels: Uint8Array,
  width: number,
  height: number,
  card: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  color: string
): number | null => {
  const target = hexToRgb(color);
  const x0 = Math.max(0, Math.floor(((card.xPercent - card.widthPercent * 0.4) / 100) * width));
  const x1 = Math.min(width, Math.ceil(((card.xPercent + card.widthPercent * 0.4) / 100) * width));
  const bottom = Math.min(height - 1, Math.floor(((card.yPercent + card.heightPercent / 2 - 3 * (card.heightPercent / 100)) / 100) * height));
  // 2026-12-13: 名前がカードの上の端のすぐ下にある手本(マウスピース)は、上から2割5分までを先に見る
  const topRow = Math.max(0, Math.floor(((card.yPercent - card.heightPercent / 2 + card.heightPercent * 0.03) / 100) * height));
  const upper = Math.floor(((card.yPercent - card.heightPercent / 4) / 100) * height);
  const middle = Math.max(0, Math.floor((card.yPercent / 100) * height));
  const minInk = Math.max(2, Math.round((x1 - x0) * 0.02));
  const inkRow = (y: number) => {
    let count = 0;
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 3;
      if (distance([pixels[i], pixels[i + 1], pixels[i + 2]], target) <= 60) count++;
    }
    return count >= minInk && count < (x1 - x0) * 0.8;
  };
  let first = -1;
  let last = -1;
  for (let y = topRow; y <= upper; y++) {
    if (inkRow(y)) {
      if (first < 0) first = y;
      last = y;
    } else if (first >= 0 && y - last > 2) break;
  }
  const inLower = Array.from({ length: Math.max(0, bottom - middle) }, (_, i) => middle + i).filter(inkRow).length;
  if (first >= 0 && last < upper && last - first >= height * 0.012 && inLower < last - first) return (((first + last) / 2 + 0.5) / height) * 100;
  let end = -1;
  let start = -1;
  for (let y = bottom; y >= middle; y--) {
    if (inkRow(y)) {
      if (end < 0) end = y;
      start = y;
    } else if (end >= 0 && start - y > 2) {
      break;
    }
  }
  if (end < 0 || end - start < 2) return null;
  return (((start + end) / 2 + 0.5) / height) * 100;
};

// ---------- 型にする ----------

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
/** 1文字の高さ(%)から、文字の大きさ(px)。 */
const fontPx = (charHeightPercent: number, min = 24, max = 200) => Math.round(clamp((charHeightPercent / 100) * 1920, min, max));

const toLook = (raw: RawLook): TemplateTextLook => ({
  fontFamily: raw.fontFamily as CaptionFontFamily,
  color: raw.color.toUpperCase(),
  ...(raw.strokeColor ? { strokeColor: raw.strokeColor.toUpperCase() } : {}),
  ...(raw.bandColor ? { bandColor: raw.bandColor.toUpperCase() } : {}),
  ...(raw.glowColor ? { glowColor: raw.glowColor.toUpperCase() } : {}),
  ...(raw.strokeColor && raw.strokeWidthPx ? { strokeWidthPx: raw.strokeWidthPx } : {}),
  ...(raw.outerStroke ? { outerStroke: { color: raw.outerStroke.color.toUpperCase(), widthPx: raw.outerStroke.widthPx } } : {}),
  ...(raw.sizeScale && Math.abs(raw.sizeScale - 1) > 0.1 ? { sizeScale: Math.round(raw.sizeScale * 100) / 100 } : {}),
});

/** 読み取った答えを、型の形にする(数字を使える範囲に収める)。 */
/** 手本に横書きの字幕が無い時の、字幕の上端(%)。 */
const VERTICAL_CAPTION_TOP = 68;

export const toReferenceTemplate = (raw: ExtractedTemplate, meta: { name: string; referenceIds: string[] }): ReferenceTemplate => {
  const captionSize = toReferenceLayout({ face: null, caption: { topPercent: raw.caption.topPercent, charHeightPercent: raw.caption.charHeightPercent }, title: null, frames: null }).caption?.fontSize ?? "large";
  const captionLook = toLook(raw.caption.look);
  // 板の色があって縁が無い字幕は、AIが縁取り文字と答えていても、板の上の字として扱う
  const onPlate = !!captionLook.bandColor && !captionLook.strokeColor;
  const captionStyle = onPlate ? ("pill" as const) : raw.caption.style;
  const plate = onPlate ? raw.caption.plate : undefined;
  // 縦書きの言葉しか無い手本には、話した言葉の字幕が無い。縦書きの列の幅・位置を字幕に使うと1行2文字になるので、
  // 色と書体だけ手本に合わせ、置き方はふつうの横書き(画面の下寄り・真ん中)にする
  const vertical = raw.caption.vertical;
  const lineHeight = raw.caption.charHeightPercent * 1.3;
  // 字幕の下に見出し・カードがある時は、字幕の下の端を固定して、2行になったら上へ伸ばす(下の物に重ならないように)
  // 見出しが字幕より上にある手本(マウスピースの「食べ歩きが趣味」)では、見出しは字幕の下の物に数えない
  // (数えていたので、字幕の下の端が39%になり、字幕が口の上に重なった。2026-12-13)
  const topic = raw.compare?.topic && raw.compare.topic.yPercent > raw.caption.topPercent ? raw.compare.topic : null;
  const cardTop = raw.compare ? Math.min(raw.compare.yPercent - raw.compare.heightPercent / 2, topic ? topic.yPercent - topic.charHeightPercent : 100) : 100;
  // ランキングで大きく出す写真が字幕の下にあり、横の範囲が字幕と重なる時は、写真の上の端も見る
  // (見ていなかったので、2行の字幕が下へ伸び、2行目が写真の下に隠れた。ランキング正解の30秒「チャーミング…」)
  const popup = raw.frames?.popup;
  const popupTop =
    popup &&
    popup.yPercent - popup.heightPercent / 2 > raw.caption.topPercent &&
    Math.abs(popup.xPercent - raw.caption.xPercent) < (popup.widthPercent + raw.caption.maxWidthPercent) / 2
      ? popup.yPercent - popup.heightPercent / 2
      : 100;
  const objectBelow = Math.min(cardTop, popupTop);
  const captionBottom = raw.caption.topPercent + lineHeight * Math.max(1, Math.round(raw.caption.lines));
  const kind = raw.kind === "ranking" && !raw.frames ? "none" : raw.kind === "compare" && !raw.compare ? "none" : raw.kind;
  const titleFont = fontPx(raw.title.charHeightPercent, 28, 120);
  // 2026-12-08 MASAKIさん: 通常テロップの2つ目の見た目(normal の印)は、強調に入れず、字幕の見た目の1つとして分けて記録する
  const normalVariants = raw.emphasisStyles
    .filter((style) => style.normal)
    .map((style) => ({
      textColor: style.look.color.toUpperCase(),
      edgeColor: (style.look.strokeColor ?? style.look.bandColor)?.toUpperCase() ?? null,
      fontFamily: style.look.fontFamily as CaptionFontFamily,
      examples: [...style.role.matchAll(/「([^」]+)」/g)].map((match) => match[1].replace(/\n/g, "")).slice(0, 3),
    }));
  const measuredEmphasis = raw.emphasisStyles.filter((style) => !style.normal).map((style) => ({
    role: style.role.trim() || "話の要点",
    fontFamily: style.look.fontFamily as CaptionFontFamily,
    textColor: style.look.color.toUpperCase(),
    bandColor: style.look.bandColor ? style.look.bandColor.toUpperCase() : null,
    ...(style.look.strokeColor ? { strokeColor: style.look.strokeColor.toUpperCase() } : {}),
    ...(style.look.glowColor ? { glowColor: style.look.glowColor.toUpperCase() } : {}),
    // EC-9: 手本から測った強調の大きさ(基本の字幕に対する倍)
    ...(style.scale && Math.abs(style.scale - 1) > 0.02 ? { scale: Math.round(style.scale * 100) / 100 } : {}),
    // E44: 縁の外側のもう1本の線
    ...(style.outerStroke ? { outerStroke: style.outerStroke } : {}),
  }));
  // 2026-12-02 鈴木さんの②: 強調は手本から読み込んだ見た目だけを使う。同じ見た目をまとめ、ふつうの字幕と同じ見た目は外し、役目(ジャンル)ごとに並べる
  // 2026-12-03: パターン①だけの版では、②の決め(まとめ・ジャンル分け・黄色に逃げない・字幕2色)は入れず、12/2 までの型のまま
  const onlyTemplateLooks = usesTemplateEmphasisOnly();
  const organized = !onlyTemplateLooks ? measuredEmphasis : organizeEmphasisStyles(measuredEmphasis, {
    textColor: captionLook.color,
    edgeColor: raw.caption.style === "pill" ? captionLook.bandColor ?? null : captionLook.strokeColor ?? null,
  });
  // 手本に強調が1つも無い時は、決まった色(以前は黄色い字・黒い縁)にせず、手本のタイトルの1行目の見た目(画素から測った物)を使う。
  // タイトルも無ければ、ふつうの字幕の見た目のまま(手本に無い見た目を作らない)
  const titleLook = raw.title.lines[0] ? toLook(raw.title.lines[0]) : null;
  const emphasisStyles: ReferenceTemplate["emphasisStyles"] =
    organized.length > 0
      ? organized
      : !onlyTemplateLooks
        ? [{ role: "話の要点", fontFamily: captionLook.fontFamily ?? "Noto Sans JP", textColor: "#FFE14D", bandColor: null, strokeColor: "#000000" }]
        : [
          {
            role: titleLook ? "【その他】話の要点(手本に強調が無いので、手本のタイトルの見た目)" : "【その他】話の要点(手本に強調が無いので、ふつうの字幕の見た目)",
            fontFamily: (titleLook?.fontFamily ?? captionLook.fontFamily ?? "Noto Sans JP") as CaptionFontFamily,
            textColor: titleLook?.color ?? captionLook.color,
            bandColor: titleLook ? titleLook.bandColor ?? null : raw.caption.style === "pill" ? captionLook.bandColor ?? null : null,
            ...((titleLook ? titleLook.strokeColor : captionLook.strokeColor) ? { strokeColor: (titleLook ? titleLook.strokeColor : captionLook.strokeColor)! } : {}),
          },
        ];
  return {
    name: meta.name,
    referenceIds: meta.referenceIds,
    kind,
    ...(raw.face && raw.face.heightPercent >= 3 ? { face: raw.face } : {}),
    caption: {
      topPercent: vertical ? VERTICAL_CAPTION_TOP : (plate?.topPercent ?? raw.caption.topPercent),
      ...(vertical ? { fromVertical: true } : {}),
      ...(plate ? { box: { widthPercent: Math.round((plate.rightPercent - plate.leftPercent) * 10) / 10, heightPercent: plate.heightPercent, radiusPx: 0 } } : {}),
      // K-11: 下に見出し・カードがある時は、いつも下の端を固定する(測った字幕が見出しに近い時に固定せず、2行の字幕が見出しに重なった)
      ...(objectBelow < 100 && !vertical ? { bottomPercent: Math.round(Math.min(captionBottom, objectBelow - 1) * 10) / 10 } : {}),
      xPercent: vertical ? 50 : plate ? Math.round(((plate.leftPercent + plate.rightPercent) / 2) * 10) / 10 : clamp(raw.caption.xPercent, 15, 85),
      maxWidthPercent: vertical ? 80 : plate ? Math.round((plate.rightPercent - plate.leftPercent) * 10) / 10 : clamp(raw.caption.maxWidthPercent, 30, 96),
      fontSize: vertical ? ("xlarge" as const) : captionSize,
      // 段階(特大など)の大きさと、手本から測った字の高さが1割以上違う時は、その倍率(日韓の手本は字の画素が4.1%で、特大の3.65%より大きかった)。
      // 測った高さは「字の画素の高さ ÷ INK_RATIO」。描いた字幕では、字の画素の高さが字の大きさの約94%(生成の実測)
      ...(() => {
        if (vertical) return {};
        const wantedPx = ((raw.caption.charHeightPercent * INK_RATIO) / RENDERED_INK_RATIO / 100) * 1920;
        const ratio = wantedPx / (48 * CAPTION_FONT_SIZE_SCALE[captionSize]);
        return Math.abs(ratio - 1) >= 0.05 ? { sizeScale: Math.round(clamp(ratio, 0.7, 1.6) * 100) / 100 } : {};
      })(),
      fontFamily: captionLook.fontFamily ?? "Noto Sans JP",
      style: captionStyle,
      textColor: captionLook.color,
      accentColor: captionStyle === "pill" ? captionLook.bandColor ?? "#000000" : captionLook.strokeColor ?? "#000000",
      ...(normalVariants.length > 0 ? { variants: normalVariants } : {}),
      // 2026-12-08 MASAKIさん: 大事な言葉や数字だけ色を変える所も、通常テロップの見た目として記録する(色は使う時に決めた5色へ寄せる)
      ...(raw.caption.accentWords && raw.caption.accentWords.color.toUpperCase() !== captionLook.color
        ? { accentWords: { color: raw.caption.accentWords.color.toUpperCase(), when: raw.caption.accentWords.when.trim() } }
        : {}),
    },
    emphasisStyles,
    title: {
      align: raw.title.align,
      xPercent: raw.title.xPercent,
      yPercent: raw.title.yPercent,
      fontSizePx: titleFont,
      maxWidthPercent: clamp(raw.title.maxWidthPercent, 20, 96),
      lineCount: clamp(raw.title.lines.length, 1, 3),
      // タイトルの後ろに端から端までの帯がある時は、行ごとの帯は描かない(帯が二重になるため)
      lines: raw.title.lines.map((line, index) => {
        const look = toLook(line);
        if (raw.title.band && raw.title.band.heightPercent >= 1) delete look.bandColor;
        // K-11: 行の中で一部の言葉だけ色を変える(行のふつうの色と同じ物は外す)
        const parts = raw.title.wordColors
          .filter(
            (word) =>
              Math.round(word.line) === index + 1 &&
              (word.color.toUpperCase() !== look.color || (word.strokeColor ?? "").toUpperCase() !== (look.strokeColor ?? "").toUpperCase())
          )
          .slice(0, 4)
          .map((word) => ({ role: word.role.trim() || "強調する言葉", color: word.color.toUpperCase(), ...(word.strokeColor ? { strokeColor: word.strokeColor.toUpperCase() } : {}) }));
        return parts.length > 0 ? { ...look, parts } : look;
      }),
      ...(raw.title.wording.trim() ? { wording: raw.title.wording.trim() } : {}),
      ...(raw.title.band && raw.title.band.heightPercent >= 1 ? { band: raw.title.band } : {}),
      ...(raw.title.columns?.length ? { columns: raw.title.columns } : {}),
      ...(raw.title.seconds ? { seconds: raw.title.seconds } : {}),
      ...(raw.title.intro && raw.title.intro.seconds >= 0.3
        ? {
            intro: {
              seconds: clamp(raw.title.intro.seconds, 0.5, 5),
              xPercent: raw.title.intro.xPercent,
              yPercent: raw.title.intro.yPercent,
              fontSizePx: fontPx(raw.title.intro.charHeightPercent, 40, 160),
            },
          }
        : {}),
    },
    ...(kind === "ranking" && raw.frames
      ? {
          frames: {
            xPercent: raw.frames.xPercent,
            widthPercent: clamp(raw.frames.widthPercent, 10, 90),
            topPercent: raw.frames.topPercent,
            bottomPercent: Math.max(raw.frames.topPercent + 10, raw.frames.bottomPercent),
            gapPercent: clamp(raw.frames.gapPercent, 0, 6),
            maxHeightPercent: clamp(
              (raw.frames.bottomPercent - raw.frames.topPercent - raw.frames.gapPercent * (Math.max(1, raw.frames.count) - 1)) / Math.max(1, raw.frames.count),
              5,
              30
            ),
            defaultCount: clamp(Math.round(raw.frames.count), 2, 10),
            shape: {
              ...(raw.frames.borderColor ? { borderColor: raw.frames.borderColor.toUpperCase() } : {}),
              borderWidthPx: clamp(Math.round(raw.frames.borderWidthPx), 0, 20),
              ...(raw.frames.fillColor ? { fillColor: raw.frames.fillColor.toUpperCase() } : {}),
              fillOpacity: 1,
              cornerRadiusPx: clamp(Math.round(raw.frames.cornerRadiusPx), 0, 60),
            },
            number: {
              format: raw.frames.numberFormat.includes("{n}") ? raw.frames.numberFormat : "{n}位",
              fontSizePx: fontPx(raw.frames.numberCharHeightPercent, 24, 90),
              looks: raw.frames.numberLooks.map(toLook),
            },
            content: raw.frames.content,
            label: { fontSizePx: fontPx(raw.frames.label.charHeightPercent, 24, 90), look: toLook(raw.frames.label.look) },
            ...(raw.frames.popup && raw.frames.popup.widthPercent >= 10
              ? {
                  popup: {
                    xPercent: raw.frames.popup.xPercent,
                    yPercent: raw.frames.popup.yPercent,
                    widthPercent: raw.frames.popup.widthPercent,
                    heightPercent: raw.frames.popup.heightPercent,
                    seconds: clamp(raw.frames.popup.seconds, 0.6, 25),
                    ...(raw.frames.popup.itemSeconds?.length ? { itemSeconds: raw.frames.popup.itemSeconds.map((v) => clamp(v, 0.5, 40)) } : {}),
                    ...(raw.frames.popup.nameUntilNext !== undefined ? { nameUntilNext: raw.frames.popup.nameUntilNext } : {}),
                    name: {
                      fontSizePx: fontPx(raw.frames.popup.name.charHeightPercent, 24, 100),
                      look: toLook(raw.frames.popup.name.look),
                      yPercent: raw.frames.popup.name.yPercent,
                    },
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(kind === "compare" && raw.compare
      ? {
          compare: {
            row: {
              yPercent: raw.compare.yPercent,
              heightPercent: clamp(raw.compare.heightPercent, 5, 50),
              leftPercent: raw.compare.leftPercent,
              rightPercent: Math.max(raw.compare.leftPercent + 20, raw.compare.rightPercent),
              gapPercent: clamp(raw.compare.gapPercent, 0, 10),
            },
            shape: {
              ...(raw.compare.borderColor ? { borderColor: raw.compare.borderColor.toUpperCase() } : {}),
              borderWidthPx: clamp(Math.round(raw.compare.borderWidthPx), 0, 20),
              ...(raw.compare.fillColor ? { fillColor: raw.compare.fillColor.toUpperCase() } : {}),
              fillOpacity: 1,
              cornerRadiusPx: clamp(Math.round(raw.compare.cornerRadiusPx), 0, 60),
            },
            content: raw.compare.content,
            name: {
              fontSizePx: fontPx(raw.compare.name.charHeightPercent, 24, 100),
              look: toLook(raw.compare.name.look),
              // 名前がカードの上の方にある手本もある(前は真ん中までで止めていた)
              fromBottomPercent: clamp(raw.compare.name.fromBottomPercent, 1, raw.compare.heightPercent * 0.97),
            },
            ...(raw.compare.cards?.length ? { cards: raw.compare.cards } : {}),
            ...(raw.compare.contentText
              ? { contentText: { fontSizePx: fontPx(raw.compare.contentText.charHeightPercent, 24, 110), look: toLook(raw.compare.contentText.look) } }
              : {}),
            ...(raw.compare.topic
              ? {
                  topic: {
                    xPercent: raw.compare.topic.xPercent,
                    yPercent: raw.compare.topic.yPercent,
                    fontSizePx: fontPx(raw.compare.topic.charHeightPercent, 24, 100),
                    look: toLook(raw.compare.topic.look),
                  },
                }
              : {}),
            ...(raw.compare.marker
              ? {
                  marker: {
                    color: raw.compare.marker.color.toUpperCase(),
                    strokeWidthPx: clamp(Math.round(raw.compare.marker.strokeWidthPx), 4, 40),
                    ...(raw.compare.marker.diameterRatio ? { diameterRatio: clamp(raw.compare.marker.diameterRatio, 0.3, 1.2) } : {}),
                    ...(raw.compare.marker.centerFromTopRatio !== undefined ? { centerFromTopRatio: clamp(raw.compare.marker.centerFromTopRatio, 0.1, 0.9) } : {}),
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(raw.cta
      ? {
          cta: {
            xPercent: raw.cta.xPercent,
            yPercent: raw.cta.yPercent,
            fontSizePx: fontPx(raw.cta.charHeightPercent, 28, 120),
            look: toLook(raw.cta.look),
            seconds: clamp(raw.cta.seconds, 1, 10),
            maxWidthPercent: clamp(raw.cta.maxWidthPercent, 40, 96),
          },
        }
      : {}),
    ...(raw.emphasisShare !== undefined ? { emphasisShare: raw.emphasisShare } : {}),
    ...(raw.cta && raw.ctaStages && raw.ctaStages.length > 0
      ? {
          ctaStages: raw.ctaStages.map((stage) => ({
            text: stage.text,
            look: toLook(stage.look),
            yPercent: stage.yPercent,
            seconds: stage.seconds,
            // A3: 締めの段ごとに、画面から測った字の大きさ(測れなければ、最後の一言の大きさ)
            ...(stage.charHeightPercent ? { fontSizePx: fontPx(stage.charHeightPercent, 28, 160) } : {}),
          })),
        }
      : {}),
  };
};

/** 文字ごとに、見た目を確かめ直す所の名前と、その見た目・文字の大きさの置き場所。 */
type LookSlot = {
  id: string;
  what: string;
  look: RawLook;
  setLook: (look: RawLook) => void;
  setCharHeight?: (percent: number) => void;
  /** その文字の高さ(%。分かる時だけ)。AIの答えた箱が字より低すぎる時に、箱を広げるのに使う。 */
  charHeight?: number;
};

/**
 * AIが答えた字の箱を直す(EC-5)。箱は中心の位置で答えるよう頼んでいるが、字幕や強調の箱を左端の位置で答えることがあり
 * (x=10・幅80 など)、色を測る所が字幕から外れていた。箱が画面の外にはみ出す時は、左端・上端で答えたとみなして中心に直す。
 * 高さが字の高さより低すぎる時は、字の高さの1.6倍に広げる。
 */
export const fixBox = (
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  charHeight?: number
): { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number } => {
  let { xPercent, yPercent, heightPercent } = box;
  const { widthPercent } = box;
  if (xPercent - widthPercent / 2 < -2 && xPercent + widthPercent / 2 <= 102) xPercent += widthPercent / 2;
  if (yPercent - heightPercent / 2 < -2) yPercent += heightPercent / 2;
  if (charHeight && heightPercent < charHeight * 1.2) heightPercent = charHeight * 1.6;
  return { xPercent, yPercent, widthPercent, heightPercent };
};

const lookSlots = (raw: ExtractedTemplate): LookSlot[] => {
  const slots: LookSlot[] = [
    { id: "caption", what: "ふつうの字幕", look: raw.caption.look, setLook: (look) => (raw.caption.look = look), setCharHeight: (v) => (raw.caption.charHeightPercent = v), charHeight: raw.caption.charHeightPercent },
    ...raw.emphasisStyles.map((style, i) => ({ id: `emphasis${i + 1}`, what: `強調した字幕(${style.role})`, look: style.look, setLook: (look: RawLook) => (style.look = look), charHeight: raw.caption.charHeightPercent * (style.scale || 1) })),
    ...raw.title.lines.map((line, i) => ({
      id: `title${i + 1}`,
      what: `タイトルの${i + 1}行目`,
      look: line,
      setLook: (look: RawLook) => (raw.title.lines[i] = look),
      charHeight: raw.title.charHeightPercent,
      ...(i === 0 ? { setCharHeight: (v: number) => (raw.title.charHeightPercent = v) } : {}),
    })),
  ];
  const frames = raw.frames;
  if (frames) {
    frames.numberLooks.forEach((look, i) =>
      slots.push({
        id: `number${i + 1}`,
        what: `ランキングの枠の${i + 1}番目の番号`,
        look,
        setLook: (next) => (frames.numberLooks[i] = next),
        ...(i === 0 ? { setCharHeight: (v: number) => (frames.numberCharHeightPercent = v) } : {}),
      })
    );
    if (frames.content === "text") slots.push({ id: "label", what: "枠の中の項目名", look: frames.label.look, setLook: (look) => (frames.label.look = look), setCharHeight: (v) => (frames.label.charHeightPercent = v) });
    const popup = frames.popup;
    if (popup) slots.push({ id: "popupName", what: "大きく出した項目の名前", look: popup.name.look, setLook: (look) => (popup.name.look = look), setCharHeight: (v) => (popup.name.charHeightPercent = v) });
  }
  const compare = raw.compare;
  if (compare) {
    slots.push({ id: "name", what: "カードの中の比べる物の名前", look: compare.name.look, setLook: (look) => (compare.name.look = look), setCharHeight: (v) => (compare.name.charHeightPercent = v) });
    const contentText = compare.contentText;
    if (contentText) slots.push({ id: "contentText", what: "カードの中の文字", look: contentText.look, setLook: (look) => (contentText.look = look), setCharHeight: (v) => (contentText.charHeightPercent = v) });
    const topic = compare.topic;
    if (topic) slots.push({ id: "topic", what: "今の話題の見出し", look: topic.look, setLook: (look) => (topic.look = look), setCharHeight: (v) => (topic.charHeightPercent = v) });
  }
  const cta = raw.cta;
  if (cta) slots.push({ id: "cta", what: "最後の一言", look: cta.look, setLook: (look) => (cta.look = look), setCharHeight: (v) => (cta.charHeightPercent = v) });
  // A3: 締めの段も、強調と同じ仕組み(拡大した切り抜きで見直し・色を合わせ・色の重なりの順番で向きを決める)で測り直す
  raw.ctaStages?.forEach((stage, i) =>
    slots.push({ id: `stage${i + 1}`, what: `締めの${i + 1}段目の字幕`, look: stage.look, setLook: (look) => (stage.look = look), setCharHeight: (v) => (stage.charHeightPercent = v) })
  );
  return slots;
};

/** 箱を少し広げる(縁取り・光が切れないように)。 */
const widen = (box: RawLook["box"], ratio = 0.2) => {
  const w = Math.min(100, box.widthPercent * (1 + ratio * 2) + 2);
  const h = Math.min(100, box.heightPercent * (1 + ratio * 2) + 1);
  const x = Math.min(100 - w / 2, Math.max(w / 2, box.xPercent));
  const y = Math.min(100 - h / 2, Math.max(h / 2, box.yPercent));
  return { xPercent: x, yPercent: y, widthPercent: w, heightPercent: h };
};

/** 文字の所を拡大して切り抜いた絵(PNG)。 */
const cropAt = async (file: StyleReferenceFile, seconds: number, box: RawLook["box"]): Promise<Buffer | null> => {
  const area = widen(box);
  const outWidth = 640;
  const outHeight = Math.max(32, Math.min(720, Math.round((outWidth * (area.heightPercent * 16)) / (area.widthPercent * 9) / 2) * 2));
  const seek = file.kind === "video" ? ["-ss", String(seconds)] : [];
  const crop = `crop=iw*${(area.widthPercent / 100).toFixed(4)}:ih*${(area.heightPercent / 100).toFixed(4)}:iw*${((area.xPercent - area.widthPercent / 2) / 100).toFixed(4)}:ih*${((area.yPercent - area.heightPercent / 2) / 100).toFixed(4)}`;
  const result = await callFf("ffmpeg", [
    "-v", "error", ...seek, "-i", file.absolutePath, "-frames:v", "1", "-vf", `${crop},scale=${outWidth}:${outHeight}`, "-pix_fmt", "rgb24", "-c:v", "rawvideo", "-f", "image2pipe", "-",
  ]);
  const pixels = new Uint8Array(result.stdout as unknown as Buffer);
  if (pixels.length < outWidth * outHeight * 3) return null;
  return encodePng(pixels, outWidth, outHeight);
};

export const LOOK_CHECK_PROMPT = (slots: { id: string; what: string }[]) => `
上は、見た目の手本の文字を、1つずつ拡大して切り抜いた絵です(【名前】の次の絵)。それぞれの文字の見た目を、よく見て答えてください。
${slots.map((slot) => `- ${slot.id}: ${slot.what}`).join("\n")}

- color: 字の線の内側(真ん中)の色。strokeColor: その外側を囲む縁の色(無ければnull)。2つを取り違えない。
  例: 黄色い字を黒い太い縁が囲んでいれば color=黄・strokeColor=黒。黒い字を白い縁が囲んでいれば color=黒・strokeColor=白。
  縁が二重(内側の縁と外側の縁)の時は、内側の縁を strokeColor、外側を glowColor にする。
- bandColor: 文字の後ろの帯・板の色(無ければnull)。glowColor: 文字の周りの光・にじみ・影の色(無ければnull)。
- fontFamily: 次から一番近い書体: ${FONT_HINTS}
  明朝体(Noto Serif JP など)は縦の線が太く横の線が細く、線の終わりに三角の飾りがある。丸ゴシック(M PLUS Rounded 1c)は線の端が丸い。
  飾りや崩しの無い、ふつうの太いゴシックは Noto Sans JP(標準ゴシック)。ポップな書体(Mochiy Pop One・Reggae One・Potta One・Dela Gothic One など)は、
  字の形が丸く崩してある・極端に太い・飾りがある、とはっきり分かる時だけ選ぶ(太い縁取りが付いているだけなら、ふつうのゴシック)。
- found: 切り抜きに、その文字がはっきり写っていれば true(写っていない・別の物が写っている時は false)。
- text: 切り抜きに写っている文字(写っているまま。改行・空白は入れない。読めなければ空)。
色は #RRGGBB。切り抜きごとに、id を付けて答えてください。
`.trim();

/** 箱の中で、その色に近い(距離40未満)画素の割合。 */
export const shareInBox = (pixels: Uint8Array, width: number, height: number, box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number }, hex: string): number => {
  const target = hexToRgb(hex);
  const x0 = Math.max(0, Math.floor(((box.xPercent - box.widthPercent / 2) / 100) * width));
  const x1 = Math.min(width, Math.ceil(((box.xPercent + box.widthPercent / 2) / 100) * width));
  const y0 = Math.max(0, Math.floor(((box.yPercent - box.heightPercent / 2) / 100) * height));
  const y1 = Math.min(height, Math.ceil(((box.yPercent + box.heightPercent / 2) / 100) * height));
  let near = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 3;
      if (distance([pixels[i], pixels[i + 1], pixels[i + 2]], target) < 40) near++;
    }
  return near / Math.max(1, (x1 - x0) * (y1 - y0));
};

/**
 * 順位の数字の見た目の組(字と縁)のうち、半分を超える組に出てくる色(縁の色として共通の物)。無ければ null。
 * ランキングの手本2本とも、縁はどの順位も白で、字が金・銀・銅・黒と変わる。
 */
export const commonStrokeOf = (looks: { color: string; strokeColor?: string | null }[]): string | null => {
  const pairs = looks.filter((look) => look.strokeColor).map((look) => [look.color, look.strokeColor!]);
  if (pairs.length < 2) return null;
  const candidates = pairs.flat();
  const countOf = (candidate: string) => pairs.filter((pair) => pair.some((c) => distance(hexToRgb(c), hexToRgb(candidate)) < 60)).length;
  let best: { color: string; count: number } | null = null;
  for (const candidate of candidates) {
    const count = countOf(candidate);
    if (!best || count > best.count) best = { color: candidate, count };
  }
  if (!best || best.count * 2 <= pairs.length) return null;
  // 同じ数だけ出てくる別の色があれば、どちらが縁か決められない(白い字・黒い縁と黒い字・白い縁の2組など)
  const tie = candidates.some((c) => distance(hexToRgb(c), hexToRgb(best!.color)) >= 60 && countOf(c) === best!.count);
  return tie ? null : best.color;
};

/**
 * 縁(strokeHex)に上下左右とも囲まれた画素のうち、いちばん多い色(そのまわり距離50以内の平均)を、字の中の色とする。
 * 囲まれた画素が少ない(10未満)時は null。順位の数字は小さく、銅の字(ランキングの手本の3位)の画素は茶色の近い色に割れて
 * 多い色(3%以上)に入らず、AIの答えが背景の灰に寄せられていた。縁の内側だけを数えれば、背景は入らない。
 */
export const measureEnclosedFill = (
  pixels: Uint8Array,
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  strokeHex: string
): { color: string; count: number } | null => {
  const stroke = hexToRgb(strokeHex);
  const x0 = Math.max(0, Math.floor(((box.xPercent - box.widthPercent / 2) / 100) * width));
  const x1 = Math.min(width, Math.ceil(((box.xPercent + box.widthPercent / 2) / 100) * width));
  const y0 = Math.max(0, Math.floor(((box.yPercent - box.heightPercent / 2) / 100) * height));
  const y1 = Math.min(height, Math.ceil(((box.yPercent + box.heightPercent / 2) / 100) * height));
  const at = (x: number, y: number): Rgb => {
    const i = (y * width + x) * 3;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  };
  const reach = Math.max(4, Math.round((y1 - y0) * 0.5));
  const hits = (x: number, y: number, dx: number, dy: number) => {
    for (let k = 1; k <= reach; k++) {
      const xx = x + dx * k;
      const yy = y + dy * k;
      if (xx < 0 || yy < 0 || xx >= width || yy >= height) return false;
      if (distance(at(xx, yy), stroke) < 60) return true;
    }
    return false;
  };
  const inside: Rgb[] = [];
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const rgb = at(x, y);
      // 縁と字の境目の混ざった色は数えない
      if (distance(rgb, stroke) < 120) continue;
      if (hits(x, y, 1, 0) && hits(x, y, -1, 0) && hits(x, y, 0, 1) && hits(x, y, 0, -1)) inside.push(rgb);
    }
  if (inside.length < 10) return null;
  let center = inside[0];
  let most = 0;
  for (let i = 0; i < inside.length; i += 3) {
    const n = inside.filter((other) => distance(other, inside[i]) < 50).length;
    if (n > most) {
      most = n;
      center = inside[i];
    }
  }
  const near = inside.filter((other) => distance(other, center) < 50);
  const mean = [0, 1, 2].map((k) => near.reduce((sum, rgb) => sum + rgb[k], 0) / near.length) as Rgb;
  return { color: rgbToHex(mean), count: near.length };
};

/**
 * 範囲(画面に対する%)の中で、字の色(どれか)に近い画素が3つ以上ある行の、一番上から一番下までの高さ(%)。無ければ null。
 * タイトルの行の範囲には、縁や外側の線が入っている時と入っていない時がある(日韓の正解は入り、ランキングの正解は入らない)ので、
 * 縁の太さを引くのでなく、字の色の画素そのものの高さを数える。
 */
export const measureFillHeight = (
  pixels: Uint8Array,
  width: number,
  height: number,
  extent: { top: number; bottom: number; left: number; right: number },
  fills: string[]
): number | null => {
  const targets = fills.map(hexToRgb);
  const x0 = Math.max(0, Math.floor((extent.left / 100) * width));
  const x1 = Math.min(width, Math.ceil((extent.right / 100) * width));
  const y0 = Math.max(0, Math.floor(((extent.top - 0.5) / 100) * height));
  const y1 = Math.min(height, Math.ceil(((extent.bottom + 0.5) / 100) * height));
  let first = -1;
  let last = -1;
  for (let y = y0; y < y1; y++) {
    let count = 0;
    for (let x = x0; x < x1 && count < 3; x++) {
      const i = (y * width + x) * 3;
      const rgb: Rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
      if (targets.some((target) => distance(rgb, target) < 55)) count++;
    }
    if (count >= 3) {
      if (first < 0) first = y;
      last = y;
    }
  }
  return first < 0 ? null : ((last - first + 1) / height) * 100;
};

/**
 * 字の後ろの帯の高さ(画面に対する%)。箱の真ん中の行から上下へ、帯の色が行の1/4以上ある行が続く所を数える。無ければ null。
 * 帯の中の字の高さは、横の線の多い字だと縦に続く画素が短く、小さく測れた(ランキングの正解の名前「八重歯」が48px・手本は67px)ので、
 * 帯の高さから字の大きさを出すのに使う。
 */
export const measureBandHeight = (
  pixels: Uint8Array,
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  bandColor: string
): number | null => {
  const band = hexToRgb(bandColor);
  const x0 = Math.max(0, Math.floor(((box.xPercent - box.widthPercent / 2) / 100) * width));
  const x1 = Math.min(width, Math.ceil(((box.xPercent + box.widthPercent / 2) / 100) * width));
  const bandRow = (y: number) => {
    let n = 0;
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 3;
      if (distance([pixels[i], pixels[i + 1], pixels[i + 2]], band) < 60) n++;
    }
    // 字のある行は帯の色が字で隠れるので、箱の幅の8%あれば帯の行とする(1/4にすると、字のある行で帯が途切れた)
    return n >= Math.max(4, (x1 - x0) * 0.08);
  };
  const center = Math.round((box.yPercent / 100) * height);
  const reach = Math.round((box.heightPercent / 100) * height * 1.5);
  if (center < 0 || center >= height || !bandRow(center)) return null;
  let top = center;
  let bottom = center;
  while (top - 1 >= Math.max(0, center - reach) && bandRow(top - 1)) top--;
  while (bottom + 1 < Math.min(height, center + reach) && bandRow(bottom + 1)) bottom++;
  return ((bottom - top + 1) / height) * 100;
};

/** 描いた帯の高さは、字の大きさの何倍か(行の高さ1.2 + 上下の余白0.12emずつ。TextOverlays と同じ)。 */
const BAND_HEIGHT_RATIO = 1.44;

/** ふつうの文字の、字の高さに対する文字の大きさ(漢字は字の大きさの約88%の高さで描かれる)。 */
const INK_RATIO = 0.88;
/** 描いた字幕(縁取り文字)で、字の色の画素の高さが字の大きさの何倍になるか(生成した動画で測った値)。 */
const RENDERED_INK_RATIO = 0.94;

/**
 * 文字の色の画素が縦に続く所の高さ(画面の高さに対する%)を測る。行ごとに、文字の色の画素がある所をつなげ、
 * その長さの真ん中の値を、字の高さとする。測れなければ null。
 */
export const measureInkHeight = (
  pixels: Uint8Array,
  width: number,
  height: number,
  box: RawLook["box"],
  color: string,
  /** 文字のすぐ外側の色(縁取りか帯)。あれば、そのすぐそばにある文字の色の画素だけを数える(後ろの白い物などを文字と数えないように)。 */
  edgeColor?: string | null,
  /** 外側の色が帯(字の後ろの箱)の時。帯の行の中だけで字を数える(帯のすぐ外の黒い服などを字と数えないように) */
  edgeIsBand = false
): number | null => {
  const target = hexToRgb(color);
  const edge = edgeColor ? hexToRgb(edgeColor) : null;
  let x0 = Math.max(0, Math.floor(((box.xPercent - box.widthPercent / 2) / 100) * width));
  let x1 = Math.min(width, Math.ceil(((box.xPercent + box.widthPercent / 2) / 100) * width));
  const area = widen(box, 0.1);
  let y0 = Math.max(0, Math.floor(((area.yPercent - area.heightPercent / 2) / 100) * height));
  let y1 = Math.min(height, Math.ceil(((area.yPercent + area.heightPercent / 2) / 100) * height));
  const at = (x: number, y: number): Rgb => {
    const i = (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 3;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  };
  if (edge && edgeIsBand) {
    // 帯の色が行の1/4以上ある行が続く所(箱の真ん中を含む)を帯とし、その内側(上下1行ずつ除く)だけを見る
    const bandRow = (y: number) => {
      let n = 0;
      for (let x = x0; x < x1; x++) if (distance(at(x, y), edge) < 60) n++;
      return n >= (x1 - x0) * 0.25;
    };
    const center = Math.round((box.yPercent / 100) * height);
    if (bandRow(center)) {
      let top = center;
      let bottom = center;
      while (top - 1 >= y0 - 20 && top - 1 >= 0 && bandRow(top - 1)) top--;
      while (bottom + 1 < Math.min(height, y1 + 20) && bandRow(bottom + 1)) bottom++;
      y0 = top + 1;
      y1 = bottom;
      // 横も帯の中だけにする: 帯の行のうち、帯の色が左右の端にある所までを帯の幅とする
      let left = x1;
      let right = x0;
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++)
          if (distance(at(x, y), edge) < 60) {
            left = Math.min(left, x);
            right = Math.max(right, x);
          }
      if (right > left) {
        x0 = left + 1;
        x1 = right;
      }
    }
  }
  const REACH = 4;
  const nearEdge = (x: number, y: number) => {
    if (!edge) return true;
    for (let d = 1; d <= REACH; d++) {
      if (distance(at(x - d, y), edge) < 60 || distance(at(x + d, y), edge) < 60 || distance(at(x, y - d), edge) < 60 || distance(at(x, y + d), edge) < 60) return true;
    }
    return false;
  };
  // 薄い色の字(ピンクなど)では、縁の外側の白い線を字と数えない(看護師の「完璧」で、白い線まで入れて5.3%を7.3%と測った)
  const pale = Math.min(...target) < 225 && Math.min(...target) > 150;
  const isInk = (rgb: Rgb) => distance(rgb, target) < 55 && !(pale && Math.min(...rgb) >= 235);
  const minCount = Math.max(2, Math.round((x1 - x0) * 0.02));
  const rows: boolean[] = [];
  for (let y = y0; y < y1; y++) {
    let count = 0;
    for (let x = x0; x < x1; x++) {
      if (isInk(at(x, y)) && nearEdge(x, y)) count++;
    }
    rows.push(count >= minCount);
  }
  const runs: number[] = [];
  let run = 0;
  let gap = 0;
  for (const on of [...rows, false, false]) {
    if (on) {
      run += gap + 1;
      gap = 0;
    } else if (run > 0 && gap < 1) {
      gap++;
    } else {
      if (run >= 4) runs.push(run);
      run = 0;
      gap = 0;
    }
  }
  if (runs.length === 0) return null;
  const sorted = [...runs].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return (median / height) * 100;
};

/**
 * テロップのジャンル(役目)。字幕の調べでAIが字幕ごとに1つ選ぶ(2026-12-02 鈴木さん「ジャンルごとに分けたい」)。
 * 強調の見た目は、このジャンルを先頭に付けた役目で型に入り、工程10でAIが字幕ごとにどの見た目を使うかを選ぶ時に見る。
 */
export const TELOP_GENRES = [
  "ふつうの字幕",
  "人物名・固有名詞",
  "項目の名前",
  "数字・金額・期間",
  "強み・おすすめ",
  "問いかけ・疑問",
  "否定・注意",
  "驚き・感情",
  "結論・決め台詞",
  "呼びかけ・案内",
  "その他",
] as const;

const SERIF = new Set<string>(["Noto Serif JP", "Shippori Mincho"]);
const hexDistance = (a: string, b: string) => {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]);
};
const nearHex = (a: string | null | undefined, b: string | null | undefined, limit = 60) => (!a || !b ? !a && !b : hexDistance(a, b) <= limit);

/** 役目の文から、先頭のジャンルを取り出す(一覧に無ければ「その他」)。 */
export const genreOf = (role: string): string => {
  const head = role.replace(/^【([^】]+)】/, "$1");
  return TELOP_GENRES.find((genre) => head.startsWith(genre)) ?? "その他";
};

/**
 * 型の強調の見た目を整理する(鈴木さんの②)。
 * - 字・縁(帯)の色が近く(差60以内)、明朝かどうか・光の有無が同じ物は1つにまとめる(役目は「・」でつなぐ)
 * - ふつうの字幕と同じ字・縁の物は、強調ではないので外す
 * - 役目の先頭に【ジャンル】を付け、ジャンルの一覧の順に並べる(1つ目はふだん使う物なので、一番多く出た物を先頭のまま残す)
 */
export const organizeEmphasisStyles = <T extends { role: string; fontFamily: string; textColor: string; bandColor: string | null; strokeColor?: string; glowColor?: string }>(
  styles: T[],
  caption: { textColor: string; edgeColor: string | null }
): T[] => {
  const merged: T[] = [];
  for (const style of styles) {
    const edge = style.bandColor ?? style.strokeColor ?? null;
    if (nearHex(style.textColor, caption.textColor) && nearHex(edge, caption.edgeColor)) continue;
    // ふつうの字幕を字と縁の逆向きに測っただけの物も外す(ランキングの手本で、水色の字・白い縁を、白い字・水色の縁と測った)
    if (caption.edgeColor && nearHex(style.textColor, caption.edgeColor) && nearHex(edge, caption.textColor)) continue;
    const same = merged.find(
      (other) =>
        SERIF.has(other.fontFamily) === SERIF.has(style.fontFamily) &&
        !!other.glowColor === !!style.glowColor &&
        !!other.bandColor === !!style.bandColor &&
        nearHex(other.textColor, style.textColor) &&
        nearHex(other.bandColor ?? other.strokeColor ?? null, edge)
    );
    if (same) {
      const genres = [...new Set([genreOf(same.role), genreOf(style.role)].filter((genre) => genre !== "ふつうの字幕"))];
      if (genres.length > 1 && !same.role.includes(genreOf(style.role))) same.role = `${same.role}・${style.role.replace(/^【[^】]+】/, "")}`;
      continue;
    }
    merged.push({ ...style });
  }
  const labeled = merged.map((style) => (style.role.startsWith("【") ? style : { ...style, role: `【${genreOf(style.role)}】${style.role}` }));
  const [first, ...rest] = labeled;
  const order = (style: T) => TELOP_GENRES.indexOf(genreOf(style.role) as (typeof TELOP_GENRES)[number]);
  return first ? [first, ...rest.sort((a, b) => order(a) - order(b))] : [];
};

/** 字幕の数え方の指示文。 */
export const CAPTION_SURVEY_PROMPT = (times: number[]) => `
上は、見た目の手本の動画から、字幕が出る所を1秒ごとに切り抜いた絵です(【秒数】の次の絵。${times.length}枚)。
絵を1枚ずつ順に見て、写っている字幕(話した言葉の文字)を、絵ごとに1つずつ答えてください。グループに分けなくてよい(見た目が同じかどうかは、ツールが画面から測って分ける)。
- 字幕が写っていない絵、TikTokのロゴ・投稿者名だけの絵は答えに入れない。タイトル・枠の中の文字・見出しの帯も字幕ではない(話した言葉の字幕だけ)。
- 1枚の絵に見た目の違う字幕が2つあれば、文字の大きい方を1つだけ答える。
- text は、2行の字幕なら2行とも、改行(\n)でつないで全部書く(1行目だけにしない)。
- 絵ごとに: seconds(その絵の秒数)、text(写っている文字のまま)、role(どんな言葉か。次のジャンルから1つだけ、そのまま書く: ${TELOP_GENRES.map((genre) => `「${genre}」`).join("")})、
  look(fontFamily・color・strokeColor・bandColor・glowColor)、box(その絵の中での字幕の箱。絵の幅・高さに対する%)。
- color は字の線の内側(真ん中)の色、strokeColor はその外側を囲む縁の色(取り違えない)。縁が二重なら、内側の縁を strokeColor、外側を glowColor。
  字のまわりにぼんやり広がる光・影があれば、その色を glowColor(無ければ null)。字の色が濃淡(グラデーション)なら、一番多い色を color。
- role の「ふつうの字幕」は、話した言葉をそのまま流している字幕(色・縁が場面によって違っても、目立たせるためではなく、文字の大きさがいつもの字幕と同じ物)。
  いつもの字幕より大きい・目立つ色や光で、言葉を目立たせている物は、ほかのジャンル(強調)にする。
- 書体は次から一番近い物: ${FONT_HINTS}
  飾りや崩しの無い、ふつうの太いゴシックは Noto Sans JP。明朝体は縦の線が太く横の線が細く、線の終わりに三角の飾りがある。丸ゴシックは線の端が丸い。
`.trim();

/**
 * 2026-12-22 MASAKIさん: タイトルとサブタイトルの定義(型を測る時も、この定義で見分ける)。指示文は変えず、別に足す。
 * 型の title はサブタイトル、title.intro はタイトル(サブタイトルと同じ文言を、最初に中心へ大きく出す物)。
 */
export const REFERENCE_TITLE_NOTE = `
${TITLE_SUBTITLE_DEFINITION}
この指示文の title(動画のあいだずっと出ている言葉)は、この定義ではサブタイトルです。intro(冒頭に別の所へ大きく出してから、いつもの所へ動く物)は、この定義ではタイトルです。
- 最初に画面の中心に出ていても、話した言葉をそのまま出している字幕は、タイトルではありません(字幕として数える)。
- 最初に画面の中心に出るタイトルが、後でずっと出ているサブタイトルと違う文言の時は、intro には入れず、note にその事を書いてください。
`.trim();

/** 型を測る前に把握した、手本の音声の内容(2026-12-22 MASAKIさん)。 */
export const referenceSpeechNote = (speech: SpeechGrasp) => `
【先に把握した手本の音声】型を測る前に、この手本の音声を一回聞いて把握した物です。
話の内容: ${speech.summary}
形式: ${{ ranking: "ランキング", list: "項目を順に挙げる", compare: "比べる", other: "その他" }[speech.format]}${speech.format === "ranking" ? `(${{ lowToHigh: "下位から順番に発表", highToLow: "上位から順番に発表", unordered: "順不同で発表", none: "" }[speech.order]})` : ""}
${speech.items.length > 0 ? `挙げた項目(話した順): ${speech.items.map((item) => `${item.name}${item.rank !== null ? `(${item.rank}位)` : ""}`).join("・")}` : ""}
話した言葉と同じ文言の字は字幕です。kind・枠の数(count)・タイトルとサブタイトルの見分けは、この内容と合うように答えてください。
`.trim();

/** 冒頭のタイトルの出し方を聞き直す指示文。 */
export const INTRO_CHECK_PROMPT = (times: number[], title: { xPercent: number; yPercent: number }) => `
上は、見た目の手本の動画の、冒頭の場面の絵です(${times.map((t) => `${t.toFixed(1)}秒`).join("・")})。赤紫の線は5%ごとの目盛り(数字は%)。
この動画のタイトルは、ふだんは横${Math.round(title.xPercent)}%・縦${Math.round(title.yPercent)}%あたりに出ています。
冒頭だけ、タイトル(同じ文言)を、ふだんの所とは別の所(画面の真ん中あたり等)に大きく出していますか。
- 出していれば found=true。seconds=大きく出すのをやめて、ふだんの所に収まる秒数。xPercent・yPercent=大きく出していた時の文字の固まりの中心。charHeightPercent=その時の漢字1文字の高さ(画面の高さに対する%)。
- 冒頭からふだんの所に小さく出ているだけ、または話した言葉の字幕しか出ていなければ found=false(その時の数字は0)。
`.trim();

/**
 * 冒頭に大きく出すタイトルを、最初の数秒の場面だけを見せて確かめる。
 * 全体の型を読む時は、見る物が多くて、冒頭の大きなタイトルを見落とすことがあったため(見落とした時だけ聞き直す)。
 */
const checkIntro = async (raw: ExtractedTemplate, file: StyleReferenceFile, duration: number): Promise<ExtractedTemplate> => {
  if (raw.title.intro || file.kind !== "video" || duration <= 6) return raw;
  const times = [0.3, 1, 1.8, 2.6, 3.5, 5];
  const parts: Part[] = [];
  for (const seconds of times) {
    const png = await stillAt(file, seconds).catch(() => null);
    if (png) parts.push({ text: `【${seconds.toFixed(1)}秒】` }, { inlineData: { mimeType: "image/png", data: png.toString("base64") } });
  }
  if (parts.length === 0) return raw;
  const answer = await askJson({
    model: STEP_MODEL,
    label: "見た目の手本の冒頭のタイトル",
    timeoutMs: EXTRACT_TIMEOUT_MS,
    parts: [{ text: RGB_RULE }, ...parts, { text: INTRO_CHECK_PROMPT(times, raw.title) }, { text: REFERENCE_TITLE_NOTE }],
    schema: obj({ found: { type: Type.BOOLEAN }, seconds: num, xPercent: num, yPercent: num, charHeightPercent: num }),
    parse: z.object({ found: z.boolean(), seconds: positive, xPercent: percent, yPercent: percent, charHeightPercent: percent }),
  }).catch(() => null);
  if (!answer?.found || answer.seconds < 0.3 || answer.charHeightPercent <= 0) return raw;
  // ふだんの所とほとんど同じ所なら、冒頭に別に出しているのではない
  if (Math.abs(answer.yPercent - raw.title.yPercent) < 8) return raw;
  return {
    ...raw,
    title: { ...raw.title, intro: { seconds: answer.seconds, xPercent: answer.xPercent, yPercent: answer.yPercent, charHeightPercent: answer.charHeightPercent } },
  };
};

/** 最後の一言を聞き直す指示文。 */
export const CTA_CHECK_PROMPT = (times: number[]) => `
上は、見た目の手本の動画の、終わりの場面の絵です(${times.map((t) => `${t.toFixed(1)}秒`).join("・")})。赤紫の線は5%ごとの目盛り(数字は%)。
この中に、見ている人への最後の案内の文字(「気になる方はプロフィールのリンクから」「お問い合わせください」「ご予約ください」「公式LINEから」など)が出ていますか。
- 出ていれば found=true。seconds=その文字が初めて写っている絵の秒数、endSeconds=最後に写っている絵の秒数。
  look=その文字の見た目(look.seconds は、その文字がはっきり写っている絵の秒数。look.box は文字の固まりの箱)。
  xPercent・yPercent=文字の固まりの中心。charHeightPercent=漢字1文字の高さ(画面の高さに対する%)。maxWidthPercent=一番長い行の横幅(%)。
- 動画のタイトル、問題や順位の番号、話した言葉をそのまま流しているだけの字幕、TikTokのロゴ・投稿者名・検索の枠は、最後の案内ではない。
- 最後の案内の文字が無ければ found=false(数字は0、文字は空、色はnull)。
`.trim();

/** 型を読んだ時の「最後の一言」の答えが、動画の終わりの場面の物か(看護師の手本では、3秒の「1/8問」を答えた)。 */
export const ctaLooksReal = (cta: { look: { seconds: number }; seconds: number } | null, duration: number): boolean =>
  !!cta && cta.look.seconds >= duration - cta.seconds - 2 && cta.look.seconds <= duration;

/**
 * 最後の一言を、終わりの場面だけを見せて確かめる。全体の型を読む時は見る物が多くて、最後の一言を見落としたり、
 * 別の文字を答えたりするため(2026-12-13 マウスピース・有名人の歯は見落とし、看護師は問題番号を答えた)。答えが終わりの場面の物なら聞き直さない。
 */
const checkCta = async (raw: ExtractedTemplate, file: StyleReferenceFile, duration: number): Promise<ExtractedTemplate> => {
  if (file.kind !== "video" || duration <= 8 || ctaLooksReal(raw.cta, duration)) return raw;
  const times = Array.from({ length: 13 }, (_, i) => Math.round((duration - 6.4 + i * 0.5) * 10) / 10);
  const parts: Part[] = [];
  for (const seconds of times) {
    const png = await stillAt(file, seconds).catch(() => null);
    if (png) parts.push({ text: `【${seconds.toFixed(1)}秒】` }, { inlineData: { mimeType: "image/png", data: png.toString("base64") } });
  }
  const answer = await askJson({
    model: STEP_MODEL,
    label: "見た目の手本の最後の一言",
    timeoutMs: EXTRACT_TIMEOUT_MS,
    parts: [{ text: RGB_RULE }, ...parts, { text: CTA_CHECK_PROMPT(times) }],
    schema: obj({ found: { type: Type.BOOLEAN }, text: str, seconds: num, endSeconds: num, xPercent: num, yPercent: num, charHeightPercent: num, maxWidthPercent: num, look: { ...lookSchema, nullable: true } }),
    parse: z.object({ found: z.boolean(), text: z.string().default(""), seconds: positive, endSeconds: positive, xPercent: percent, yPercent: percent, charHeightPercent: percent, maxWidthPercent: percent, look: lookParse.nullable().catch(null) }),
  }).catch((error: unknown) => {
    console.warn("[exactCopy] 最後の一言を確かめられませんでした", error);
    return null;
  });
  if (!answer) return { ...raw, cta: null };
  const ok = answer.found && answer.look && answer.charHeightPercent > 0 && answer.seconds >= duration - 8;
  console.info(`[exactCopy] 最後の一言を終わりの場面で確かめた: ${ok ? `「${answer.text.replace(/\n/g, "")}」${answer.seconds}〜${answer.endSeconds}秒・縦${answer.yPercent}%` : "無し"}(はじめの答え: ${raw.cta ? `${raw.cta.look.seconds}秒・縦${raw.cta.yPercent}%` : "無し"})`);
  if (!ok || !answer.look) return { ...raw, cta: null };
  return {
    ...raw,
    cta: {
      xPercent: answer.xPercent,
      yPercent: answer.yPercent,
      charHeightPercent: answer.charHeightPercent,
      maxWidthPercent: answer.maxWidthPercent,
      look: answer.look,
      seconds: Math.max(1, Math.round((Math.min(duration, answer.endSeconds + 0.5) - answer.seconds) * 10) / 10),
      start: answer.seconds,
    },
  };
};

/** 1秒ごとに読んだ字幕(AIが答えた見た目と、その秒の画面で測った色)。 */
export type SeenCaption = {
  seconds: number;
  text: string;
  role: string;
  look: Omit<RawLook, "seconds" | "box">;
  box: RawLook["box"];
  /** 測った字の中の色・縁(か帯)の色。測れなければ AIの答えた色。 */
  fill: string;
  edge: string | null;
  /** 画面で2色とも見つかったか。 */
  measured: boolean;
  /** 色の重なりの順番で、どちらが字の中か決まったか。 */
  oriented: boolean;
};

const SERIF_FONTS = new Set<string>(["Noto Serif JP", "Shippori Mincho"]);

/**
 * E40: その秒の切り抜きで、字幕の字の中の色と縁(か帯)の色を測る。
 * AIの答えた色を、字幕の箱の中で実際に多い色に合わせ、どちらが字の中かは色の重なりの順番で決める。
 */
export const measureSeenCaption = (pixels: Uint8Array, width: number, height: number, look: SeenCaption["look"], box: RawLook["box"]) => {
  const guessEdge = look.strokeColor ?? look.bandColor;
  const measured = dominantColors(pixels, width, height, box);
  const found = (guess: string, exclude: Rgb[] = []) => {
    const snapped = snapColor(guess, measured, exclude);
    return measured.some((rgb) => rgbToHex(rgb) === snapped) ? snapped : null;
  };
  const fill = found(look.color);
  const edge = fill && guessEdge ? found(guessEdge, [hexToRgb(fill)]) : null;
  if (!fill || !edge) return { fill: look.color, edge: guessEdge, measured: false, oriented: false };
  const order = look.bandColor ? null : innerColorSays(pixels, width, height, box, fill, edge);
  const [inner, outer] = order === "swap" ? [edge, fill] : [fill, edge];
  return { fill: inner, edge: outer, measured: true, oriented: order !== null };
};

/**
 * E40: 1秒ごとに読んだ字幕を、見た目の同じ物どうしでまとめる(AIにグループ分けさせると、読むたびに分け方が変わり、
 * 白い字に青い縁の「裏側矯正」と、青の濃淡に光の「当グループの強み」を同じグループにする等の取り違えがあったため)。
 * 同じ見た目 = 明朝かどうか・光があるか・帯か縁か が同じで、字の中の色と縁の色が近い。
 * どちらが字の中か両方とも決まっている時は、入れ替わりを認めない(白い字に青い縁と、青い字に白い縁は別)。
 */
export const groupSeenCaptions = (seen: SeenCaption[]): SeenCaption[][] => {
  const near = (a: string | null, b: string | null, limit: number) => (!a || !b ? a === b : distance(hexToRgb(a), hexToRgb(b)) <= limit);
  const sameLook = (a: SeenCaption, b: SeenCaption) => {
    if (SERIF_FONTS.has(a.look.fontFamily) !== SERIF_FONTS.has(b.look.fontFamily)) return false;
    if (!!a.look.glowColor !== !!b.look.glowColor) return false;
    if (!!a.look.bandColor !== !!b.look.bandColor) return false;
    const limit = a.measured && b.measured ? 50 : 70;
    if (near(a.fill, b.fill, limit) && near(a.edge, b.edge, limit)) return true;
    return !(a.oriented && b.oriented) && !!a.edge && !!b.edge && near(a.fill, b.edge, limit) && near(a.edge, b.fill, limit);
  };
  const groups: SeenCaption[][] = [];
  // 測れた秒を先に並べ、グループの代表(最初の1つ)が測った色になるようにする
  const ordered = [...seen].sort((a, b) => Number(b.measured) - Number(a.measured) || Number(b.oriented) - Number(a.oriented) || a.seconds - b.seconds);
  for (const item of ordered) {
    const group = groups.find((members) => sameLook(members[0], item));
    if (group) group.push(item);
    else groups.push([item]);
  }
  return groups.sort((a, b) => b.length - a.length);
};

/** 一番多い答え(同じ数なら先に出た方)。 */
const mostCommon = <T,>(values: T[]): T => {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
};

/**
 * 字幕が出る帯(画面の幅いっぱい、字幕の上の端の少し上から、ふだんの行数ぶん下まで)。
 * 広く取ると、字幕のすぐ下の見出しの帯(白い字に黒い帯など)まで入り、字幕と取り違えて数えたため、狭くする。
 */
const captionBand = (raw: ExtractedTemplate) => {
  const lines = Math.min(2, Math.max(1, Math.round(raw.caption.lines)));
  const top = Math.max(0, raw.caption.topPercent - 3);
  const bottom = Math.min(100, raw.caption.topPercent + raw.caption.charHeightPercent * (lines === 2 ? 2.6 : 1.4) + 2);
  return { xPercent: 50, yPercent: (top + bottom) / 2, widthPercent: 100, heightPercent: bottom - top };
};

/**
 * 字幕の見た目を、1秒ごとの字幕の所を全部見て数える。一番多い見た目をふつうの字幕、それ以外を強調した字幕にする。
 * 場面の絵を何枚か見せるだけだと、強調した字幕をふつうの字幕と取り違えることがあったため。
 * E40: AIには1秒ごとの字幕(文字・見た目・箱)だけを答えてもらい、色はその秒の画面で測って、見た目の同じ秒どうしをツールがまとめる。
 */
/** 手本ごとの、字幕の見た目の調べ(取りこぼしの確かめに使う)。 */
/**
 * 2026-12-22 型づくりの高速化: 型を測る1回目と2回目を同時に走らせるので、測る回ごとに覚える物(下の Map・Set)は回ごとに分ける。
 * 回の番号は measureRun で持ち、鍵は「手本のファイル#回の番号」にする(回の外から呼ばれた時は、今まで通りファイルの名前だけ)。
 */
const measureRun = new AsyncLocalStorage<number>();
const runKey = (absolutePath: string): string => {
  const run = measureRun.getStore();
  return run === undefined ? absolutePath : `${absolutePath}#${run}`;
};
const surveyLooksByFile = new Map<string, { text: string; fill: string; edge: string | null; count: number }[]>();
/** 手本ごとの、ふつうの字幕が出ていた秒(字幕の色を画素から直接測る時に使う)。 */
const normalCaptionSecondsByFile = new Map<string, number[]>();

/**
 * 字幕の読み取りの答えの箱を、中心の位置にそろえる。AIは xPercent・yPercent を、箱の中心ではなく左上の角で答えることがある
 * (2026-12-13: 2つの手本の5回の答えが全部、左上の角だった。中心と読んでいたので、測る所が左上へずれ、となりの物の色や大きさを測った)。
 * 字幕は横の中心がそろうので、「左端+幅の半分」の方が字幕の中心に近ければ、左上の角の答えとみて直す。
 */
export const centeredBoxes = <T extends { box: RawLook["box"] }>(items: T[], captionX: number): T[] => {
  if (items.length === 0) return items;
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const asCenter = Math.abs(mean(items.map((item) => item.box.xPercent)) - captionX);
  const asCorner = Math.abs(mean(items.map((item) => item.box.xPercent + item.box.widthPercent / 2)) - captionX);
  if (asCorner + 5 >= asCenter) return items;
  return items.map((item) => ({
    ...item,
    box: { ...item.box, xPercent: item.box.xPercent + item.box.widthPercent / 2, yPercent: item.box.yPercent + item.box.heightPercent / 2 },
  }));
};

const surveyCaptions = async (raw: ExtractedTemplate, file: StyleReferenceFile, duration: number): Promise<ExtractedTemplate> => {
  if (file.kind !== "video" || duration <= 2) return raw;
  const band = captionBand(raw);
  // A3: 終わりの近く(締めの段が出る所)は0.25秒ごとに見る(1秒弱しか出ない段も拾うため)
  const tailFrom = Math.max(0, duration - (raw.cta?.seconds ?? 5) - 6);
  const coarse = Array.from({ length: Math.min(70, Math.floor(Math.max(1, duration - 3))) }, (_, i) => i + 0.5);
  const tail = raw.cta ? Array.from({ length: Math.max(0, Math.floor((duration - 2.5 - tailFrom) / 0.25)) }, (_, i) => Math.round((tailFrom + i * 0.25) * 100) / 100) : [];
  const times = [...new Set([...coarse.filter((t) => t < tailFrom), ...tail].map((t) => t.toFixed(1)))].map(Number).sort((a, b) => a - b);
  const parts: Part[] = [];
  const framesAt: { seconds: number; parts: Part[] }[] = [];
  const cropPixels = new Map<string, Uint8Array>();
  // E40: 色の重なりの順番を測れるように、画面の元の幅(540)で切り抜く
  const outWidth = SAMPLE_WIDTH;
  const outHeight = Math.max(32, Math.round((outWidth * band.heightPercent * 16) / (band.widthPercent * 9) / 2) * 2);
  for (const seconds of times) {
    const crop = `crop=iw:ih*${(band.heightPercent / 100).toFixed(4)}:0:ih*${((band.yPercent - band.heightPercent / 2) / 100).toFixed(4)}`;
    const result = await callFf("ffmpeg", [
      "-v", "error", "-ss", String(seconds), "-i", file.absolutePath, "-frames:v", "1", "-vf", `${crop},scale=${outWidth}:${outHeight}`, "-pix_fmt", "rgb24", "-c:v", "rawvideo", "-f", "image2pipe", "-",
    ]).catch(() => null);
    const pixels = result ? new Uint8Array(result.stdout as unknown as Buffer) : null;
    if (!pixels || pixels.length < outWidth * outHeight * 3) continue;
    cropPixels.set(seconds.toFixed(1), pixels);
    framesAt.push({ seconds, parts: [{ text: `【${seconds.toFixed(1)}秒】` }, { inlineData: { mimeType: "image/png", data: encodePng(pixels, outWidth, outHeight).toString("base64") } }] });
    parts.push(...framesAt[framesAt.length - 1].parts);
  }
  if (parts.length === 0) return raw;
  const itemLook = obj({ fontFamily: str, color: colorSchema, strokeColor: nullableColorSchema, bandColor: nullableColorSchema, glowColor: nullableColorSchema });
  // AIに一度に見せる絵は40枚まで(多すぎると、後ろの方の答えを省くことがあった)。答えは、つないで1つの並びにする
  const CHUNK = 40;
  const ask = (chunk: { seconds: number; parts: Part[] }[]) =>
    askJson({
      model: STEP_MODEL,
      label: "見た目の手本の字幕",
      timeoutMs: EXTRACT_TIMEOUT_MS,
      parts: [{ text: RGB_RULE }, ...chunk.flatMap((frame) => frame.parts), { text: CAPTION_SURVEY_PROMPT(chunk.map((frame) => frame.seconds)) }],
      schema: {
        type: Type.OBJECT,
        properties: { captions: { type: Type.ARRAY, items: obj({ seconds: num, text: str, role: str, look: itemLook, box: boxSchema }) } },
        required: ["captions"],
      },
      parse: z.object({
        captions: z.array(
          z.object({
            seconds: positive,
            text: z.string().catch(""),
            role: z.string().catch(""),
            look: z.object({ fontFamily: fontParse, color: colorParse, strokeColor: nullableColorParse, bandColor: nullableColorParse, glowColor: nullableColorParse }),
            box: boxParse,
          })
        ),
      }),
    }).catch((error: unknown) => {
      console.warn("[referenceTemplate] 字幕の見た目を数えられませんでした", error);
      return { captions: [] };
    });
  const chunks = Array.from({ length: Math.ceil(framesAt.length / CHUNK) }, (_, i) => framesAt.slice(i * CHUNK, (i + 1) * CHUNK));
  const answers = await Promise.all(chunks.map(ask));
  console.info(`[exactCopy] 字幕の読み取り: ${chunks.map((chunk, i) => `${chunk[0].seconds}〜${chunk[chunk.length - 1].seconds}秒の${chunk.length}枚中${answers[i].captions.length}枚`).join("・")}`);
  const survey = { captions: answers.flatMap((answer) => centeredBoxes(answer.captions, raw.caption.xPercent)) };
  // 1秒ごとに、その秒の画面で色を測る(同じ秒を2度答えた時は、先の答えだけ)
  const seen: SeenCaption[] = [];
  for (const item of survey.captions) {
    const key = item.seconds.toFixed(1);
    const pixels = cropPixels.get(key);
    if (!pixels || seen.some((s) => s.seconds.toFixed(1) === key)) continue;
    // 字幕の箱の中で色が見つからなければ、字幕の帯の全体で測り直す(AIの答えた箱がずれていることがある)
    const inBox = measureSeenCaption(pixels, outWidth, outHeight, item.look, item.box);
    const measured = inBox.measured ? inBox : measureSeenCaption(pixels, outWidth, outHeight, item.look, FULL_BOX);
    seen.push({ seconds: item.seconds, text: item.text, role: item.role, look: item.look, box: item.box, ...(measured.measured ? measured : inBox) });
  }
  const grouped = groupSeenCaptions(seen);
  // 取りこぼしの確かめに使う(型を仕上げる所で、型に入らなかった見た目を探す)
  surveyLooksByFile.set(
    runKey(file.absolutePath),
    grouped.map((members) => ({ text: [...new Set(members.map((m) => m.text))].slice(0, 2).join("・").replace(/\n/g, ""), fill: members[0].fill, edge: members[0].edge ?? null, count: members.length }))
  );
  if (process.env.EXACT_COPY_DEBUG)
    console.info(`[exactCopy] 1秒ごとの字幕: ${seen.map((m) => `${m.seconds}「${m.text.replace(/\n/g, "")}」${m.look.fontFamily}・字${m.fill}・縁${m.edge}・光${m.look.glowColor}・${m.measured ? "測" : "AI"}${m.oriented ? "向" : ""}`).join(" / ")}`);
  console.info(
    `[exactCopy] 字幕の見た目の組(1秒ごとに測ってまとめた): ${grouped
      .map((members) => {
        const lead = members[0];
        const texts = [...new Set(members.map((m) => m.text))];
        return `「${texts.slice(0, 3).join("・")}」(字${lead.fill}・縁${lead.edge ?? "なし"}・${lead.look.fontFamily}・光${lead.look.glowColor ?? "なし"}・${lead.measured ? (lead.oriented ? "測れた" : "測れた・向き不明") : "測れない"}・${members.length}回)`;
      })
      .join(" / ")}`
  );
  if (grouped.length === 0) return raw;
  // 切り抜きの中の箱を、画面全体の箱に直す
  const toScreen = (box: RawLook["box"]): RawLook["box"] => ({
    xPercent: box.xPercent,
    yPercent: band.yPercent - band.heightPercent / 2 + (box.yPercent / 100) * band.heightPercent,
    widthPercent: box.widthPercent,
    heightPercent: (box.heightPercent / 100) * band.heightPercent,
  });
  // 代表(測れた秒)の見た目に、測った色を入れる。書体・光は、まとめた秒で一番多い答え。
  // 縁か帯を画面で測れた見た目には、AIの答えた光を入れない(縁の外のもう1層は画面から測る。光を足すと、黄色い字の黒い縁が光に埋もれた)
  const lookOf = (members: SeenCaption[]): RawLook => {
    const lead = members[0];
    const glows = lead.edge && lead.measured ? [] : members.map((m) => m.look.glowColor).filter((c): c is string => !!c);
    return {
      ...lead.look,
      fontFamily: mostCommon(members.map((m) => m.look.fontFamily)),
      color: lead.fill,
      strokeColor: lead.look.bandColor ? null : lead.edge,
      bandColor: lead.look.bandColor ? lead.edge : null,
      glowColor: glows.length > 0 ? mostCommon(glows) : null,
      seconds: lead.seconds,
      box: toScreen(lead.box),
    };
  };
  const roleOf = (members: SeenCaption[]) => {
    const texts = [...new Set(members.map((m) => m.text).filter((t) => t.trim().length > 0))];
    // ジャンルは、まとめた秒のうち「ふつうの字幕」以外で一番多い物(強調の見た目なのに、ふつうの字幕と答えた秒があるため)
    const genres = members.map((m) => genreOf(m.role)).filter((genre) => genre !== "ふつうの字幕");
    const role = genres.length > 0 ? mostCommon(genres) : "その他";
    return `${role}${texts.length > 0 ? `(手本では「${texts.slice(0, 2).join("」「")}」のような言葉)` : ""}`;
  };
  const [normal, ...rest] = grouped;
  // A3・J91・J92: 締めの段。終わりから前へたどり、ふつうの字幕が出る所までの、見た目の組の並び(出た順)
  // (手本の日韓は「無料ですか?」(黒い字に白い縁)→「無料実施中!」(白い字に赤い縁)→「ご予約ください!」(水色の字に黄色い光))
  const groupOf = new Map<SeenCaption, SeenCaption[]>(grouped.flatMap((members) => members.map((m) => [m, members] as const)));
  const ordered = [...seen].sort((a, b) => a.seconds - b.seconds);
  const near = (a: string | null, b: string | null) => !!a && !!b && distance(hexToRgb(a), hexToRgb(b)) <= 60;
  // ふつうの字幕と同じ見た目か。画面で測れた秒は測った色で、測れなかった秒はAIの答えた字・縁・光の色で比べる
  // (手本の予約の案内は、AIの答えた色だと水色の字・白い縁で、ふつうの字幕と同じに見える。光の色(黄色)だけが違う)
  // 縁の無い字どうしは、字の色だけで比べる(看護師の白い箱の黒い字が、全部「ふつうでない」と数えられ、強調の割合が100%になった。2026-12-13)
  const pairNear = (fill: string, edge: string | null, f2: string, e2: string | null) =>
    (near(fill, f2) && (near(edge, e2) || (!edge && !e2))) || (near(fill, e2) && near(edge, f2));
  const measuredNormal = normal.find((m) => m.measured);
  const aiNormal = normal.find((m) => !m.measured) ?? normal[0];
  const looksNormal = (item: SeenCaption) => {
    if (item.measured) return !!measuredNormal && pairNear(item.fill, item.edge, measuredNormal.fill, measuredNormal.edge);
    // 光が白か黒の答えは、回によってばらばらなので、光は無いものとして比べる
    const plain = (glow: string | null) => (!glow || near(glow, "#FFFFFF") || near(glow, "#000000") ? null : glow);
    const glowA = plain(item.look.glowColor);
    const glowB = plain(aiNormal.look.glowColor);
    const sameGlow = (!glowA && !glowB) || near(glowA, glowB);
    return pairNear(item.look.color, item.look.strokeColor ?? item.look.bandColor, aiNormal.look.color, aiNormal.look.strokeColor ?? aiNormal.look.bandColor) && sameGlow;
  };
  // 同じ文言が続く秒を1つのまとまりにする(1秒ごとの読みは、ある秒だけ色の読みが外れることがあるので、まとまりの多数決で決める)
  const textRuns: SeenCaption[][] = [];
  for (const item of ordered) {
    const last = textRuns[textRuns.length - 1];
    const prev = last?.[last.length - 1];
    // 文言が同じでも、測った字と縁の色が変わったら別のまとまり(手本の「無料ですか?」黒い字と「無料実施中!」赤い縁は、1行目が同じ)
    const sameLookAsPrev = !prev || !prev.measured || !item.measured || (near(prev.fill, item.fill) && near(prev.edge, item.edge));
    if (last && prev && item.seconds - prev.seconds <= 2 && sameCaption(prev.text, item.text) && sameLookAsPrev) last.push(item);
    else textRuns.push([item]);
  }
  const runs: { members: SeenCaption[]; items: SeenCaption[] }[] = [];
  for (let i = textRuns.length - 1; i >= 0 && raw.cta; i--) {
    const items = textRuns[i];
    if (i < textRuns.length - 1 && textRuns[i + 1][0].seconds - items[items.length - 1].seconds > 2) break;
    // ふつうの字幕(組か、字と縁の色がふつうの字幕と同じ秒が半分以上)の所で止める
    const normalCount = items.filter((item) => looksNormal(item)).length;
    if (normalCount * 2 >= items.length) break;
    // 見た目は、まとまりの中で画面から測れた組のうち、いちばん多い物
    const candidates = items.filter((item) => item.measured);
    const members = mostCommon((candidates.length > 0 ? candidates : items).map((item) => groupOf.get(item)!));
    runs.unshift({ members, items });
  }
  // 最後の一言を終わりの場面で確かめた時は、その出始めより前のまとまりは締めの段ではない(看護師の「完璧」は強調)。
  // 残りが1つなら段は作らず、確かめた最後の一言をそのまま使う(1秒ごとの読みは終わりの2.5秒を見ないので、段の長さが短くなる)
  const ctaStart = raw.cta?.start;
  if (ctaStart !== undefined) {
    const inCta = runs.filter((run) => run.items[0].seconds >= ctaStart - 0.3);
    runs.splice(0, runs.length, ...(inCta.length >= 2 ? inCta : []));
  }
  const tailStart = runs[0]?.items[0].seconds ?? ctaStart ?? Infinity;
  // ふつうの字幕を画素から直接測る秒。締めの段の秒は入れない(日韓の手本で、締めの「ご予約ください」(水色の字・黄色い光)を
  // ふつうの字幕として測った)。締めが無い時も、終わりの6秒は入れない
  normalCaptionSecondsByFile.set(
    runKey(file.absolutePath),
    normal
      .map((m) => m.seconds)
      .filter((seconds) => seconds < Math.min(tailStart, duration - 6))
      .sort((a, b) => a - b)
  );
  // 締めの段の字と縁の向きを、元の大きさの画面で、色の重なりの順番から決め直す(小さな切り抜きでは決まらないことがある)
  // 締めの段の見た目は、段の中で測れた秒の色を近い色どうしでまとめた、いちばん多い色の組(ふつうの字幕と同じ色の組は、ほかがある限り使わない)。
  // 測る秒と箱は、その組の秒の物にする(このあと refineLooks で、強調と同じ仕組みで測り直す)
  const stageLooks: RawLook[] = runs.map((run) => {
    const clusters: SeenCaption[][] = [];
    for (const item of run.items.filter((m) => m.measured)) {
      const cluster = clusters.find((c) => pairNear(item.fill, item.edge, c[0].fill, c[0].edge));
      if (cluster) cluster.push(item);
      else clusters.push([item]);
    }
    const usable = clusters.filter((c) => !looksNormal(c[0]));
    const best = (usable.length > 0 ? usable : clusters).sort((a, b) => b.length - a.length)[0];
    const item = best?.[0] ?? run.items[Math.floor(run.items.length / 2)];
    const base = lookOf(run.members);
    return {
      ...base,
      ...(best ? { color: item.fill, strokeColor: base.bandColor ? null : item.edge, bandColor: base.bandColor ? item.edge : null } : {}),
      seconds: item.seconds,
      box: toScreen(item.box),
    };
  });
  const ctaStages =
    raw.cta && runs.length > 0 && tailStart >= duration - (raw.cta.seconds + 8)
      ? runs.map((run, i) => {
          const start = run.items[0].seconds;
          const next = runs[i + 1]?.items[0].seconds;
          const seconds = next !== undefined ? next - start : run.items[run.items.length - 1].seconds - start + 0.5;
          const texts = run.items.map((m) => m.text.trim()).filter(Boolean);
          const text = texts.length > 0 ? mostCommon(texts) : "";
          return { text, look: stageLooks[i], yPercent: toScreen(run.items[0].box).yPercent, seconds: Math.round(Math.max(0.5, seconds) * 100) / 100, start };
        })
      : undefined;
  if (ctaStages)
    console.info(`[exactCopy] 締めの段: ${ctaStages.map((stage) => `「${stage.text.replace(/\n/g, "")}」(字${stage.look.color}・縁${stage.look.strokeColor ?? stage.look.bandColor ?? "なし"}・${stage.seconds}秒)`).join(" → ")}`);
  // 締めの段にしか出ない組は、強調の種類に入れない
  const stageOnly = new Set(runs.filter((run) => run.members.every((m) => m.seconds >= tailStart)).map((run) => run.members));
  const others = (ctaStages ? rest.filter((members) => !stageOnly.has(members)) : rest).filter(
    (members) => ctaStart === undefined || members.some((m) => m.seconds < ctaStart - 0.3)
  );
  const cta = raw.cta;
  // K-12: ふつうの字幕の横の中心と幅を、画面から測る(測れた秒が3つ以上ある時だけ。幅は広い方から1割の所)
  const spans = normal.flatMap((m) => {
    const pixels = cropPixels.get(m.seconds.toFixed(1));
    if (!pixels || !m.measured || !m.edge) return [];
    const span = measureTextSpan(pixels, outWidth, outHeight, m.box, m.fill, m.edge);
    return span ? [span] : [];
  });
  const captionPlace =
    spans.length >= 3
      ? (() => {
          const widths = spans.map((span) => span.right - span.left).sort((a, b) => b - a);
          const centers = spans.map((span) => (span.left + span.right) / 2).sort((a, b) => a - b);
          const maxWidthPercent = Math.round(widths[Math.floor(widths.length * 0.1)] * 1.05 * 10) / 10;
          const xPercent = Math.round(centers[Math.floor(centers.length / 2)] * 10) / 10;
          // 測った幅がとても狭い・中心が大きくずれた時は、ふつうの字幕でない物(色の組の取り違え)を測っているので使わない
          // (日韓の手本で、読み直すと中心27.3%・幅15.8%になり、字幕が左に寄って細くなった。前の読み取りでは49.8%・75.3%)
          if (maxWidthPercent < 35 || Math.abs(xPercent - raw.caption.xPercent) > 15) {
            console.info(`[exactCopy] ふつうの字幕の横: 画面から測った 中心${xPercent}%・幅${maxWidthPercent}% は字幕らしくないので使わない(AIの答え 中心${raw.caption.xPercent}%・幅${raw.caption.maxWidthPercent}%)`);
            return null;
          }
          console.info(`[exactCopy] ふつうの字幕の横: AIの答え 中心${raw.caption.xPercent}%・幅${raw.caption.maxWidthPercent}% → 画面から 中心${xPercent}%・幅${maxWidthPercent}%(${spans.length}秒)`);
          return { xPercent, maxWidthPercent };
        })()
      : null;
  // 強調の割合: 締めの段より前の、文言ごとのまとまりのうち、ふつうの字幕と違う見た目(半分より多い秒がふつうでない)だった数
  // (日韓の手本は約26個のうち12個が色・書体違いだったのに、工程10が「3割まで」で14%しか強調しなかったため)
  const bodyRuns = textRuns.filter((items) => items[0].seconds < (ctaStages ? tailStart : ctaStart ?? Infinity) && items.some((item) => item.text.trim().length > 0));
  const emphasizedRuns = bodyRuns.filter((items) => items.filter((item) => !looksNormal(item)).length * 2 > items.length).length;
  const emphasisShare = bodyRuns.length >= 5 ? Math.round((emphasizedRuns / bodyRuns.length) * 100) / 100 : undefined;
  if (emphasisShare !== undefined) console.info(`[exactCopy] 強調の割合: 字幕${bodyRuns.length}個のうち${emphasizedRuns}個(${Math.round(emphasisShare * 100)}%)`);
  return {
    ...raw,
    cta,
    ...(ctaStages ? { ctaStages } : {}),
    ...(emphasisShare !== undefined ? { emphasisShare } : {}),
    caption: { ...raw.caption, ...(captionPlace ?? {}), look: lookOf(normal) },
    // 手本の強調は5種類以上あることがある(日韓は白字青縁・明朝白字黒影・明朝青濃淡光・明朝白字青光・黄字黒縁・赤字白縁)
    // 2026-12-08 MASAKIさん「通常テロップと強調テロップをちゃんと見分けて、分けて記録」: 1秒ごとの答えの半分以上が「ふつうの字幕」だった組は、
    // 見た目が違っても通常テロップ(2つ目の見た目)として印を付ける(ランキングの手本の白い字・黒い縁など)
    emphasisStyles: others.slice(0, 10).map((members) => ({
      role: roleOf(members),
      look: lookOf(members),
      scale: 1,
      seen: members.map((m) => m.seconds).sort((a, b) => a - b),
      ...(members.filter((m) => genreOf(m.role) === "ふつうの字幕").length * 2 >= members.length ? { normal: true } : {}),
    })),
  };
};

/**
 * AIの答えた文字の見た目を確かめ直す(手元に手本のファイルがある時だけ)。
 * 1. 文字ごとに拡大した切り抜きをAIに見せ、色・縁取り・書体を答え直してもらう(小さい場面の絵より、取り違えが少ない)。
 * 2. 色は、その所で実際に多い色に合わせる。3. 文字の大きさは、文字の色の画素の高さから測る(AIは大きめに読むことが多かった)。
 */
/** テロップの画素を直接測った結果(手本ごと。樹形図・報告に使う)。 */
export const telopMeasureByFile = new Map<string, { id: string; what: string; before: string; after: string | null; seconds: string }[]>();

/** 2つの色が近いか(差60以内)。 */
const hexNear = (a: string | null, b: string | null) => !!a && !!b && distance(hexToRgb(a), hexToRgb(b)) <= 60;

/**
 * 字幕・強調・締めのテロップの色を、テロップの画素そのものから測り直す(telopPixels.ts)。
 * 測る秒: 強調は、その見た目が出ていた秒(最大6つ)。ふつうの字幕は、ふつうの字幕が出ていた秒(最大6つ)。締めは、その段の秒。
 * 字と縁(帯)の両方を、半分以上の秒で同じ組に測れた時だけ、その色にして fixed に入れる(後で寄せたり入れ替えたりしない)。
 */
const measureTelopsDirect = async (refined: ExtractedTemplate, slots: LookSlot[], file: StyleReferenceFile, fixed: Set<string>) => {
  if (file.kind !== "video") return;
  const width = 1080;
  const height = 1920;
  const spread = (list: number[], count = 6) =>
    list.length <= count ? list : Array.from({ length: count }, (_, i) => list[Math.round((i * (list.length - 1)) / (count - 1))]);
  const report: { id: string; what: string; before: string; after: string | null; seconds: string }[] = [];
  let captionMeasured: { fill: string; edge: string } | null = null;
  const otherLooks = slots
    .filter((slot) => !(slot.id === "caption" || /^emphasis\d+$/.test(slot.id) || /^stage\d+$/.test(slot.id) || slot.id === "cta"))
    .map((slot) => ({ fill: slot.look.color, edge: slot.look.bandColor ?? slot.look.strokeColor ?? null }))
    .filter((look) => look.edge);
  for (const slot of slots) {
    const emphasis = /^emphasis(\d+)$/.exec(slot.id);
    const isTelop = slot.id === "caption" || emphasis || /^stage\d+$/.test(slot.id) || slot.id === "cta";
    if (!isTelop) continue;
    // 強調・締めは、AIの答えた秒と、その前後0.5秒も測る(AIの答えた秒がずれて、ふつうの字幕を測ることがあった。ランキングの「恐らく矯正とセラミック」)
    const around = (list: number[]) => [...new Set(list.flatMap((t) => [t - 0.5, t, t + 0.5]).map((t) => Math.round(t * 10) / 10))].filter((t) => t > 0.2).sort((a, b) => a - b);
    const times =
      slot.id === "caption"
        ? spread(normalCaptionSecondsByFile.get(runKey(file.absolutePath)) ?? [slot.look.seconds], 10)
        : emphasis
          ? around(spread(refined.emphasisStyles[Number(emphasis[1]) - 1]?.seen ?? [slot.look.seconds]))
          : around([slot.look.seconds]);
    const results = [];
    for (const seconds of times) {
      // 前後の3枚は同時に取り出す(2026-12-22 高速化。取り出す絵と順番は前と同じ)
      const frames: Uint8Array[] = [];
      const taken = await Promise.all([seconds - 0.12, seconds, seconds + 0.12].map((t) => rgbFrameAt(file, Math.max(0, t), width, height).catch(() => null)));
      for (const frame of taken) {
        if (frame && frame.length >= width * height * 3) frames.push(new Uint8Array(frame.buffer, frame.byteOffset, width * height * 3));
      }
      const measured = frames.length === 3 ? measureTelopBothSizes(frames, width, height, slot.look.box) : null;
      // テロップらしくない色(茶色・灰色)の組は、顔・髪・服を拾った秒なので数えない
      results.push(measured && isTelopLook(measured) ? measured : null);
    }
    // 強調・締めでは、ふつうの字幕と同じ組が測れた秒は数えない(その秒はふつうの字幕が出ていた)
    const captionLook = captionMeasured;
    // 手本のほかの物(見出し・カードの名前・枠の項目名・タイトル)と同じ向き・同じ色の組が測れた秒も数えない
    // (日韓の手本で、字幕のすぐ下の見出し「治療までのスピード」(白い帯に黒い字)を拾い、白い字・黒い縁の強調が黒い字・白い縁になった)
    const sameAs = (result: { fill: string; edge: string | null }, look: { fill: string; edge: string | null }) => hexNear(result.fill, look.fill) && hexNear(result.edge, look.edge);
    const counted =
      slot.id === "caption"
        ? // 見出しやカードの名前と同じ組は、ふつうの字幕がその組と読まれている時だけ数える(マウスピースの「人前で喋る仕事」(白い帯に黒い字)を字幕として測った)
          results.filter((result) => {
            const now = { fill: slot.look.color, edge: slot.look.strokeColor ?? slot.look.bandColor ?? null };
            return !result || !otherLooks.some((look) => sameAs(result, look) && !sameAs(now, look));
          })
        : results.filter((result) => !result || !((captionLook && sameAs(result, captionLook)) || otherLooks.some((look) => sameAs(result, look))));
    // 1秒ごとの調べと拡大した絵で読んだ組(字と縁。入れ替えは可)と同じ秒だけ数える
    // (マウスピースの手本で、字幕のすぐ下のカードの名前(青い字・白い縁)や見出しを測った秒の方が多くなり、水色の字幕が青や黒になった)
    const known = { fill: slot.look.color, edge: slot.look.strokeColor ?? slot.look.bandColor ?? null };
    const agreed = counted.filter((result) => !!result?.edge && (sameAs(result, known) || sameAs({ fill: result.edge, edge: result.fill }, known)));
    const best = commonTelop(known.edge ? agreed : counted);
    // ふつうの字幕は、測れた秒の半分より多くで同じ組で、しかも3秒以上の時に採る(測った秒の数で割ると、測れない秒が多い手本で採れず、
    // ランキングの手本で、強調を測る時にふつうの字幕の秒を除けなくなった)
    const captionOk = (b: typeof best) => !!b?.edge && b.count * 2 > b.total && b.count >= 3;
    if (slot.id === "caption" && best?.edge && captionOk(best)) captionMeasured = { fill: best.fill, edge: best.edge };
    else if (slot.id === "caption" && slot.look.strokeColor && known.edge) captionMeasured = { fill: known.fill, edge: known.edge };
    const band = Boolean(slot.look.bandColor);
    const before = `字${slot.look.color}・${band ? "帯" : "縁"}${(band ? slot.look.bandColor : slot.look.strokeColor) ?? "なし"}`;
    // ふつうの字幕は、測った秒の半分より多くで同じ組の時だけ(半分ちょうどは、別の見た目が混ざっている)
    const usable = best && best.edge && (slot.id === "caption" ? captionOk(best) : best.count * 2 >= best.total);
    report.push({
      id: slot.id,
      what: slot.what,
      before,
      after: usable ? `字${best.fill}・${band ? "帯" : "縁"}${best.edge}` : null,
      seconds: `${best ? `${best.count}/${best.total}秒で同じ組(測った${times.length}秒)` : `0/${times.length}秒`}${best && !best.edge ? "(縁を分けられない)" : ""}`,
    });
    if (!usable) continue;
    // 2026-12-13: 板の上の字で、測れた組の字も板もAIの答えと別の色なら、板のとなりの札などを測っている(白い板に黒い字の手本で、青い札に白い字を測った)
    if (band && !hexNear(best.fill, slot.look.color) && !hexNear(best.edge, slot.look.bandColor)) {
      report[report.length - 1].after = null;
      continue;
    }
    // 2026-12-13: 縁も帯も無いと読んだ字で、字の色が前の答えと別の色なら、となりの物を測っている
    // (看護師の白い箱の黒い字が、箱の角の赤い札の白い字になった)
    if (!slot.look.strokeColor && !slot.look.bandColor && !hexNear(best.fill, slot.look.color)) {
      report[report.length - 1].after = null;
      continue;
    }
    // 2026-12-13: 2場面以下でしか測れず、字と縁の組が(入れ替えて比べても)前の答えと違うなら、服や背景・ふつうの字幕を測っているので採らない
    // (看護師の「完璧」(ピンクの字・青い縁)が、白い服や肌の色になった)
    const beforeLook = { fill: slot.look.color, edge: band ? slot.look.bandColor : slot.look.strokeColor };
    if (slot.id !== "caption" && beforeLook.edge && best.count <= 2) {
      const measuredLook = { fill: best.fill, edge: best.edge };
      if (!sameAs(measuredLook, beforeLook) && !sameAs({ fill: best.edge!, edge: best.fill }, beforeLook)) {
        report[report.length - 1].after = null;
        continue;
      }
    }
    // slot.look も書き換える(setLook は型の側だけを書き換えるので、後の処理が読む slot.look が古い色のままになり、AIの答えの色が型に戻っていた)
    slot.look = { ...slot.look, color: best.fill, strokeColor: band ? null : best.edge, bandColor: band ? best.edge : null };
    slot.setLook(slot.look);
    fixed.add(slot.id);
  }
  // AIの字幕の調べは、読むたびに答えが変わり、見た目を取りこぼすことがある(ランキングの手本の赤い字・白い縁「恐らく矯正とセラミック」)。
  // そこで、ふつうの字幕の箱を0.5秒ごとに画素だけで見回り、鮮やかな色の字か縁で、型のどの見た目とも違う物が1秒以上続いていれば、強調の見た目に足す
  const captionSlot = slots.find((slot) => slot.id === "caption");
  if (captionSlot && captionMeasured) {
    const found = await patrolTelops(file, captionSlot.look.box, [
      captionMeasured,
      ...refined.emphasisStyles.map((style) => ({ fill: style.look.color, edge: style.look.strokeColor ?? style.look.bandColor ?? null })),
    ]);
    for (const look of found) {
      refined.emphasisStyles.push({
        role: `その他(手本の${look.seconds.slice(0, 3).join("・")}秒などに出ていた見た目。AIの字幕の調べに出ず、画素の見回りで見つけた)`,
        look: { ...captionSlot.look, color: look.fill, strokeColor: look.edge, bandColor: null, glowColor: null, seconds: Number(look.seconds[0]) },
        scale: 1,
        seen: look.seconds.map(Number),
      });
      report.push({ id: `emphasis${refined.emphasisStyles.length}`, what: "画素の見回りで見つけた見た目", before: "(AIの調べに無し)", after: `字${look.fill}・縁${look.edge}`, seconds: `${look.seconds.length}秒` });
    }
  }
  telopMeasureByFile.set(runKey(file.absolutePath), report);
  console.info(
    `[exactCopy] テロップの色を画素から直接測った: ${report
      .map((r) => `${r.id}(${r.what.slice(0, 20)}) ${r.before} → ${r.after ?? "測れない(今までの測り方のまま)"}・${r.seconds}`)
      .join(" / ")}`
  );
};

/**
 * ふつうの字幕の箱を0.5秒ごとに(画面の幅540で)画素だけで測り、鮮やかな色(字か縁のどちらか)の組で、known のどれとも違う物のうち、
 * 続けて2回(1秒)以上出た物を返す(手本の白い字・赤い縁「持ってきてほしい」は約1.2秒しか出ない)。茶色・暗い色・白黒だけの組は、服や背景を拾うことがあるので数えない。
 */
export const patrolTelops = async (
  file: StyleReferenceFile,
  box: RawLook["box"],
  known: { fill: string; edge: string | null }[]
): Promise<{ fill: string; edge: string; seconds: string[] }[]> => {
  if (file.kind !== "video") return [];
  const duration = await durationOf(file.absolutePath).catch(() => 0);
  const vivid = (hex: string) => {
    const [r, g, b] = hexToRgb(hex);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    // テロップらしい色(telopPixels.ts の isTelopColor)と同じ35%にそろえる(50%だと、手本のピンクの字 #ED8EEC(40%)を拾えなかった)
    return max >= 150 && (max - min) / max >= 0.35;
  };
  const near = (a: string | null, b: string | null) => !!a && !!b && distance(hexToRgb(a), hexToRgb(b)) <= 60;
  // 字と縁の向きは区別する(赤い字・白い縁と、白い字・赤い縁は別の見た目)。型の見た目に縁が無い時は、字の色だけで比べる
  const isKnown = (fill: string, edge: string) => known.some((k) => near(k.fill, fill) && (!k.edge || near(k.edge, edge)));
  const width = SAMPLE_WIDTH;
  const height = SAMPLE_HEIGHT;
  const hits: { t: number; fill: string; edge: string }[] = [];
  for (let t = 0.5; t < duration - 0.3; t += 0.5) {
    const frames: Uint8Array[] = [];
    for (const at of [t - 0.12, t, t + 0.12]) {
      const frame = await rgbFrameAt(file, Math.max(0, at), width, height).catch(() => null);
      if (frame && frame.length >= width * height * 3) frames.push(new Uint8Array(frame.buffer, frame.byteOffset, width * height * 3));
    }
    if (frames.length < 3) continue;
    const look = measureTelopAt(frames, width, height, box);
    if (!look?.edge || !isTelopLook(look) || !(vivid(look.fill) || vivid(look.edge)) || isKnown(look.fill, look.edge)) continue;
    // 字か縁が、ふつうの字幕の字の色に近い物(差80以内)は、ふつうの字幕の一部(一部の言葉だけ色を変えた所など)なので足さない
    // (ランキングの手本の「矯正だけで治療できます」の赤い「治療」を、赤い字・水色の縁として拾った)
    const captionFill = known[0]?.fill;
    if (captionFill && [look.fill, look.edge].some((c) => distance(hexToRgb(c), hexToRgb(captionFill)) <= 80)) continue;
    hits.push({ t: Math.round(t * 10) / 10, fill: look.fill, edge: look.edge });
  }
  const groups: { fill: string; edge: string; times: number[] }[] = [];
  for (const hit of hits) {
    const group = groups.find((g) => near(g.fill, hit.fill) && near(g.edge, hit.edge));
    if (group) group.times.push(hit.t);
    else groups.push({ fill: hit.fill, edge: hit.edge, times: [hit.t] });
  }
  // 続けて2回(0.5秒おき)以上出た組だけ
  const longestRun = (times: number[]) => {
    let best = 1;
    let run = 1;
    for (let i = 1; i < times.length; i++) {
      run = times[i] - times[i - 1] <= 0.51 ? run + 1 : 1;
      best = Math.max(best, run);
    }
    return best;
  };
  const found = groups.filter((g) => longestRun(g.times) >= 2).map((g) => ({ fill: g.fill, edge: g.edge, seconds: g.times.map((t) => t.toFixed(1)) }));
  console.info(`[exactCopy] テロップの画素の見回り: ${Math.round(duration / 0.5)}回見て、型に無い鮮やかな見た目 ${found.map((f) => `字${f.fill}・縁${f.edge}(${f.seconds.slice(0, 4).join("・")}秒…${f.seconds.length}回)`).join(" / ") || "なし"}`);
  return found;
};

/** タイトルの固まりの上と下で、縁のすぐ外側にもう1本の線(黒い線など)があるか。線と背景の色がはっきり違う時だけ、その色を返す。 */
export const outerEdgeOf = (
  color: Uint8Array,
  width: number,
  height: number,
  area: { left: number; right: number; top: number; bottom: number },
  stroke: string
): string | null => {
  const target = hexToRgb(stroke);
  const at = (x: number, y: number): Rgb => {
    const i = (Math.max(0, Math.min(height - 1, y)) * width + x) * 3;
    return [color[i], color[i + 1], color[i + 2]];
  };
  const top = Math.round((area.top / 100) * height);
  const bottom = Math.round((area.bottom / 100) * height);
  const reach = Math.round(height * 0.012);
  const middle = (list: Rgb[]) => ([0, 1, 2] as const).map((c) => list.map((rgb) => rgb[c]).sort((a, b) => a - b)[list.length >> 1]) as Rgb;
  // 影のように右下へずれた線は、上側では細くて見えないので、下側・上側を別々に見る
  for (const [edge, step] of [[bottom, -1], [top, 1]] as const) {
    const samples: { near: Rgb; far: Rgb }[] = [];
    for (let x = Math.round((area.left / 100) * width); x < (area.right / 100) * width; x += 2) {
      // 外から内へ進み、縁の色が2画素続く所を縁の始まりとする
      for (let d = -reach; d <= reach * 2; d++) {
        const y = edge + d * step;
        if (distance(at(x, y), target) > 50 || distance(at(x, y + step), target) > 50) continue;
        samples.push({ near: at(x, y - 4 * step), far: at(x, y - 18 * step) });
        break;
      }
    }
    if (samples.length < 40) continue;
    const outer = middle(samples.map((sample) => sample.near));
    const back = middle(samples.map((sample) => sample.far));
    const same = samples.filter((sample) => distance(sample.near, outer) <= 70).length;
    if (process.env.EXACT_COPY_DEBUG) console.info(`[exactCopy] タイトルの外側の線(${step < 0 ? "下" : "上"}): ${samples.length}か所・すぐ外${rgbToHex(outer)}・背景${rgbToHex(back)}・そろった割合${(same / samples.length).toFixed(2)}`);
    if (same >= samples.length * 0.5 && distance(outer, back) > 90 && distance(outer, target) > 120) return rgbToHex(outer);
  }
  return null;
};

/**
 * K-15: タイトルの行ごと・言葉ごとの字と縁の色と範囲を、間の離れた16枚の場面で変わらない画素から測る(stableTitle.ts)。
 * AIからは、おおよその高さと行の数だけを使う。測れない時(タイトルが途中で変わる等)は null。
 */
export const measureStableTitle = async (
  refined: ExtractedTemplate,
  file: StyleReferenceFile,
  from: number
): Promise<(TitleLineLayers[] & { settledAt?: number | null; box?: TitleBox; intro?: { seconds: number; xPercent: number; yPercent: number; charHeightPercent: number } }) | null> => {
  if (file.kind !== "video") return null;
  const lines = refined.title.lines;
  if (lines.length === 0) return null;
  const duration = await durationOf(file.absolutePath).catch(() => 0);
  if (duration < from + 4) return null;
  const width = 1080;
  const height = 1920;
  const count = 16;
  const frames: Uint8Array[] = [];
  for (let i = 0; i < count; i++) {
    const seconds = Math.round((from + ((duration - 2 - from) * i) / (count - 1)) * 10) / 10;
    const frame = await rgbFrameAt(file, seconds, width, height).catch(() => null);
    if (frame && frame.length >= width * height * 3) frames.push(new Uint8Array(frame.buffer, frame.byteOffset, width * height * 3));
  }
  if (frames.length < count / 2) return null;
  const image = stableImageOf(frames, width, height);
  const top = Math.max(0, Math.min(...lines.map((line) => line.box.yPercent - line.box.heightPercent)) - 6);
  const bottom = Math.min(50, Math.max(...lines.map((line) => line.box.yPercent + line.box.heightPercent)) + 6);
  const found = findTitleLayers(image, { top, bottom }, lines.length, undefined, lines.map((line) => line.box.yPercent));
  if (!found) return null;
  const introFirst = refined.title.intro && refined.title.intro.seconds >= 1.5;
  if (found.length !== lines.length && !introFirst) return null;
  // K-22: 冒頭の大きなタイトルが終わる秒(タイトルがいつもの所に収まる秒)を、0.1秒ごとの場面と変わらない画素の絵を比べて測る。
  // AIの答えは読むたびに0.5〜1.8秒と変わり、0.5秒の時は1秒の時点でもう消えていた
  const left = Math.max(0, Math.floor((Math.min(...found.map((line) => line.left)) / 100) * width));
  const right = Math.min(width, Math.ceil((Math.max(...found.map((line) => line.right)) / 100) * width));
  const y0 = Math.max(0, Math.floor((found[0].top / 100) * height));
  const y1 = Math.min(height, Math.ceil((found[found.length - 1].bottom / 100) * height));
  const sw = 270;
  const sh = 480;
  const differenceAt = async (seconds: number) => {
    const frame = await rgbFrameAt(file, seconds, sw, sh).catch(() => null);
    if (!frame || frame.length < sw * sh * 3) return null;
    let sum = 0;
    let count = 0;
    for (let y = y0; y < y1; y += 4)
      for (let x = left; x < right; x += 4) {
        const p = y * width + x;
        if (!image.stable[p]) continue;
        const q = (Math.floor((y * sh) / height) * sw + Math.floor((x * sw) / width)) * 3;
        sum += Math.abs(frame[q] - image.color[p * 3]) + Math.abs(frame[q + 1] - image.color[p * 3 + 1]) + Math.abs(frame[q + 2] - image.color[p * 3 + 2]);
        count++;
      }
    return count > 0 ? sum / count : null;
  };
  // 比べる目安: タイトルが確かに収まっている場面(冒頭の後の3か所)での違いの真ん中の値。絵を縮めると字のふちがにじむので、決まった値では比べない
  const baselines = (
    await Promise.all([from, from + 3, Math.max(from, duration / 2)].map((seconds) => differenceAt(Math.round(seconds * 10) / 10)))
  ).filter((value): value is number => value !== null);
  const baseline = baselines.length > 0 ? [...baselines].sort((a, b) => a - b)[Math.floor(baselines.length / 2)] : null;
  let settledAt: number | null = null;
  if (baseline !== null)
    for (let t = 0; t <= 6; t = Math.round((t + 0.1) * 10) / 10) {
      const difference = await differenceAt(t);
      if (difference !== null && difference <= baseline * 1.3 + 15) {
        settledAt = t;
        break;
      }
    }
  console.info(`[exactCopy] 冒頭の大きなタイトルが終わる秒: ${settledAt ?? "測れない"}(目安の違い${baseline?.toFixed(1) ?? "なし"})`);
  // 2026-12-13: 冒頭に同じタイトルを大きく出す手本では、色・行ごとの大きさ・言葉の範囲を、大きく出ている間の絵から測る。
  // いつもの所の小さいタイトルは字が細かく、縁と字が混ざって測れなかった(「この歯になりたい」の手本で、黒い字・白い縁の行が白い字・黒い縁になり、
  // 黒い縁の色が言葉の色に入って、生成の「治療法」が黒い字・黒い縁になった)
  // AIが「冒頭に大きく出していない」と答えても、いつもの所に2秒以上タイトルが無ければ、画面の真ん中あたりを探す
  // (同じ手本でも、読むたびに「出している」「出していない」に分かれた)
  const intro = refined.title.intro;
  if (settledAt !== null && settledAt >= 2) {
    const big: Uint8Array[] = [];
    for (let i = 0; i < count; i++) {
      const seconds = Math.round((settledAt * 0.45 + ((settledAt - 0.35 - settledAt * 0.45) * i) / (count - 1)) * 100) / 100;
      const frame = await rgbFrameAt(file, seconds, width, height).catch(() => null);
      if (frame && frame.length >= width * height * 3) big.push(new Uint8Array(frame.buffer, frame.byteOffset, width * height * 3));
    }
    const half = intro ? (intro.charHeightPercent * 1.35 * lines.length) / 2 + intro.charHeightPercent : 0;
    const area = intro ? { top: Math.max(0, intro.yPercent - half), bottom: Math.min(100, intro.yPercent + half) } : { top: 30, bottom: 80 };
    const layers = big.length >= count / 2 ? findTitleLayers(stableImageOf(big, width, height), area, lines.length) : null;
    const widthOf = (list: TitleLineLayers[]) => Math.max(...list.map((l) => l.right)) - Math.min(...list.map((l) => l.left));
    if (
      layers &&
      layers.length === lines.length &&
      layers.every((line) => line.segments.some((segment) => segment.stroke)) &&
      (intro || widthOf(layers) >= widthOf(found) * 1.3)
    ) {
      const span = (list: TitleLineLayers[]) => ({ left: Math.min(...list.map((l) => l.left)), right: Math.max(...list.map((l) => l.right)), top: list[0].top, bottom: list[list.length - 1].bottom });
      const from = span(layers);
      const to = span(found);
      const scale = (to.right - to.left) / (from.right - from.left);
      const middle = (to.top + to.bottom) / 2;
      const fromMiddle = (from.top + from.bottom) / 2;
      const round1 = (value: number) => Math.round(value * 10) / 10;
      const mapX = (x: number) => round1(to.left + (x - from.left) * scale);
      const mapY = (y: number) => round1(middle + (y - fromMiddle) * scale);
      // 外側の線は、大きく出ている間は暗い服に溶けることがあるので、いつもの所で取れた物も使う
      const outers = found.flatMap((line) => line.segments).filter((segment) => segment.outer && segment.stroke);
      const mapped: TitleLineLayers[] = layers.map((line) => ({
        top: mapY(line.top),
        bottom: mapY(line.bottom),
        left: mapX(line.left),
        right: mapX(line.right),
        segments: line.segments.map((segment) => {
          const strokeWidthPx = segment.strokeWidthPx !== null ? Math.max(1, round1(segment.strokeWidthPx * scale)) : null;
          const outer = segment.outer ?? outers.find((other) => segment.stroke && distance(hexToRgb(other.stroke!), hexToRgb(segment.stroke)) <= 60 && distance(hexToRgb(other.outer!), hexToRgb(segment.stroke)) > 120)?.outer ?? null;
          return {
            ...segment,
            left: mapX(segment.left),
            right: mapX(segment.right),
            strokeWidthPx,
            outer,
            outerWidthPx: outer ? Math.max(1, round1(segment.outer && segment.outerWidthPx ? segment.outerWidthPx * scale : strokeWidthPx ?? 3)) : null,
          };
        }),
      }));
      console.info(`[exactCopy] タイトルの色と行の大きさは、冒頭に大きく出ている間(${(settledAt * 0.45).toFixed(1)}〜${(settledAt - 0.35).toFixed(1)}秒)の絵から測った(いつもの所の大きさの${(1 / scale).toFixed(2)}倍)`);
      // 外側の線が取れなかった時は、いつもの所の、固まり全体の上と下の外側の画素で確かめる
      const strokes = mapped.flatMap((line) => line.segments).filter((segment) => segment.stroke);
      if (strokes.length > 0 && strokes.every((segment) => !segment.outer)) {
        const outer = outerEdgeOf(image.color, width, height, to, strokes[0].stroke!);
        if (outer)
          for (const segment of strokes) {
            segment.outer = outer;
            segment.outerWidthPx = segment.strokeWidthPx ?? 3;
          }
      }
      const measuredIntro = {
        seconds: settledAt,
        xPercent: round1((from.left + from.right) / 2),
        yPercent: round1(fromMiddle),
        charHeightPercent: round1([...layers.map((line) => line.bottom - line.top)].sort((a, b) => a - b)[layers.length >> 1]),
      };
      return Object.assign(mapped, { settledAt, intro: measuredIntro });
    }
  }
  if (found.length !== lines.length) return null;
  return Object.assign(found, { settledAt, box: found.box });
};

const refineLooks = async (raw: ExtractedTemplate, file: StyleReferenceFile | undefined): Promise<ExtractedTemplate> => {
  if (!file) return raw;
  const refined: ExtractedTemplate = structuredClone(raw);
  // タイトルは、冒頭に大きく出している間ではなく、いつもの所に収まった後で測る
  // (冒頭の大きなタイトルの秒数は読み取るたびにぶれるので、少なくとも5秒より後にする。タイトルは動画のあいだずっと同じ所にある)
  const settled = Math.max(5, refined.title.intro ? refined.title.intro.seconds + 2.5 : 0);
  // 縦書きのタイトルは、冒頭だけ出て消える手本があるので、AIの答えた秒のまま測る(5秒より後にすると、別の言葉を測った)
  if (!refined.title.vertical) refined.title.lines = refined.title.lines.map((line) => (line.seconds < settled ? { ...line, seconds: settled } : line));
  // K-23: ランキングの順位の数字は、枠がまだ空の冒頭(大きなタイトルの直後)で測る。枠に写真が入った後で測ると、
  // 写真の肌色に色を寄せ(ランキングの正解で「3位」が茶色)、字の高さも写真の中の物を数えて大きくなった(手本の約1.5倍)
  if (refined.frames && refined.frames.content === "image") {
    const early = Math.round(((refined.title.intro?.seconds ?? 0) + 1) * 10) / 10;
    refined.frames.numberLooks = refined.frames.numberLooks.map((look) => ({ ...look, seconds: Math.min(look.seconds, early) }));
  }
  const slots = lookSlots(refined);
  // EC-5: AIが答えた字の箱を直してから、切り抜き・色を測る
  for (const slot of slots) {
    slot.look = { ...slot.look, box: fixBox(slot.look.box, slot.charHeight) };
    slot.setLook(slot.look);
  }
  const secondsOf = (look: RawLook) => (file.kind === "video" ? Math.round(look.seconds * 10) / 10 : 0);
  // 1. 拡大した切り抜きで、見た目を答え直してもらう(写っている文字も答えてもらい、5で描いて比べるのに使う)
  const textOf = new Map<string, string>();
  const inkOf = new Map<string, number>();
  const outerOf = new Map<string, { kind: "line" | "glow"; color: string; widthPx: number }>();
  const crops: Part[] = [];
  const shown: LookSlot[] = [];
  for (const slot of slots) {
    const png = await cropAt(file, secondsOf(slot.look), slot.look.box).catch(() => null);
    if (!png) continue;
    crops.push({ text: `【${slot.id}】` }, { inlineData: { mimeType: "image/png", data: png.toString("base64") } });
    shown.push(slot);
  }
  if (shown.length > 0) {
    const answers = await askJson({
      model: STEP_MODEL,
      label: "見た目の手本の文字の見た目",
      timeoutMs: EXTRACT_TIMEOUT_MS,
      parts: [{ text: RGB_RULE }, ...crops, { text: LOOK_CHECK_PROMPT(shown) }],
      schema: {
        type: Type.OBJECT,
        properties: {
          looks: {
            type: Type.ARRAY,
            items: obj({ id: str, found: { type: Type.BOOLEAN }, text: str, fontFamily: str, color: colorSchema, strokeColor: nullableColorSchema, bandColor: nullableColorSchema, glowColor: nullableColorSchema }),
          },
        },
        required: ["looks"],
      },
      parse: z.object({
        looks: z.array(
          z.object({ id: z.string(), found: z.boolean(), text: z.string().catch(""), fontFamily: fontParse, color: colorParse, strokeColor: nullableColorParse, bandColor: nullableColorParse, glowColor: nullableColorParse })
        ),
      }),
    }).catch((error: unknown) => {
      console.warn("[referenceTemplate] 文字の見た目を確かめ直せませんでした", error);
      return { looks: [] };
    });
    for (const answer of answers.looks) {
      const slot = shown.find((item) => item.id === answer.id);
      if (!slot || !answer.found) continue;
      if (answer.text.trim()) textOf.set(slot.id, answer.text.trim());
      slot.look = { ...slot.look, fontFamily: answer.fontFamily, color: answer.color, strokeColor: answer.strokeColor, bandColor: answer.bandColor, glowColor: answer.glowColor };
      slot.setLook(slot.look);
    }
  }
  // K-15: タイトルの字・縁の色と行の範囲は、変わらない画素から測った値にする(AIの答えは読むたびに変わり、字と縁が逆になった)
  const titleFixed = new Set<string>();
  const stableTitle = await measureStableTitle(refined, file, settled).catch((error: unknown) => {
    console.warn("[exactCopy] タイトルを変わらない画素から測れませんでした", error);
    return null;
  });
  if (stableTitle) {
    const words: ExtractedTemplate["title"]["wordColors"] = [];
    stableTitle.forEach((layer, i) => {
      const line = refined.title.lines[i];
      // 行のふつうの色: 縁と字が白・黒・灰色の言葉があればそれ(色の付いた言葉は一部の言葉の色にする)、無ければ一番幅の広い言葉
      const chroma = (value: string | null) => {
        if (!value) return 0;
        const [r, g, b] = hexToRgb(value);
        return Math.max(r, g, b) - Math.min(r, g, b);
      };
      const plain = layer.segments.filter((segment) => chroma(segment.fill) < 40 && chroma(segment.stroke) < 40);
      const main = (plain.length > 0 ? plain : layer.segments).reduce((a, b) => (b.right - b.left > a.right - a.left ? b : a));
      const outerOfLine = [...layer.segments].filter((segment) => segment.outer && segment.stroke).sort((a, b) => b.right - b.left - (a.right - a.left))[0];
      // AIが「箱(帯)の上の字」と答えた行は、外の色を箱の色にする。それ以外は縁
      const boxed = !!line.bandColor && !line.strokeColor;
      const next = {
        ...line,
        color: main.fill,
        strokeColor: boxed ? null : main.stroke,
        bandColor: boxed ? (main.stroke ?? line.bandColor) : null,
        // 光(ぼんやりした外側)はAIの答えで、画面から測った字・縁には無い(白い光で字のまわりがかすんだ)
        glowColor: null,
        // 縁の外側の細い線(日韓の正解の「白い字・赤い縁・外に白い線」)は、変わらない画素で測った色と太さで描く。
        // 後で測る外側の層は、この線を「光」と取り違えて描かず、赤い縁が暗い背景に溶けて塊に見えた
        // 外側の線は行全体を囲むので、行の中で外側の線が取れた言葉(幅の広い順)から取る
        ...(outerOfLine && !boxed ? { outerStroke: { color: outerOfLine.outer!, widthPx: Math.max(1, Math.min(12, outerOfLine.outerWidthPx ?? Math.round((outerOfLine.strokeWidthPx ?? 6) / 2))) } } : {}),
        box: {
          xPercent: Math.round(((layer.left + layer.right) / 2) * 10) / 10,
          yPercent: Math.round(((layer.top + layer.bottom) / 2) * 10) / 10,
          widthPercent: Math.round((layer.right - layer.left) * 10) / 10,
          heightPercent: Math.round((layer.bottom - layer.top) * 10) / 10,
        },
      };
      refined.title.lines[i] = next;
      const slot = slots.find((item) => item.id === `title${i + 1}`);
      if (slot) {
        slot.look = next;
        titleFixed.add(slot.id);
      }
      const roles = refined.title.wordColors.filter((word) => Math.round(word.line) === i + 1).map((word) => word.role);
      layer.segments
        .filter((segment) => segment !== main)
        .forEach((segment, k) => words.push({ line: i + 1, role: roles[k] ?? "強調する言葉", color: segment.fill, strokeColor: segment.stroke }));
    });
    refined.title.wordColors = words;
    // 2026-12-13: タイトルの後ろの四角い板が画素から取れた時は、上下左右の範囲と色をそのまま使う(画面の端まで続かない板もある)
    const box = stableTitle.box;
    if (box) {
      refined.title.band = {
        color: box.color,
        topPercent: box.top,
        heightPercent: Math.round((box.bottom - box.top) * 10) / 10,
        xPercent: Math.round(((box.left + box.right) / 2) * 10) / 10,
        widthPercent: Math.round((box.right - box.left) * 10) / 10,
        opacity: 1,
      };
      console.info(`[exactCopy] タイトルの後ろの板を画素から測った: 色${box.color}・横${box.left}〜${box.right}%・縦${box.top}〜${box.bottom}%`);
    }
    // K-22: 冒頭の大きなタイトルの長さは、タイトルがいつもの所に収まった秒にする
    const settledAt = stableTitle.settledAt;
    if (settledAt !== undefined && settledAt !== null) {
      if (refined.title.intro && settledAt >= 0.3) {
        console.info(`[exactCopy] 冒頭の大きなタイトル: AIの答え${refined.title.intro.seconds}秒 → 画面から${settledAt}秒(タイトルがいつもの所に収まった秒)`);
        refined.title.intro.seconds = settledAt;
      } else if (refined.title.intro && settledAt < 0.3) {
        console.info(`[exactCopy] 冒頭の大きなタイトル: 画面では最初からいつもの所にあるので出さない(AIの答え${refined.title.intro.seconds}秒)`);
        refined.title.intro = null;
      }
    }
    console.info(
      `[exactCopy] タイトルを変わらない画素から測った: ${stableTitle
        .map(
          (layer, i) =>
            `${i + 1}行目 縦${layer.top}〜${layer.bottom}%・横${layer.left}〜${layer.right}% ` +
            layer.segments.map((segment) => `[${segment.left}〜${segment.right}% 字${segment.fill}・縁${segment.stroke ?? "なし"}${segment.outer ? `・外${segment.outer}(${segment.outerWidthPx ?? "?"}px)` : ""}]`).join("")
        )
        .join(" / ")}`
    );
  } else console.info("[exactCopy] タイトルを変わらない画素から測れなかった(AIの答えた色から測る)");
  // 2026-12-02 鈴木さんの②・内藤さんの見立て: 字幕・強調・締めのテロップの字と縁(帯)の色は、テロップの画素そのものから測る
  // (telopPixels.ts。AIの答えた色を箱の中の近い色に寄せるのをやめる)。字と縁の両方を測れた物だけ、その色に決めて、後で寄せたり入れ替えたりしない
  const directFixed = new Set<string>();
  // 2026-12-03: パターン②だけの版では、①の決め(画素から直接測る・見回り)は入れない
  if (usesDirectColors()) await measureTelopsDirect(refined, slots, file, directFixed);
  else console.info("[exactCopy] 鈴木さんのパターン②だけの版: テロップの色を画素から直接測らない(今までの測り方)");
  // 2・3. その所の実際の色に合わせ、字の高さを測る
  const frames = new Map<number, Promise<Buffer | null>>();
  const frameOf = (seconds: number) => {
    if (!frames.has(seconds)) frames.set(seconds, rgbFrameAt(file, seconds, SAMPLE_WIDTH, SAMPLE_HEIGHT).catch(() => null));
    return frames.get(seconds)!;
  };
  // 色を決めた後に縁の太さなどを足す時、slot.look が古いまま(AIの答えの色)だと、決めた色が元に戻っていたので、
  // setLook した見た目を slot.look にも入れる
  for (const slot of slots) {
    const set = slot.setLook;
    slot.setLook = (look) => {
      slot.look = look;
      set(look);
    };
  }
  // 順位の数字が枠の左下にある時は、数字の箱をAIの答えでなく枠の位置から決める
  // (AIの箱が型を作るたびに揺れ、ランキングの正解で枠の外(横25%・縦28/40/52/64%)を測って、数字がとても小さく、3位が灰色になった)
  const rankFrames0 = refined.frames;
  /** i番目(0から)の枠の左下の、順位の数字の箱。枠の左下に数字が無い型・枠が小さすぎる時は null。 */
  const rankNumberBox = (i: number): RawLook["box"] | null => {
    if (!rankFrames0 || rankFrames0.numberPosition !== "bottom-left" || rankFrames0.count < 2) return null;
    const each = (rankFrames0.bottomPercent - rankFrames0.topPercent - rankFrames0.gapPercent * (rankFrames0.count - 1)) / rankFrames0.count;
    if (each <= 2 || i >= rankFrames0.count) return null;
    const left = rankFrames0.xPercent - rankFrames0.widthPercent / 2;
    const top = rankFrames0.topPercent + i * (each + rankFrames0.gapPercent);
    return { xPercent: left + rankFrames0.widthPercent * 0.28, yPercent: top + each * 0.75, widthPercent: rankFrames0.widthPercent * 0.5, heightPercent: each * 0.45 };
  };
  for (const slot of slots) {
    const match = /^number(\d+)$/.exec(slot.id);
    const box = match ? rankNumberBox(Number(match[1]) - 1) : null;
    if (box) slot.look = { ...slot.look, box };
  }
  const fontConfirmed = new Set<string>();
  // 内藤さん12/1: 手本の画面から測った色の一覧(材料)。字・縁・帯の箱ごとに、1%以上ある色を拾う
  // (3%以上だけだと、小さい字の色を取りこぼした)。物(枠・カード・丸)の色は、物を測る所で足す
  const palette = new ReferencePalette();
  for (const slot of slots) {
    const pixels = await frameOf(secondsOf(slot.look));
    if (pixels && pixels.length >= SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) palette.add(dominantColors(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, 0.01), slot.id);
  }
  const titleFixedColors = refined.title.lines.flatMap((line) => [line.color, line.strokeColor, line.bandColor].filter((c): c is string => !!c && titleFixed.size > 0));
  palette.add(titleFixedColors.map(hexToRgb), "タイトル(変わらない画素)");
  console.info(`[exactCopy] 手本の色の一覧: 字・縁・帯の箱から${palette.size}色`);
  const replaced: string[] = [];
  // 順位の数字の場面と、枠の位置から決めた箱(あとで字の中の色と字の高さを測り直す)
  const numberShots = new Map<string, { pixels: Uint8Array; box: RawLook["box"] }>();
  for (const slot of slots) {
    const pixels = await frameOf(secondsOf(slot.look));
    if (!pixels || pixels.length < SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) {
      console.info(`[exactCopy] ${slot.id}: ${secondsOf(slot.look)}秒の場面を取り出せない`);
      // 内藤さん12/1: その所で測れなくても、AIの答えの色は残さず、手本の色の一覧でいちばん近い色にする
      if (!titleFixed.has(slot.id) && !directFixed.has(slot.id)) {
        const color = snapToReference(slot.look.color, [], palette).hex;
        const strokeColor = slot.look.strokeColor ? snapToReference(slot.look.strokeColor, [], palette, [hexToRgb(color)]).hex : null;
        const bandColor = slot.look.bandColor ? snapToReference(slot.look.bandColor, [], palette, [hexToRgb(color)]).hex : null;
        replaced.push(`${slot.id}(その所で測れない) 字${slot.look.color}→${color}${strokeColor ? `・縁${slot.look.strokeColor}→${strokeColor}` : ""}${bandColor ? `・帯${slot.look.bandColor}→${bandColor}` : ""}(一覧)`);
        slot.setLook({ ...slot.look, color, strokeColor, bandColor });
      }
      continue;
    }
    if (/^number\d+$/.test(slot.id)) numberShots.set(slot.id, { pixels, box: slot.look.box });
    // 色を寄せない・入れ替えないのは、タイトル(変わらない画素)とテロップ(画素から直接)の両方。
    // 箱の合わせ直しと光は、タイトルだけ外す(テロップは今までどおり箱を合わせ、縁の外の光も測る。外すと強調の大きさを測れず、赤い強調の黄色い光が落ちた)
    const fixed = titleFixed.has(slot.id) || directFixed.has(slot.id);
    const titleOnly = titleFixed.has(slot.id);
    if (!titleOnly) slot.look = { ...slot.look, box: alignBox(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, slot.look.color, slot.look.strokeColor ?? slot.look.bandColor) };
    const measured = dominantColors(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box);
    if (measured.length === 0) {
      console.info(`[exactCopy] ${slot.id}: 箱の中の色を測れない`);
      // 内藤さん12/1: その所で測れなくても、AIの答えの色は残さず、手本の色の一覧でいちばん近い色にする
      if (!titleFixed.has(slot.id) && !directFixed.has(slot.id)) {
        const color = snapToReference(slot.look.color, [], palette).hex;
        const strokeColor = slot.look.strokeColor ? snapToReference(slot.look.strokeColor, [], palette, [hexToRgb(color)]).hex : null;
        const bandColor = slot.look.bandColor ? snapToReference(slot.look.bandColor, [], palette, [hexToRgb(color)]).hex : null;
        replaced.push(`${slot.id}(その所で測れない) 字${slot.look.color}→${color}${strokeColor ? `・縁${slot.look.strokeColor}→${strokeColor}` : ""}${bandColor ? `・帯${slot.look.bandColor}→${bandColor}` : ""}(一覧)`);
        slot.setLook({ ...slot.look, color, strokeColor, bandColor });
      }
      continue;
    }
    // K-15: 変わらない画素から測ったタイトルの色は、そのまま使う(寄せたり入れ替えたりしない)
    // 内藤さん12/1: AIの答えた色は、必ず手本の画素の色に置き換える(その所で1%以上ある色 → 無ければ手本の色の一覧)
    const local = dominantColors(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, 0.01);
    const snap = (guess: string, what: string, exclude: Rgb[] = []) => {
      const result = snapToReference(guess, local, palette, exclude);
      if (result.hex !== guess.toUpperCase()) replaced.push(`${slot.id}の${what} ${guess.toUpperCase()}→${result.hex}(${result.from})`);
      return result.hex;
    };
    let color = fixed ? slot.look.color : snap(slot.look.color, "字");
    const used = [hexToRgb(color)];
    let strokeColor = fixed ? slot.look.strokeColor : slot.look.strokeColor ? snap(slot.look.strokeColor, "縁", used) : null;
    // 文字の色と縁取りの色が入れ替わっていたら直す。
    // E44: まず色のかたまりの重なりの順番で決め(innerColorSays)、はっきりしない時だけ今までの見分け方を使う
    const layered = fixed ? "keep" : strokeColor ? innerColorSays(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, color, strokeColor) : null;
    if (strokeColor && (layered === "swap" || (layered === null && strokeLooksSwapped(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, color, strokeColor)))) {
      [color, strokeColor] = [strokeColor, color];
    }
    if (layered && !fixed) console.info(`[exactCopy] ${slot.id}: 色の重なりの順番で、字の中は ${color}・縁は ${strokeColor}`);
    // AIが縁も帯も無いと答えた字幕(締めの段・強調)でも、箱の中の色のうち、字の色を外から囲んでいる色があれば縁にする
    // (日韓の手本の「ご予約ください!」は水色の字・白い細い縁・外に黄色い光なのに、縁なしと読まれ、黒い縁で描かれた)
    if (!fixed && !strokeColor && !slot.look.bandColor && (slot.id.startsWith("stage") || slot.id.startsWith("emphasis") || slot.id === "cta")) {
      const fillRgb = hexToRgb(color);
      const around = measured
        .map(rgbToHex)
        .find((candidate) => distance(hexToRgb(candidate), fillRgb) > 80 && innerColorSays(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, color, candidate) === "as-is");
      if (around) {
        strokeColor = around;
        console.info(`[exactCopy] ${slot.id}: 縁なしと読んだが、字${color}を${around}が外から囲んでいるので縁にする`);
      }
    }
    if (strokeColor) used.push(hexToRgb(strokeColor));
    const bandColor = fixed ? slot.look.bandColor : slot.look.bandColor ? snap(slot.look.bandColor, "帯", used) : null;
    slot.setLook({ ...slot.look, color, strokeColor, bandColor, glowColor: titleOnly ? null : keepGlow(slot.look.glowColor, measured, [color, strokeColor, bandColor]) });
    // 5. (EC-5)15書体で同じ文字を描いて比べ、書体と、字の色・縁の色の組み合わせを決める
    const text = textOf.get(slot.id);
    if (!text) console.info(`[exactCopy] ${slot.id}: 写っている文字が分からないので、描いて比べない`);
    if (text) {
      const box = slot.look.box;
      const px = (percent: number, size: number) => Math.max(0, Math.min(size, Math.round((percent / 100) * size)));
      // 字が切れないよう、上下は字の高さの2倍以上、左右は1割広げる(広げて入った上下の別の行は、行のかたまりで外す)
      const halfHeight = Math.max(box.heightPercent, (slot.charHeight ?? 0) * 2) * 0.9;
      const tried = await bestLook({
        pixels,
        width: SAMPLE_WIDTH,
        box: {
          x0: px(box.xPercent - box.widthPercent * 0.6, SAMPLE_WIDTH),
          x1: px(box.xPercent + box.widthPercent * 0.6, SAMPLE_WIDTH),
          y0: px(box.yPercent - halfHeight, SAMPLE_HEIGHT),
          y1: px(box.yPercent + halfHeight, SAMPLE_HEIGHT),
        },
        centerY: px(box.yPercent, SAMPLE_HEIGHT),
        text,
        color,
        strokeColor,
        currentFont: slot.look.fontFamily,
        orderFixed: layered !== null,
      }).catch((error: unknown) => {
        console.warn("[exactCopy] 書体を描いて比べられませんでした", error);
        return null;
      });
      if (!tried) console.info(`[exactCopy] ${slot.id}「${text}」: 字の形を取り出せない(字${color}・縁${strokeColor ?? "なし"}・箱${JSON.stringify(slot.look.box)})`);
      if (tried) console.info(`[exactCopy] ${slot.id}「${text}」: 一番近いのは ${tried.fontFamily}${tried.swapped ? "(字と縁の色を入れ替え)" : ""}・似かた${tried.score.toFixed(2)}`);
      const match = tried && tried.score >= MIN_MATCH_SCORE ? tried : null;
      if (match) fontConfirmed.add(slot.id);
      if (match && slot.id === "caption" && file) captionFontConfirmed.add(runKey(file.absolutePath));
      if (match && slot.id.startsWith("title") && file) titleFontScores.set(`${runKey(file.absolutePath)}:${slot.id}`, { score: match.score, font: match.fontFamily });
      if (match) {
        // E44: 重なりの順番で字の中の色が決まっている時は、描いて比べた結果で入れ替えない(太い縁の方が字の形に似て見えるため)
        if (match.swapped && strokeColor && layered === null) [color, strokeColor] = [strokeColor, color];
        // 書体は、もとの(AIが答えた)書体より、はっきり(0.05より多く)似ている時だけ替える(描いて比べる結果はぶれるため)
        const fontFamily = match.scoreOfCurrent !== undefined && match.score - match.scoreOfCurrent <= 0.05 ? slot.look.fontFamily : match.fontFamily;
        slot.setLook({ ...slot.look, fontFamily, color, strokeColor, bandColor, glowColor: titleOnly ? null : keepGlow(slot.look.glowColor, measured, [color, strokeColor, bandColor]) });
        console.info(`[exactCopy] ${slot.id}「${text}」: 描いて比べて ${match.fontFamily}${match.swapped ? "・字と縁の色を入れ替え" : ""}(似かた${match.score.toFixed(2)})`);
      }
    }
    let glowOf: string | null = null;
    if (!strokeColor && !bandColor && !titleOnly && (slot.id === "cta" || slot.id.startsWith("emphasis"))) {
      const glow = measureGlow(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, color);
      if (glow) {
        glowOf = glow;
        slot.setLook({ ...slot.look, color, strokeColor, bandColor, glowColor: glow });
        console.info(`[exactCopy] ${slot.id}: 字のまわりの光を画素から測った: ${glow}`);
      }
    }
    // 締めの段の縁の外側のもう1層(線か光)。光は、字・縁と離れた色の時だけ入れる(手本の「ご予約ください!」の黄色い光)
    if (slot.id.startsWith("stage") && strokeColor && !titleOnly) {
      const outer = measureOuterLayer(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, color, strokeColor);
      if (outer && [color, strokeColor].every((c) => distance(hexToRgb(c), hexToRgb(outer.color)) > 60)) {
        slot.setLook({
          ...slot.look,
          ...(outer.kind === "line" ? { outerStroke: { color: outer.color, widthPx: Math.max(1, Math.min(30, outer.widthPx)) } } : { glowColor: outer.color }),
        });
        console.info(`[exactCopy] ${slot.id}: 縁の外側にもう1層(${outer.kind === "line" ? "線" : "光"}・${outer.color}・太さ${outer.widthPx}px)`);
      }
    }
    // E44: 強調の縁の外側のもう1層(線か光)を測って覚える
    if (slot.id.startsWith("emphasis") && strokeColor) {
      const outer = measureOuterLayer(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, color, strokeColor);
      if (outer) {
        outerOf.set(slot.id, outer);
        console.info(`[exactCopy] ${slot.id}: 縁の外側にもう1層(${outer.kind === "line" ? "線" : "光"}・${outer.color}・太さ${outer.widthPx}px)`);
      }
    }
    // K-11: タイトルは、縁の見える太さと、縁の外側のもう1本の線を画面から測る(決め打ちの太さでは手本の半分ほどの細さだった。
    // 「白い字・青い縁・外に細い白の線」の外の線も描く)
    if (slot.id.startsWith("title") && strokeColor) {
      const strokeWidthPx = measureStrokeWidth(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, color, strokeColor);
      const outer = measureOuterLayer(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, color, strokeColor);
      slot.setLook({
        ...slot.look,
        // 字の高さの2割より太い縁は、測りまちがい(字のまわりの別の物を縁と数えた)として使わない(正解の動画で57.7pxと出た)
        ...(strokeWidthPx !== null && strokeWidthPx >= 1 && strokeWidthPx <= ((slot.charHeight ?? 3) / 100) * 1920 * 0.2
          ? { strokeWidthPx: Math.min(30, strokeWidthPx) }
          : {}),
        ...(outer && outer.kind === "line" ? { outerStroke: { color: outer.color, widthPx: Math.max(1, Math.min(30, outer.widthPx)) } } : {}),
        // 「光」と読んだ外側の層でも、縁とはっきり違う色(白い線と赤い縁など)なら、縁の外の厚みを数えて細い線として描く
        ...(outer && outer.kind === "glow" && distance(hexToRgb(outer.color), hexToRgb(strokeColor)) > 150
          ? (() => {
              // 言葉ごとに縁の色が違う行(日本=赤・韓国=青)は、その縁の色でも数える
              const lineNumber = Number(slot.id.slice("title".length));
              const partStrokes = refined.title.wordColors
                .filter((word) => Math.round(word.line) === lineNumber)
                .map((word) => word.strokeColor)
                .filter((c): c is string => !!c);
              // 灰色の縁は背景の壁の色と見分けにくいので、色の付いた縁(日本の赤・韓国の青)があればそちらだけで数える
              const chroma = (hex: string) => Math.max(...hexToRgb(hex)) - Math.min(...hexToRgb(hex));
              const colored = partStrokes.filter((c) => chroma(c) >= 60);
              const widthPx = measureOuterLineWidth(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, outer.color, colored.length > 0 ? colored : [strokeColor]);
              // 手本の外側の線は縁の半分ほど(日韓の正解: 縁6px・外3px)。数えた厚みが縁に近い時は、背景の明るい所も数えている
              const limit = strokeWidthPx !== null ? Math.max(1, strokeWidthPx * 0.6) : 12;
              return widthPx !== null && widthPx <= 12 ? { outerStroke: { color: outer.color, widthPx: Math.round(Math.max(1, Math.min(widthPx, limit)) * 10) / 10 } } : {};
            })()
          : {}),
      });
      console.info(`[exactCopy] ${slot.id}: 縁の太さ${strokeWidthPx ?? "測れない"}px${outer ? `・外側に${outer.kind === "line" ? "線" : "光"}(${outer.color}・${outer.widthPx}px)` : ""}・描く外側の線${JSON.stringify(slot.look.outerStroke ?? null)}`);
    }
    // EC-9: 強調とふつうの字幕の字の高さを測って、強調の大きさ(倍)を出す
    if (slot.id === "caption" || slot.id.startsWith("emphasis") || slot.id.startsWith("title")) {
      const inkBox = slot.look.box;
      // 縁の無い白い字は、まわりの光のそばの画素だけを数える(白い服まで数えて、字の3倍の高さになった)
      const around = strokeColor ?? bandColor ?? glowOf;
      let inkHeight = measureInkHeight(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, inkBox, color, around);
      // 強調は、出始めに一瞬大きくなる動きがあるので、出ていた秒(最大6つ)の真ん中の値にする
      const seenAt = slot.id.startsWith("emphasis") ? refined.emphasisStyles[Number(slot.id.slice("emphasis".length)) - 1]?.seen ?? [] : [];
      if (seenAt.length >= 2 && file.kind === "video") {
        const step = Math.max(1, Math.floor(seenAt.length / 6));
        const inks: number[] = [];
        for (const seconds of seenAt.filter((_, i) => i % step === 0)) {
          const shot = await frameOf(seconds);
          if (!shot || shot.length < SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) continue;
          const one = measureInkHeight(shot, SAMPLE_WIDTH, SAMPLE_HEIGHT, inkBox, color, around);
          if (one !== null && one >= 0.8 && one <= 15) inks.push(one);
        }
        if (inks.length >= 2) inkHeight = inks.sort((a, b) => a - b)[(inks.length - 1) >> 1];
      }
      if (inkHeight !== null && inkHeight >= 0.8 && inkHeight <= 15) inkOf.set(slot.id, inkHeight);
      if (slot.id.startsWith("emphasis")) console.info(`[exactCopy] ${slot.id}: 字の高さ${inkHeight?.toFixed(2) ?? "測れない"}%(${secondsOf(slot.look)}秒・箱 縦${inkBox.yPercent.toFixed(1)}%・高さ${inkBox.heightPercent.toFixed(1)}%)`);
    }
    if (slot.setCharHeight) {
      // 最後の一言が縁の無い白い字なら、まわりの光のそばの画素だけを数える(白い服まで数えて120pxになった。手本は約64px)
      let ink = measureInkHeight(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, color, strokeColor ?? bandColor ?? glowOf, !strokeColor && !!bandColor);
      // ふつうの字幕は、場面によって少し大きく出す物がある(ランキングの正解は3.5秒だけ66px・ほかは56〜60px)。
      // 1つの場面だけで測ると大きすぎたので、動画のあちこち12場面でも測り、真ん中の値にする
      if (slot.id === "caption" && file.kind === "video") {
        const duration = await durationOf(file.absolutePath).catch(() => 0);
        const inks: number[] = ink !== null && ink >= 0.8 && ink <= 12 ? [ink] : [];
        const tall = { ...slot.look.box, heightPercent: slot.look.box.heightPercent * 1.6 };
        for (let k = 0; k < 12 && duration > 2; k++) {
          const shot = await frameOf(Math.round(((duration - 1) * (k + 0.5)) / 12 * 10) / 10);
          if (!shot || shot.length < SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) continue;
          const one = measureInkHeight(shot, SAMPLE_WIDTH, SAMPLE_HEIGHT, tall, color, strokeColor ?? bandColor, !strokeColor && !!bandColor);
          if (one !== null && one >= 0.8 && one <= 12) inks.push(one);
        }
        if (inks.length >= 3) {
          const sorted = [...inks].sort((a, b) => a - b);
          const middle = sorted[Math.floor(sorted.length / 2)];
          console.info(`[exactCopy] caption: 字の高さを${inks.length}場面で測った(${sorted.map((v) => v.toFixed(2)).join("・")}%) → 真ん中の${middle.toFixed(2)}%`);
          ink = middle;
          // 強調の大きさ(倍)も、1つの場面ではなく、この真ん中の値と比べる
          inkOf.set("caption", middle);
        }
      }
      // 文字の大きさ(px)は字の高さより少し大きい。測った値がとんでもない時(背景を数えた等)は、AIの答えのまま
      // 大きく出した写真の名前(帯の中の字)は、帯の高さから字の大きさを出す
      if (slot.id === "popupName" && bandColor && !strokeColor) {
        const bandHeight = measureBandHeight(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, slot.look.box, bandColor);
        if (bandHeight !== null && bandHeight >= 2 && bandHeight <= 15) {
          console.info(`[exactCopy] popupName: 帯の高さ${bandHeight.toFixed(2)}%から、字の大きさ${(bandHeight / BAND_HEIGHT_RATIO).toFixed(2)}%(字の高さで測ると${ink?.toFixed(2) ?? "測れない"}%)`);
          ink = (bandHeight / BAND_HEIGHT_RATIO) * INK_RATIO;
        }
      }
      if (ink !== null && ink >= 0.8 && ink <= 12) slot.setCharHeight(ink / INK_RATIO);
      console.info(`[exactCopy] ${slot.id}: 字の高さ${ink === null ? "測れない" : `${ink.toFixed(2)}%`}(${secondsOf(slot.look)}秒・箱${JSON.stringify(slot.look.box)}・字${color}・外${strokeColor ?? bandColor ?? "なし"})`);
    }
  }
  // サブタイトルの2行目から、描いて比べて書体が決まらなかった行は、1行目と同じ書体にする(AIの答えは読むたびに変わり、
  // 日韓の正解で2行目だけ丸いポップ体(Mochiy Pop One)になり、太い縁と重なって字が塊に見えた。手本は2行とも同じ太いゴシック)
  const firstTitle = refined.title.lines[0];
  refined.title.lines.forEach((line, i) => {
    if (i === 0 || !firstTitle || fontConfirmed.has(`title${i + 1}`) || line.fontFamily === firstTitle.fontFamily) return;
    console.info(`[exactCopy] title${i + 1}: 書体が描いて比べて決まらないので、AIの答え(${line.fontFamily})でなく1行目と同じ${firstTitle.fontFamily}にする`);
    const slot = slots.find((item) => item.id === `title${i + 1}`);
    if (slot) slot.setLook({ ...slot.look, fontFamily: firstTitle.fontFamily });
    else refined.title.lines[i] = { ...line, fontFamily: firstTitle.fontFamily };
  });
  // 内藤さん12/1: AIの答えた色を手本の画素の色に置き換えた所(PCCSでの置き換え・AIの答えのまま残す決まりはやめた)
  console.info(`[exactCopy] AIの答えの色を手本の色に置き換えた: ${replaced.length}か所${replaced.length ? `(${replaced.join(" / ")})` : ""}`);
  // K-23(12/1 改): 順位の数字は、縁の色がどの順位も同じで、字の色が順位ごとに違う(金・銀・銅・黒など)。
  // 字と縁の2色の組のうち、半分を超える順位に出てくる色を共通の縁とし、字がその色になっている順位は字と縁を入れ替える。
  // (前は「2番目からは明るさが多数と同じ」とし、ランキングの手本2本とも、4位以下の黒い字・白い縁を白い字・黒い縁に入れ替えていた。
  //  1位の金の字・白い縁も、色の重なりの見分けで逆になることがあった)
  const numberLooks = refined.frames?.numberLooks;
  if (numberLooks && numberLooks.length >= 2) {
    const commonStroke = commonStrokeOf(numberLooks);
    if (commonStroke) {
      numberLooks.forEach((look, i) => {
        if (!look.strokeColor) return;
        const fillIsCommon = distance(hexToRgb(look.color), hexToRgb(commonStroke)) < 60;
        const strokeIsCommon = distance(hexToRgb(look.strokeColor), hexToRgb(commonStroke)) < 60;
        if (!fillIsCommon || strokeIsCommon) return;
        console.info(`[exactCopy] number${i + 1}: 字${look.color}・縁${look.strokeColor} は、ほかの順位と共通の縁の色${commonStroke}が字になっているので入れ替える`);
        numberLooks[i] = { ...look, color: look.strokeColor, strokeColor: look.color };
      });
      // 字の中の色を、共通の縁に囲まれた画素から測り直す(ランキングのいつもの手本で、3位の銅が背景の灰になった)
      numberLooks.forEach((look, i) => {
        const shot = numberShots.get(`number${i + 1}`);
        if (!shot || !look.strokeColor || distance(hexToRgb(look.strokeColor), hexToRgb(commonStroke)) >= 60) return;
        const fill = measureEnclosedFill(shot.pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, shot.box, look.strokeColor);
        if (!fill || fill.count < 30 || distance(hexToRgb(fill.color), hexToRgb(look.color)) < 30) return;
        console.info(`[exactCopy] number${i + 1}: 縁に囲まれた画素(${fill.count}個)から、字の色を ${look.color} → ${fill.color}`);
        numberLooks[i] = { ...look, color: fill.color };
      });
      // AIが答えた見た目の数が枠の数(4位まで)より少ない時は、足りない順位も1位と同じ場面で測って足す
      // (ランキングの正解で、AIが2位までしか答えず、3位から下の見た目が型に無かった)
      const firstShot = numberShots.get("number1");
      const wanted = Math.min(4, refined.frames?.count ?? 0);
      for (let i = numberLooks.length; firstShot && i < wanted; i++) {
        const box = rankNumberBox(i);
        const fill = box ? measureEnclosedFill(firstShot.pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, box, commonStroke) : null;
        if (!box || !fill || fill.count < 30) break;
        const last = numberLooks[numberLooks.length - 1];
        console.info(`[exactCopy] number${i + 1}: AIの答えに無いので、縁に囲まれた画素(${fill.count}個)から 字${fill.color}・縁${commonStroke} を足す`);
        numberLooks.push({ ...last, color: fill.color, strokeColor: commonStroke, box });
      }
      // 1位の字の高さは、字と縁の向きが決まった後の字の色で測り直す
      // (向きが逆のまま白を字として測り、縁まで入った高さになって、数字が手本の約1.1倍になった)
      const first = numberShots.get("number1");
      const firstLook = numberLooks[0];
      if (first && firstLook.strokeColor && refined.frames) {
        const ink = measureInkHeight(first.pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, first.box, firstLook.color, firstLook.strokeColor);
        if (ink !== null && ink >= 0.8 && ink <= 12) {
          console.info(`[exactCopy] number1: 向きを決めた後の字#${firstLook.color.replace("#", "")}で、字の高さ${ink.toFixed(2)}%`);
          refined.frames.numberCharHeightPercent = ink / INK_RATIO;
        }
      }
    }
  }
  // K-11: タイトルの行ごとの字の大きさ(1行目に対する倍)。手本の「1行目は小さい問いかけ、2〜3行目は大きいテーマ」を、1つの大きさにしていた
  const firstTitleInk = inkOf.get("title1");
  if (firstTitleInk) {
    refined.title.lines.forEach((line, i) => {
      const ink = inkOf.get(`title${i + 1}`);
      if (i > 0 && ink) line.sizeScale = Math.min(3, Math.max(0.4, ink / firstTitleInk));
    });
  }
  const captionInk = inkOf.get("caption");
  if (captionInk) {
    refined.emphasisStyles.forEach((style, i) => {
      const ink = inkOf.get(`emphasis${i + 1}`);
      if (ink) style.scale = Math.min(2.2, Math.max(0.8, ink / captionInk));
    });
    console.info(`[exactCopy] 強調の大きさ(倍): ${refined.emphasisStyles.map((style) => style.scale.toFixed(2)).join("・")}`);
  }
  // E44: 外側の線はそのまま、外側の光は(光の色が無ければ)光の色として入れる
  refined.emphasisStyles.forEach((style, i) => {
    const outer = outerOf.get(`emphasis${i + 1}`);
    if (!outer) return;
    // 光(ぼんやりした外側の層)は、字そのものや影を取り違えやすく、色が手本と違った(赤い字に赤い光など)ので使わない
    if (outer.kind === "line") style.outerStroke = { color: outer.color, widthPx: Math.max(1, Math.min(30, outer.widthPx)) };
  });
  // E44: 測った画面に写っていた文字が、その種類の手本の例と違う時は、別の字幕を測っている(色も別物になる)ので、その種類は入れない
  const matched = refined.emphasisStyles.filter((style, i) => {
    const seen = textOf.get(`emphasis${i + 1}`);
    const examples = [...style.role.matchAll(/「([^」]+)」/g)].map((match) => match[1]);
    if (!seen || examples.length === 0 || examples.some((example) => sameCaption(seen, example))) return true;
    console.info(`[exactCopy] emphasis${i + 1}: 測った所の文字「${seen}」が、手本の例「${examples.join("」「")}」と違うので、この種類は入れない`);
    return false;
  });
  // 全部が外れる時は、文字の読み違い(看護師の「完璧」を「先輩」と読んだ)とみて残す。強調が1つも無い型になると、タイトルの見た目で強調してしまう
  const kept = matched.length > 0 ? matched : refined.emphasisStyles;
  refined.emphasisStyles = kept;
  // 内藤さん12/1: 取りこぼしの確かめ。手本の字幕の調べで2回以上出た見た目のうち、型の字幕・強調のどれにも入らなかった物
  // (②の型で、手本にある紫の強調が型から落ちた例があった)
  const surveyedLooks = file ? surveyLooksByFile.get(runKey(file.absolutePath)) ?? [] : [];
  const keptLooks = [refined.caption.look, ...refined.emphasisStyles.map((style) => style.look)].map((look) => ({ color: look.color, edge: look.strokeColor ?? look.bandColor ?? null }));
  const missed = missedLooks(surveyedLooks, keptLooks);
  console.info(
    `[exactCopy] 取りこぼしの確かめ(字幕の見た目): 調べた見た目${surveyedLooks.length}組のうち、2回以上出て型に入らなかった物${missed.length}組${missed.length ? `(${missed.map((look) => `「${look.text}」字${look.fill}・縁${look.edge ?? "なし"}・${look.count}回`).join(" / ")})` : ""}`
  );
  // 4. カードの中の名前の高さを、画素から測る(AIはカードの下端からの高さを大きめに読み、絵を入れる所が狭くなった)
  const compare = refined.compare;
  if (compare) {
    const pixels = await frameOf(secondsOf(compare.name.look));
    if (pixels && pixels.length >= SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) {
      const cardWidth = (compare.rightPercent - compare.leftPercent - compare.gapPercent) / 2;
      const card = { xPercent: compare.leftPercent + cardWidth / 2, yPercent: compare.yPercent, widthPercent: cardWidth, heightPercent: compare.heightPercent };
      const center = measureNameCenter(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, card, compare.name.look.color);
      if (center !== null) compare.name.fromBottomPercent = compare.yPercent + compare.heightPercent / 2 - center;
    }
  }
  // K-20: 比べるカードの左右・上下と、選ばれた方の丸の太さ・大きさ・高さを画面から測る
  if (compare) {
    const pixels = await frameOf(secondsOf(compare.name.look));
    const fillColor = compare.fillColor ?? "#FFFFFF";
    if (pixels && pixels.length >= SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) {
      const duration = file.kind === "video" ? await durationOf(file.absolutePath).catch(() => 0) : 0;
      const borderShots: Uint8Array[] = [];
      for (let k = 0; k < 10 && duration > 6 && !compare.fillColor; k++) {
        const frame = await frameOf(Math.round(((duration - 3) * (k + 0.5)) / 10 * 10) / 10);
        if (frame && frame.length >= SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) borderShots.push(new Uint8Array(frame.buffer, frame.byteOffset, SAMPLE_WIDTH * SAMPLE_HEIGHT * 3));
      }
      const cards =
        measureCompareCards(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, { top: compare.yPercent - compare.heightPercent / 2, bottom: compare.yPercent + compare.heightPercent / 2 }, fillColor) ??
        // 中が透けたカードは塗りの色で測れないので、縁の線で測る(AIの答えた左右は読むたびに8〜10%と変わり、カードの色がずれた。2026-12-13)
        (compare.borderColor ? measureCardBorders(borderShots, SAMPLE_WIDTH, SAMPLE_HEIGHT, compare, compare.borderColor) : null);
      if (cards) {
        console.info(
          `[exactCopy] 比べるカード: 横${compare.leftPercent}〜${compare.rightPercent}%・すき間${compare.gapPercent}%・縦${compare.yPercent - compare.heightPercent / 2}〜${compare.yPercent + compare.heightPercent / 2}% → 横${cards.left}〜${cards.right}%・すき間${cards.gap}%・縦${cards.top}〜${cards.bottom}%`
        );
        const bottomBefore = compare.yPercent + compare.heightPercent / 2;
        compare.leftPercent = cards.left;
        compare.rightPercent = cards.right;
        compare.gapPercent = cards.gap;
        compare.yPercent = Math.round(((cards.top + cards.bottom) / 2) * 10) / 10;
        compare.heightPercent = Math.round((cards.bottom - cards.top) * 10) / 10;
        // 名前の高さ(カードの下端から)は、カードの下端が動いた分だけ直す
        compare.name.fromBottomPercent = Math.max(0.5, compare.name.fromBottomPercent + (cards.bottom - bottomBefore));
      }
    }
    if (compare.marker && file.kind === "video") {
      const duration = await durationOf(file.absolutePath).catch(() => 0);
      const shots: Uint8Array[] = [];
      for (let k = 0; k < 24 && duration > 2; k++) {
        const frame = await frameOf(Math.round(((duration - 1) * (k + 0.5)) / 24 * 10) / 10);
        if (frame && frame.length >= SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) shots.push(new Uint8Array(frame.buffer, frame.byteOffset, SAMPLE_WIDTH * SAMPLE_HEIGHT * 3));
      }
      const cardWidth = (compare.rightPercent - compare.leftPercent - compare.gapPercent) / 2;
      const boxes = [0, 1].map((k) => ({
        xPercent: compare.leftPercent + cardWidth / 2 + k * (cardWidth + compare.gapPercent),
        yPercent: compare.yPercent,
        widthPercent: cardWidth,
        heightPercent: compare.heightPercent,
      }));
      const ring = measureMarker(shots, SAMPLE_WIDTH, SAMPLE_HEIGHT, boxes, compare.marker.color);
      if (ring) {
        console.info(`[exactCopy] 選ばれた方の丸: 太さ${compare.marker.strokeWidthPx}px → ${ring.strokeWidthPx}px・直径はカードの幅の${ring.diameterRatio}倍・中心はカードの上から${ring.centerFromTopRatio}`);
        compare.marker = { ...compare.marker, ...ring };
      }
      // 内藤さん12/1: 丸の色も手本の画素の色にする。丸は短い間しか出ないので(日韓のいつもの手本は4.5秒あたりだけ)、
      // 0.5秒ごとの小さな場面で、カードの中で0.3%以上ある鮮やかな色を拾う(24場面だけだと丸の赤を取りこぼした)
      const vivid = (rgb: Rgb) => Math.max(...rgb) > 90 && (Math.max(...rgb) - Math.min(...rgb)) / Math.max(...rgb) > 0.45;
      const ringColors: Rgb[] = [];
      for (let t = 0.5; t < duration - 0.3 && t < 180; t += 0.5) {
        const small = await rgbFrameAt(file, Math.round(t * 10) / 10, 108, 192).catch(() => null);
        if (!small || small.length < 108 * 192 * 3) continue;
        const view = new Uint8Array(small.buffer, small.byteOffset, 108 * 192 * 3);
        for (const box of boxes) ringColors.push(...dominantColors(view, 108, 192, box, 0.003).filter(vivid));
      }
      palette.add(ringColors, "丸(カードの中)");
      const before = compare.marker.color;
      compare.marker.color = snapToReference(before, ringColors, palette).hex;
      console.info(`[exactCopy] 丸の色: AIの答え${before.toUpperCase()} → 手本の画素${compare.marker.color}`);
    }
    // 2026-12-13: カードごとに色が違う手本(左は赤・右は青)では、カードごとの中の色・透けない度合い・名前の字の色を測る
    if (file.kind === "video") {
      const duration = await durationOf(file.absolutePath).catch(() => 0);
      const shots: Uint8Array[] = [];
      for (let k = 0; k < 12 && duration > 2; k++) {
        const frame = await frameOf(Math.round(((duration - 3) * (k + 0.5)) / 12 * 10) / 10);
        if (frame && frame.length >= SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) shots.push(new Uint8Array(frame.buffer, frame.byteOffset, SAMPLE_WIDTH * SAMPLE_HEIGHT * 3));
      }
      const cards = measureCardColors(shots, SAMPLE_WIDTH, SAMPLE_HEIGHT, compare);
      if (cards) {
        compare.cards = cards;
        console.info(`[exactCopy] カードごとの色: ${cards.map((card, i) => `${i + 1}枚目 中${card.fill ? `${card.fill.color}(透けない度合い${card.fill.opacity})` : "なし"}・名前${card.nameColor ?? "測れない"}`).join(" / ")}`);
      }
    }
    // 内藤さん12/1: カードの縁と中の色も手本の画素の色にする(カードの所で1%以上ある色)
    const cardPixels = await frameOf(secondsOf(compare.name.look));
    if (cardPixels && cardPixels.length >= SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) {
      const cardWidth = (compare.rightPercent - compare.leftPercent - compare.gapPercent) / 2;
      const card = { xPercent: compare.leftPercent + cardWidth / 2, yPercent: compare.yPercent, widthPercent: cardWidth, heightPercent: compare.heightPercent };
      const inCard = dominantColors(cardPixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, card, 0.01);
      // 縁は、カードの外側の細い帯(左の端)で測る
      const edgeBox = { xPercent: compare.leftPercent + 0.6, yPercent: compare.yPercent, widthPercent: 1.2, heightPercent: compare.heightPercent * 0.8 };
      const onEdge = dominantColors(cardPixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, edgeBox, 0.05);
      palette.add([...inCard, ...onEdge], "カード");
      const fillBefore = compare.fillColor;
      if (compare.fillColor) compare.fillColor = snapToReference(compare.fillColor, inCard, palette).hex;
      const borderBefore = compare.borderColor;
      if (compare.borderColor) compare.borderColor = snapToReference(compare.borderColor, onEdge, palette, compare.fillColor ? [hexToRgb(compare.fillColor)] : []).hex;
      console.info(`[exactCopy] カードの色: 中 ${fillBefore ?? "なし"} → ${compare.fillColor ?? "なし"}・縁 ${borderBefore ?? "なし"} → ${compare.borderColor ?? "なし"}`);
    }
  }
  // K-21: 大きく出した項目の名前が出ている長さを、0.5秒ごとの場面で測る
  const popupBox = refined.frames?.popup;
  if (popupBox && popupBox.name.look.bandColor && file.kind === "video") {
    const duration = await durationOf(file.absolutePath).catch(() => 0);
    const shots: { seconds: number; pixels: Uint8Array }[] = [];
    for (let t = 0.5; t < duration - 0.5 && shots.length < 300; t += 0.5) {
      const frame = await rgbFrameAt(file, Math.round(t * 10) / 10, 108, 192).catch(() => null);
      if (frame && frame.length >= 108 * 192 * 3) shots.push({ seconds: t, pixels: new Uint8Array(frame.buffer, frame.byteOffset, 108 * 192 * 3) });
    }
    const seconds = measureShownSeconds(shots, 108, 192, { xPercent: popupBox.xPercent, yPercent: popupBox.name.yPercent, widthPercent: popupBox.widthPercent }, popupBox.name.look.bandColor, popupBox.name.look.color);
    if (seconds !== null) {
      console.info(`[exactCopy] 大きく出した項目の名前が出ている長さ: AIの答え${popupBox.seconds}秒 → 画面から${seconds}秒(真ん中の値)`);
      popupBox.seconds = seconds;
    }
    // 写真を出す長さは項目ごとに違う(ランキングの正解は1〜18秒)ので、出た順に1つずつ測る。真ん中の値は、項目の数が多い時の残りに使う
    const items = measurePopupItems(shots, 108, 192, popupBox, popupBox.name.yPercent, popupBox.name.look.bandColor);
    if (items) {
      const sorted = [...items.itemSeconds].sort((a, b) => a - b);
      console.info(`[exactCopy] 大きく出した写真の長さ(出た順): ${items.itemSeconds.join("・")}秒(始まり${items.startSeconds.join("・")}秒)・名前は${items.nameUntilNext ? "次の項目まで残す" : "写真と一緒に消す"}`);
      popupBox.itemSeconds = items.itemSeconds;
      popupBox.nameUntilNext = items.nameUntilNext;
      popupBox.seconds = sorted[Math.floor(sorted.length / 2)];
    }
  }
  // 内藤さん11/30①: 字幕の中で色を変えた言葉の色も、AIの答え(ピンク・真っ赤など毎回違う)でなく、手本の画面で測った色にする。
  // 測れなければ、手本に無い物として色を変えない(ピンクの言葉が手本に無いのに出ていた)
  const accentWords = refined.caption.accentWords;
  if (accentWords && file.kind === "video") {
    const duration = await durationOf(file.absolutePath).catch(() => 0);
    const shots: Uint8Array[] = [];
    for (let k = 0; k < 24 && duration > 2; k++) {
      const frame = await frameOf(Math.round(((duration - 1) * (k + 0.5)) / 24 * 10) / 10);
      if (frame && frame.length >= SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) shots.push(new Uint8Array(frame.buffer, frame.byteOffset, SAMPLE_WIDTH * SAMPLE_HEIGHT * 3));
    }
    const caption = refined.caption;
    const lineHeight = caption.charHeightPercent * 1.3;
    const top = caption.topPercent - lineHeight * 0.3;
    const bottom = caption.topPercent + lineHeight * Math.max(2, Math.round(caption.lines));
    const box = { xPercent: caption.xPercent, yPercent: (top + bottom) / 2, widthPercent: caption.maxWidthPercent, heightPercent: bottom - top };
    const measured = measureAccentWords(shots, SAMPLE_WIDTH, SAMPLE_HEIGHT, box, caption.look.color, caption.look.strokeColor ?? caption.look.bandColor ?? "#FFFFFF");
    if (measured.color && measured.share >= 0.02) {
      console.info(`[exactCopy] 字幕で色を変えた言葉の色: AIの答え${accentWords.color} → 画面で測った${measured.color}(字幕の字の${Math.round(measured.share * 100)}%)`);
      caption.accentWords = { ...accentWords, color: measured.color };
    } else {
      console.info(`[exactCopy] 字幕で色を変えた言葉の色: AIの答え${accentWords.color}は画面で測れない(${measured.color ?? "色なし"}・${Math.round(measured.share * 100)}%)ので、言葉の色は変えない`);
      caption.accentWords = null;
    }
  }
  // 7. (EC-12)ランキングの枠の横の位置と幅を、枠の上の縁の横線から測る
  const rankFrames = refined.frames;
  if (rankFrames && rankFrames.borderColor && rankFrames.count >= 2) {
    const pixels = await frameOf(secondsOf(refined.caption.look));
    if (pixels && pixels.length >= SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) {
      const each = (rankFrames.bottomPercent - rankFrames.topPercent - rankFrames.gapPercent * (rankFrames.count - 1)) / rankFrames.count;
      const tops = Array.from({ length: rankFrames.count }, (_, i) => rankFrames.topPercent + i * (each + rankFrames.gapPercent));
      const span = measureFrameSpan(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, tops, rankFrames.borderColor, ((rankFrames.cornerRadiusPx / 1080) * 100) * 0.9);
      if (span && span.widthPercent > 10 && span.widthPercent < 60) {
        console.info(`[exactCopy] ランキングの枠: 横${rankFrames.xPercent}%・幅${rankFrames.widthPercent}% → 横${span.xPercent}%・幅${span.widthPercent}%`);
        rankFrames.xPercent = span.xPercent;
        rankFrames.widthPercent = span.widthPercent;
      }
      // 内藤さん12/1: 枠の線と中の色も手本の画素の色にする。線は1つ目の枠の左の端の細い帯、中は枠の内側で測る
      const left = rankFrames.xPercent - rankFrames.widthPercent / 2;
      const edgeBox = { xPercent: left + 0.5, yPercent: tops[0] + each / 2, widthPercent: 1, heightPercent: each * 0.6 };
      const onEdge = dominantColors(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, edgeBox, 0.05);
      const inside = dominantColors(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, { xPercent: rankFrames.xPercent, yPercent: tops[0] + each / 2, widthPercent: rankFrames.widthPercent * 0.8, heightPercent: each * 0.6 }, 0.01);
      palette.add([...onEdge, ...inside], "ランキングの枠");
      const borderBefore = rankFrames.borderColor;
      rankFrames.borderColor = snapToReference(rankFrames.borderColor, onEdge, palette).hex;
      const fillBefore = rankFrames.fillColor;
      if (rankFrames.fillColor) rankFrames.fillColor = snapToReference(rankFrames.fillColor, inside, palette, [hexToRgb(rankFrames.borderColor)]).hex;
      console.info(`[exactCopy] ランキングの枠の色: 線 ${borderBefore} → ${rankFrames.borderColor}・中 ${fillBefore ?? "なし"} → ${rankFrames.fillColor ?? "なし"}`);
    }
  }
  // 画面の鮮やかな色のうち、色の一覧のどれとも離れている色(背景の物も入る)
  const screenColors: Rgb[] = [];
  for (const frame of frames.values()) {
    const pixels = await frame;
    if (pixels && pixels.length >= SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) screenColors.push(...dominantColors(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, { xPercent: 50, yPercent: 50, widthPercent: 100, heightPercent: 100 }, 0.002));
  }
  const outside = new ReferencePalette();
  outside.add(colorsNotInPalette(screenColors, palette), "画面");
  console.info(`[exactCopy] 取りこぼしの確かめ(色): 色の一覧${palette.size}色。画面の鮮やかな色のうち一覧から離れている色${outside.size}色${outside.size ? `(${outside.colors.map((c) => rgbToHex(c.rgb)).join(" ")})` : ""}`);
  // 6. (EC-6)タイトルの帯の透け方と本当の色を測る
  const band = refined.title.band;
  const titleLook = refined.title.lines[0];
  const titlePixels = titleLook ? await frameOf(secondsOf(titleLook)) : null;
  const titlePixelsOk = !!titlePixels && titlePixels.length >= SAMPLE_WIDTH * SAMPLE_HEIGHT * 3;
  // K-14: タイトルの行ごとの縦横の範囲を、画面の字と縁の色の組から測り、字の大きさ・行ごとの大きさ・位置・幅を決める
  // (全部の行が測れた時だけ。測れたら、下の縦の位置の測り方は使わない)
  let titleMeasured = false;
  if (titlePixels && titlePixelsOk) {
    const lines = refined.title.lines;
    let below = 0;
    const extents = lines.map((line, i) => {
      const edge = line.strokeColor ?? line.bandColor;
      const pairs: [string, string][] = [
        ...(edge ? [[line.color, edge] as [string, string]] : []),
        ...refined.title.wordColors
          .filter((word) => Math.round(word.line) === i + 1)
          .flatMap((word) => {
            const wordEdge = word.strokeColor ?? edge;
            return wordEdge ? [[word.color, wordEdge] as [string, string]] : [];
          }),
      ];
      const top = Math.max(0, Math.min(...lines.map((l) => l.box.yPercent - l.box.heightPercent)) - 6);
      const bottom = Math.min(45, Math.max(...lines.map((l) => l.box.yPercent + l.box.heightPercent)) + 6);
      const fills = [...lines.map((l) => l.color), ...refined.title.wordColors.map((word) => word.color)];
      const grow = edge
        ? { vertical: fills.map((fill) => [fill, edge] as [string, string]), wide: ["#222222", "#FFFFFF"].map((fill) => [fill, edge] as [string, string]) }
        : undefined;
      // K-15: 変わらない画素から行の範囲が分かっている時は、その範囲の中だけで測り、測れなければその範囲を使う
      // (画面全体で探すと、同じ色の組の別の物まで入った。ランキングの正解で、1行目の幅が手本の約2倍になった)
      const known = stableTitle?.[i];
      const region = known
        ? { x0: Math.max(0, known.left - 1), x1: Math.min(100, known.right + 1), y0: Math.max(0, known.top - 0.5), y1: Math.min(100, known.bottom + 0.5) }
        : { x0: 0, x1: 100, y0: top, y1: bottom };
      const measuredExtent = measureTitleLine(titlePixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, region, pairs, known ? (known.top + known.bottom) / 2 : line.box.yPercent, grow, known ? 0 : below);
      // 測った範囲が行の範囲からはみ出した時(となりの行まで伸びた)は、行の範囲を使う
      const inside = measuredExtent && (!known || (measuredExtent.top >= region.y0 - 0.3 && measuredExtent.bottom <= region.y1 + 0.3));
      const extent = inside ? measuredExtent : known ? { top: known.top, bottom: known.bottom, left: known.left, right: known.right } : null;
      if (extent) below = extent.bottom;
      return extent;
    });
    const ordered = extents.every((extent, i) => extent && (i === 0 || extent.top >= extents[i - 1]!.top - 0.3));
    if (ordered && extents.length > 0) {
      const found = extents as { top: number; bottom: number; left: number; right: number }[];
      // 測った行の高さには、上下の縁と外側の線が入っている。字の高さは、その分を引いた物にする
      // (日韓の正解で、縁10px・外の線4pxの分まで字と数え、サブタイトルが手本の約1.6倍の大きさになった)
      const edgePercent = (i: number) => {
        const line = lines[i];
        if (!line.strokeColor) return 0;
        return (((line.strokeWidthPx ?? 0) + (line.outerStroke?.widthPx ?? 0)) * 2 * 100) / 1920;
      };
      const inks = found.map((extent, i) => {
        const whole = extent.bottom - extent.top;
        // 字の色の画素の高さを数えられれば、それを使う(縁を引くと、縁の入っていない行では小さくなりすぎた。
        // ランキングの正解の2・3行目が手本の0.85〜0.9倍になった)
        const fills = [lines[i].color, ...refined.title.wordColors.filter((word) => Math.round(word.line) === i + 1).map((word) => word.color)];
        const fill = measureFillHeight(titlePixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, extent, fills);
        if (fill !== null && fill >= whole * 0.4 && fill <= whole + 0.2) return fill;
        const ink = whole - edgePercent(i);
        return ink >= whole * 0.4 ? ink : whole;
      });
      console.info(`[exactCopy] タイトルの行ごとの字の高さ: ${inks.map((ink, i) => `${i + 1}行目${ink.toFixed(2)}%(行の範囲${(found[i].bottom - found[i].top).toFixed(2)}%)`).join("・")}`);
      refined.title.charHeightPercent = Math.round((inks[0] / INK_RATIO) * 100) / 100;
      // 行ごとの大きさの比は、行の幅÷字の数(1字あたりの幅)で決める。字の高さは、縁が下の黒い髪とつながると長く測れた
      // (2026-12-03 鈴木さん「サブタイトルがデカすぎ」。日韓の正解の2行目が、字の高さでは1行目の1.53倍、1字あたりの幅では0.9倍で、
      // 生成の2行目が手本の約1.4倍になった)。行の字がわからない行があれば、これまでどおり字の高さで決める
      const perChar = found.map((extent, i) => {
        const text = textOf.get(`title${i + 1}`);
        const count = text ? visualCharCount(text) : 0;
        return count >= 2 ? (extent.right - extent.left) / count : null;
      });
      // AIが2行分をまとめて1行と読んだ時(ランキングの正解で、1行目を「原先生の…芸能人ランキン」と読んだ)は、字の数が合わないので使わない
      const texts = found.map((_, i) => textOf.get(`title${i + 1}`) ?? "");
      const overlapping = texts.some((a, i) => texts.some((b, j) => i !== j && sharesRun(a, b, 4)));
      const byWidth = !overlapping && perChar.every((width) => width !== null && width > 0);
      if (overlapping) console.info(`[exactCopy] タイトルの行の字が重なっている(${texts.map((text) => `「${text}」`).join("・")})ので、行ごとの大きさは字の高さで決める`);
      if (byWidth && found.length >= 2)
        console.info(`[exactCopy] タイトルの行ごとの1字あたりの幅: ${perChar.map((width, i) => `${i + 1}行目${width!.toFixed(2)}%`).join("・")}(字の高さの比 ${inks.map((ink) => (ink / inks[0]).toFixed(2)).join("・")} → 幅の比 ${perChar.map((width) => (width! / perChar[0]!).toFixed(2)).join("・")} を使う)`);
      lines.forEach((line, i) => {
        const ratio = byWidth ? perChar[i]! / perChar[0]! : inks[i] / inks[0];
        line.sizeScale = i === 0 ? undefined : Math.min(3, Math.max(0.4, ratio));
      });
      refined.title.yPercent = Math.round(((found[0].top + found[found.length - 1].bottom) / 2) * 10) / 10;
      const lefts = found.map((extent) => extent.left);
      const centers = found.map((extent) => (extent.left + extent.right) / 2).sort((a, b) => a - b);
      // K-15: 揃え方も測った範囲から決める(行の真ん中がそろい、左端がそろっていなければ真ん中揃え。逆なら左揃え)
      if (found.length >= 2) {
        const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
        const leftSpread = spread(lefts);
        const centerSpread = spread(centers);
        const align = centerSpread <= 4 && leftSpread > 5 ? "center" : leftSpread <= 2 && centerSpread > 4 ? "left" : refined.title.align;
        if (align !== refined.title.align) console.info(`[exactCopy] タイトルの揃え方: AIの答え${refined.title.align} → 画面から${align}(左端のばらつき${leftSpread.toFixed(1)}%・真ん中のばらつき${centerSpread.toFixed(1)}%)`);
        refined.title.align = align;
      }
      refined.title.xPercent = Math.round((refined.title.align === "left" ? Math.min(...lefts) : centers[Math.floor(centers.length / 2)]) * 10) / 10;
      refined.title.maxWidthPercent = Math.round(Math.min(96, Math.max(...found.map((extent) => extent.right - extent.left)) * 1.08) * 10) / 10;
      titleMeasured = true;
      console.info(
        `[exactCopy] タイトルを画面から測った: ${found.map((extent, i) => `${i + 1}行目 縦${extent.top.toFixed(1)}〜${extent.bottom.toFixed(1)}%・横${extent.left.toFixed(1)}〜${extent.right.toFixed(1)}%`).join(" / ")} → 字の高さ${refined.title.charHeightPercent}%・中心(${refined.title.xPercent},${refined.title.yPercent})・幅${refined.title.maxWidthPercent}%`
      );
    } else {
      console.info(`[exactCopy] タイトルの行を画面から測れなかった: ${extents.map((extent) => (extent ? `${extent.top.toFixed(1)}〜${extent.bottom.toFixed(1)}%` : "なし")).join(" / ")}`);
    }
  }
  // 帯の上下は、画面の左右の端(文字の無い所)で、帯と同じ色の行が続く所から測る
  if (band && !stableTitle?.box && titlePixels && titlePixelsOk) {
    const extent = measureBandExtent(titlePixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, band, refined.title.yPercent);
    if (extent) {
      console.info(`[exactCopy] タイトルの帯の上下: AIの答え${band.topPercent}〜${band.topPercent + band.heightPercent}% → 画面から${extent.topPercent}〜${Math.round((extent.topPercent + extent.heightPercent) * 10) / 10}%`);
      band.topPercent = extent.topPercent;
      band.heightPercent = extent.heightPercent;
    }
  }
  // タイトルの縦の位置: 文字の色の画素が並ぶ行から測る(AIの答えは2〜3%ずれていた。こんな歯になりたいランキングで、手本は約11.7%なのに14%)
  if (!titleMeasured && titleLook && titlePixels && titlePixelsOk) {
    const range = band ? { from: band.topPercent, to: band.topPercent + band.heightPercent } : { from: refined.title.yPercent - 10, to: refined.title.yPercent + 10 };
    const measured = measureTitleCenter(titlePixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, titleLook.color, range);
    // 2行目の色が1行目と違う時は、測れたのは1行目だけなので、行の間隔の半分(行の数に合わせて)を足して全体の真ん中にする
    const lines = refined.title.lines;
    const sameColor = lines.every((line) => distance(hexToRgb(line.color), hexToRgb(titleLook.color)) <= 50);
    const step = (lineStepPercent(fontPx(refined.title.charHeightPercent, 28, 120)) * (lines.length - 1)) / 2;
    // K-12: 行ごとに大きさが違う時(1行目は小さい問いかけ・2〜3行目は大きいテーマ)は、1行目と最後の行の、画面に合わせた箱の
    // 縦の位置から、全体の真ん中を出す(描く側と同じく、行の高さは字の大きさ×行の倍で数える)
    const scaled = lines.some((line) => line.sizeScale && Math.abs(line.sizeScale - 1) > 0.1);
    const fromBoxes = (() => {
      if (!scaled || lines.length < 2) return null;
      const base = fontPx(refined.title.charHeightPercent, 28, 120);
      const firstStep = lineStepPercent(base * (lines[0].sizeScale ?? 1));
      const lastStep = lineStepPercent(base * (lines[lines.length - 1].sizeScale ?? 1));
      const top = lines[0].box.yPercent - firstStep / 2;
      const bottom = lines[lines.length - 1].box.yPercent + lastStep / 2;
      return bottom > top ? Math.round(((top + bottom) / 2) * 10) / 10 : null;
    })();
    const center = fromBoxes ?? (measured === null ? null : sameColor ? measured : Math.round((measured + step) * 10) / 10);
    if (center !== null) {
      console.info(`[exactCopy] タイトルの縦の位置: AIの答え${refined.title.yPercent}% → 画面から${center}%`);
      refined.title.yPercent = center;
    }
  }
  if (band && titleLook && !stableTitle?.box) {
    const pixels = titlePixels;
    if (pixels && titlePixelsOk) {
      const textColors = refined.title.lines.flatMap((line) => [line.color, line.strokeColor].filter((value): value is string => Boolean(value)));
      const measuredBand = measureBandByBackground(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, band) ?? measureBand(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, band, textColors);
      if (measuredBand) {
        (band as typeof band & { opacity?: number }).opacity = measuredBand.opacity;
        band.color = measuredBand.color;
        console.info(`[exactCopy] タイトルの帯: 色${measuredBand.color}・透けない度合い${measuredBand.opacity}`);
      }
    }
  }
  return refined;
};

/**
 * 縦書きのタイトル: 1行(1列)ごとに、字の横の中心・上端・大きさを、手本の冒頭の画素から測って refined.title.columns に入れる。
 * タイトルが途中で消える手本では、消えた秒も入れる。字の画素 = 字の色に近く、左右どちらかのすぐ近くに暗い縁か光がある画素。
 */
const measureVerticalTitle = async (refined: ExtractedTemplate, raw: ExtractedTemplate, file: StyleReferenceFile, duration: number) => {
  if (!raw.title.vertical || file.kind !== "video") return;
  const width = SAMPLE_WIDTH;
  const height = SAMPLE_HEIGHT;
  const shown = Math.max(0.5, Math.min(...raw.title.lines.map((line) => line.seconds)));
  const inkAt = async (seconds: number) => {
    const frame = await rgbFrameAt(file, Math.max(0, seconds), width, height).catch(() => null);
    if (!frame || frame.length < width * height * 3) return null;
    const at = (x: number, y: number): Rgb => {
      const i = (y * width + x) * 3;
      return [frame[i], frame[i + 1], frame[i + 2]];
    };
    const light = (rgb: Rgb) => 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
    const ink = new Uint8Array(width * height);
    for (let y = 1; y < height - 1; y++)
      for (let x = 10; x < width - 10; x++) {
        if (light(at(x, y)) < 215) continue;
        for (let d = 2; d <= 8 && !ink[y * width + x]; d++) if (light(at(x - d, y)) < 110 || light(at(x + d, y)) < 110) ink[y * width + x] = 1;
      }
    return ink;
  };
  // 何枚かの場面で、ずっと字である画素だけを残す(背景の白い物・動く物を外す)
  const inks = (await Promise.all([shown, shown + 0.4, shown + 0.8, shown + 1.2].map(inkAt))).flatMap((ink) => (ink ? [ink] : []));
  if (inks.length < 3) return;
  const steady = inks[0].map((value, i) => (inks.every((ink) => ink[i]) && value ? 1 : 0));
  const columns = raw.title.lines.map((line) => {
    const cx = (line.box.xPercent / 100) * width;
    const x0 = Math.max(0, Math.round(cx - width * 0.07));
    const x1 = Math.min(width, Math.round(cx + width * 0.07));
    const y0 = Math.max(0, Math.round(((line.box.yPercent - line.box.heightPercent / 2 - 3) / 100) * height));
    const y1 = Math.min(height, Math.round(((line.box.yPercent + line.box.heightPercent / 2 + 3) / 100) * height));
    const xs: number[] = [];
    const ys: number[] = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (steady[y * width + x]) (xs.push(x), ys.push(y));
    const aiWidth = (line.box.widthPercent / 100) * 1080;
    if (xs.length < 60) return { xPercent: line.box.xPercent, topPercent: Math.max(3, line.box.yPercent - line.box.heightPercent / 2), fontSizePx: Math.round(clamp(aiWidth * 0.8, 40, 150)), n: xs.length };
    const sortedX = [...xs].sort((a, b) => a - b);
    const sortedY = [...ys].sort((a, b) => a - b);
    const pick = (list: number[], share: number) => list[Math.min(list.length - 1, Math.floor(list.length * share))];
    const left = pick(sortedX, 0.02);
    const right = pick(sortedX, 0.98);
    return {
      xPercent: Math.round(((left + right) / 2 / width) * 1000) / 10,
      topPercent: Math.round((pick(sortedY, 0.01) / height) * 1000) / 10,
      fontSizePx: Math.round(clamp(((right - left) / width) * 1080 * 1.08, 40, 170)),
      n: xs.length,
    };
  });
  refined.title.columns = columns.map(({ xPercent, topPercent, fontSizePx }) => ({ xPercent, topPercent, fontSizePx }));
  // タイトルが消えた秒: 字の画素の6割より多くが字でなくなった秒(0.25秒ごと)
  const marks: number[] = [];
  steady.forEach((value, i) => {
    const xPercent = ((i % width) / width) * 100;
    if (value && columns.some((column) => Math.abs(column.xPercent - xPercent) < 6)) marks.push(i);
  });
  for (let t = shown + 1.5; marks.length >= 60 && t < duration - 0.5; t += 0.25) {
    const ink = await inkAt(t);
    if (ink && marks.filter((i) => ink[i]).length < marks.length * 0.4) {
      if (t < duration * 0.6) refined.title.seconds = Math.round(t * 100) / 100;
      break;
    }
  }
  console.info(`[exactCopy] 縦書きのタイトル: ${columns.map((c, i) => `${i + 1}列目 横${c.xPercent}%・上端${c.topPercent}%・字${c.fontSizePx}px(画素${c.n})`).join(" / ")}・消えた秒 ${refined.title.seconds ?? "なし(最後まで)"}`);
};

/**
 * 板の上の字幕: 板の色が横に続く範囲と、縦に続く範囲を画素から測る。
 * AIが「帯なし」と答えた時も、縁の無い字なら、字のまわりの色が板になっていないかを画素で確かめる
 * (看護師の白い箱の黒い字は、読むたびに「白い帯」と「帯なし」に分かれた。2026-12-13)。
 * 帯なしと答えた時は、違う秒の2場面以上で同じ範囲に測れた物だけを板とする(背景の白い壁を板と取り違えないため)。
 */
export const measureCaptionPlate = async (refined: ExtractedTemplate, file: StyleReferenceFile) => {
  const { look } = refined.caption;
  if (look.strokeColor || file.kind !== "video" || refined.caption.vertical) return;
  const pixelsAt = async (seconds: number) => {
    const frame = await rgbFrameAt(file, seconds, SAMPLE_WIDTH, SAMPLE_HEIGHT).catch(() => null);
    return frame && frame.length >= SAMPLE_WIDTH * SAMPLE_HEIGHT * 3 ? new Uint8Array(frame.buffer, frame.byteOffset, SAMPLE_WIDTH * SAMPLE_HEIGHT * 3) : null;
  };
  const seen = normalCaptionSecondsByFile.get(runKey(file.absolutePath)) ?? [];
  const duration = await durationOf(file.absolutePath).catch(() => 0);
  const spread =
    seen.length >= 4
      ? seen.filter((_, i) => i % Math.max(1, Math.floor(seen.length / 8)) === 0)
      : Array.from({ length: 8 }, (_, i) => Math.round(duration * (0.08 + i * 0.09) * 10) / 10);
  const found: { plate: NonNullable<ReturnType<typeof plateAround>>; color: string }[] = [];
  for (const seconds of [look.seconds, ...spread]) {
    const pixels = await pixelsAt(seconds);
    if (!pixels) continue;
    const colors = look.bandColor
      ? [look.bandColor]
      : dominantColors(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, look.box, 0.2)
          .filter((rgb) => distance(rgb, hexToRgb(look.color)) > 150)
          .slice(0, 2)
          .map(rgbToHex);
    for (const color of colors) {
      const plate = plateAround(pixels, SAMPLE_WIDTH, SAMPLE_HEIGHT, look.box, color);
      if (plate) found.push({ plate, color });
    }
  }
  const close = (a: (typeof found)[number], b: (typeof found)[number]) =>
    Math.abs(a.plate.leftPercent - b.plate.leftPercent) <= 2 && Math.abs(a.plate.rightPercent - b.plate.rightPercent) <= 2 && distance(hexToRgb(a.color), hexToRgb(b.color)) <= 40;
  const best = found.map((item) => ({ ...item, count: found.filter((other) => close(item, other)).length })).sort((a, b) => b.count - a.count)[0];
  if (!best) return;
  // 高さは、同じ板の場面の真ん中の値(字や札に隠れて短く測れる場面がある)
  const alike = found.filter((item) => close(item, best)).sort((a, b) => a.plate.heightPercent - b.plate.heightPercent);
  best.plate = alike[alike.length >> 1].plate;
  if (!look.bandColor) {
    // 左右の端が画面の中にある板だけ(画面の端まで続く物は背景)
    if (best.count < 2 || best.plate.leftPercent < 2 || best.plate.rightPercent > 98) return;
    look.bandColor = best.color;
  }
  refined.caption.plate = best.plate;
  console.info(`[exactCopy] 字幕の板: 横${best.plate.leftPercent}〜${best.plate.rightPercent}%・上端${best.plate.topPercent}%・高さ${best.plate.heightPercent}%(色${look.bandColor}・${best.count}場面)`);
};

/** 字の箱の辺りで、板の色の画素が横幅の2割以上続く行を縦にたどり、板の上下左右を返す。板が無ければ null。 */
export const plateAround = (
  pixels: Uint8Array,
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  color: string
): { topPercent: number; heightPercent: number; leftPercent: number; rightPercent: number } | null => {
  const target = hexToRgb(color);
  const isPlate = (x: number, y: number) => {
    const i = (y * width + x) * 3;
    return distance([pixels[i], pixels[i + 1], pixels[i + 2]], target) <= 40;
  };
  /** 行の中で、板の色が続く一番長い所(字で切れる所は、字の幅ほどの空きまでつなぐ)。 */
  const span = (y: number) => {
    let best = { left: 0, right: -1 };
    let left = -1;
    let last = -1;
    for (let x = 0; x <= width; x++) {
      const on = x < width && isPlate(x, y);
      if (on) {
        if (left < 0 || x - last > width * 0.2) left = x;
        last = x;
        if (last - left > best.right - best.left) best = { left, right: last };
      }
    }
    return best;
  };
  const cy = Math.round((box.yPercent / 100) * height);
  const reach = Math.round(((box.heightPercent / 2 + 2) / 100) * height);
  const rows: { y: number; left: number; right: number }[] = [];
  for (let y = Math.max(0, cy - reach); y < Math.min(height, cy + reach); y++) {
    const s = span(y);
    if (s.right - s.left >= width * 0.2) rows.push({ y, ...s });
  }
  if (rows.length < height * 0.02) return null;
  const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];
  const left = middle(rows.map((row) => row.left));
  const right = middle(rows.map((row) => row.right));
  const same = (y: number) => {
    const s = span(y);
    return Math.abs(s.left - left) <= width * 0.03 && Math.abs(s.right - right) <= width * 0.03;
  };
  const start = rows.map((row) => row.y).filter(same);
  if (start.length === 0) return null;
  let top = start.reduce((a, b) => (Math.abs(b - cy) < Math.abs(a - cy) ? b : a));
  let bottom = top;
  // 上下へたどる時は、板の左右の間に板の色が4割以上ある行を板とする(字や、板の角に重なった札で、片方の端が切れることがある)。1行だけの抜けは飛ばす
  const touches = (y: number) => {
    let n = 0;
    for (let x = left; x <= right; x++) if (isPlate(x, y)) n++;
    return n >= (right - left + 1) * 0.4;
  };
  while (top > 1 && (touches(top - 1) || touches(top - 2))) top--;
  while (bottom < height - 2 && (touches(bottom + 1) || touches(bottom + 2))) bottom++;
  const round1 = (value: number) => Math.round(value * 10) / 10;
  const heightPercent = round1(((bottom - top + 1) / height) * 100);
  if (heightPercent < 2 || heightPercent > 30) return null;
  return { topPercent: round1((top / height) * 100), heightPercent, leftPercent: round1((left / width) * 100), rightPercent: round1(((right + 1) / width) * 100) };
};

/**
 * 2枚のカードの、中の色と名前の字の色。中の色は、カードの外側のふちのすぐ外(背景)とすぐ内(色の付いた板ごしの背景)を、
 * 高さごと・場面ごとに並べて出す(内 = 透けない度合い × 板の色 + (1 − 透けない度合い) × 外)。
 * 2枚の色が違う時だけ返す(白いカードなど、同じ色の時は今までの測り方のまま null)。
 */
export const measureCardColors = (
  shots: Uint8Array[],
  width: number,
  height: number,
  compare: { yPercent: number; heightPercent: number; leftPercent: number; rightPercent: number; gapPercent: number; name: { fromBottomPercent: number; charHeightPercent: number } }
): { fill?: { color: string; opacity: number }; nameColor?: string }[] | null => {
  if (shots.length === 0) return null;
  const cardWidth = (compare.rightPercent - compare.leftPercent - compare.gapPercent) / 2;
  const top = compare.yPercent - compare.heightPercent / 2;
  const bottom = compare.yPercent + compare.heightPercent / 2;
  const at = (pixels: Uint8Array, xPercent: number, yPercent: number): Rgb => {
    const x = Math.max(0, Math.min(width - 1, Math.round((xPercent / 100) * width)));
    const y = Math.max(0, Math.min(height - 1, Math.round((yPercent / 100) * height)));
    const i = (y * width + x) * 3;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  };
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const nameY = bottom - compare.name.fromBottomPercent;
  const cards = [0, 1].map((k) => {
    const left = compare.leftPercent + k * (cardWidth + compare.gapPercent);
    const edge = k === 0 ? left : left + cardWidth;
    const side = k === 0 ? -1 : 1;
    const pairs: { out: Rgb; inside: Rgb }[] = [];
    for (const pixels of shots)
      for (let y = top + compare.heightPercent * 0.15; y < bottom - compare.heightPercent * 0.1; y += 0.5)
        pairs.push({ out: at(pixels, edge + side * 1.8, y), inside: at(pixels, edge - side * 2, y) });
    const xs = pairs.flatMap((p) => p.out.map((v, c) => v - mean(pairs.map((q) => q.out[c]))));
    const ys = pairs.flatMap((p) => p.inside.map((v, c) => v - mean(pairs.map((q) => q.inside[c]))));
    const variance = mean(xs.map((v) => v * v));
    const slope = variance > 60 ? mean(xs.map((v, i) => v * ys[i])) / variance : 0.5;
    const opacity = Math.round(Math.max(0.2, Math.min(1, 1 - slope)) * 100) / 100;
    const color = ([0, 1, 2] as const).map((c) => Math.max(0, Math.min(255, (mean(pairs.map((p) => p.inside[c])) - (1 - opacity) * mean(pairs.map((p) => p.out[c]))) / opacity))) as Rgb;
    // 名前の字の色: 名前の高さの帯で、色の付いた画素の一番多い色
    const box = { xPercent: left + cardWidth / 2, yPercent: nameY, widthPercent: cardWidth * 0.8, heightPercent: compare.name.charHeightPercent * 1.2 };
    const vivid = shots
      .flatMap((pixels) => dominantColors(pixels, width, height, box, 0.06))
      .filter((rgb) => Math.max(...rgb) - Math.min(...rgb) > 110);
    const counted = vivid.map((rgb) => ({ rgb, n: vivid.filter((other) => distance(rgb, other) < 50).length })).sort((a, b) => b.n - a.n)[0];
    return { fill: { color: rgbToHex(color), opacity }, nameColor: counted && counted.n >= shots.length / 2 ? rgbToHex(counted.rgb) : undefined, rgb: color };
  });
  if (distance(cards[0].rgb, cards[1].rgb) < 70) return null;
  return cards.map(({ fill, nameColor }) => ({ fill, ...(nameColor ? { nameColor } : {}) }));
};

/** 中が透けたカード2枚の左右の端・すき間・上下を、縁の線(ずっと出ている、縁の色の縦の線と横の線)から測る。測れなければ null。 */
export const measureCardBorders = (
  shots: Uint8Array[],
  width: number,
  height: number,
  compare: { yPercent: number; heightPercent: number; leftPercent: number; rightPercent: number; gapPercent: number },
  border: string
): { left: number; right: number; gap: number; top: number; bottom: number } | null => {
  if (shots.length < 4) return null;
  const target = hexToRgb(border);
  const on = (x: number, y: number) => {
    const i = (y * width + x) * 3;
    return shots.filter((p) => distance([p[i], p[i + 1], p[i + 2]], target) <= 70).length >= shots.length * 0.6;
  };
  /** center(%)の前後 reach% の中で、線の画素の割合が一番高い所(%)。6割に届かなければ null。 */
  const lineAt = (size: number, center: number, reach: number, from: number, to: number, hit: (at: number, along: number) => boolean) => {
    let best: { at: number; share: number } | null = null;
    for (let at = Math.max(0, Math.floor(((center - reach) / 100) * size)); at <= Math.min(size - 1, ((center + reach) / 100) * size); at++) {
      let n = 0;
      let total = 0;
      for (let along = Math.floor(from); along < to; along += 2) {
        total++;
        if (hit(at, along)) n++;
      }
      const share = n / Math.max(1, total);
      if (share >= 0.6 && (!best || share > best.share)) best = { at, share };
    }
    return best ? (best.at / size) * 100 : null;
  };
  const top = compare.yPercent - compare.heightPercent / 2;
  const bottom = compare.yPercent + compare.heightPercent / 2;
  const y0 = ((top + compare.heightPercent * 0.25) / 100) * height;
  const y1 = ((bottom - compare.heightPercent * 0.15) / 100) * height;
  const column = (center: number, reach: number) => lineAt(width, center, reach, y0, y1, (x, y) => on(x, y));
  const middle = (compare.leftPercent + compare.rightPercent) / 2;
  const left = column(compare.leftPercent, 6);
  const right = column(compare.rightPercent, 6);
  const innerLeft = column(middle - 2.7, 2.6);
  const innerRight = column(middle + 2.7, 2.6);
  if (left === null || right === null || innerLeft === null || innerRight === null) return null;
  const row = (center: number) => lineAt(height, center, 5, ((left + 4) / 100) * width, ((innerLeft - 4) / 100) * width, (y, x) => on(x, y));
  const topLine = row(top);
  const bottomLine = row(bottom);
  if (topLine === null || bottomLine === null || bottomLine - topLine < 10) return null;
  const round1 = (value: number) => Math.round(value * 10) / 10;
  return { left: round1(left), right: round1(right), gap: round1(innerRight - innerLeft), top: round1(topLine), bottom: round1(bottomLine) };
};

/**
 * 比べるカード(白い箱2つ)の左右の端・すき間・上下を、箱の色(白)の画素が多い列と行から測る。
 * AIの見積もりでは、正解の日韓でカードの左右が4%ずつ狭かった(手本8〜92%に対し12〜88%)。測れなければ null。
 */
export const measureCompareCards = (
  pixels: Uint8Array,
  width: number,
  height: number,
  band: { top: number; bottom: number },
  fillColor: string
): { left: number; right: number; gap: number; top: number; bottom: number } | null => {
  const fill = hexToRgb(fillColor);
  const near = (x: number, y: number) => {
    const i = (y * width + x) * 3;
    return distance([pixels[i], pixels[i + 1], pixels[i + 2]], fill) < 45;
  };
  const y0 = Math.max(0, Math.round((band.top / 100) * height));
  const y1 = Math.min(height, Math.round((band.bottom / 100) * height));
  if (y1 - y0 < 10) return null;
  const groups = (flags: boolean[], maxGap: number, offset: number) => {
    const list: [number, number][] = [];
    flags.forEach((on, k) => {
      if (!on) return;
      const last = list[list.length - 1];
      if (last && k + offset - last[1] <= maxGap) last[1] = k + offset;
      else list.push([k + offset, k + offset]);
    });
    return list;
  };
  const columns = Array.from({ length: width }, (_, x) => {
    let n = 0;
    for (let y = y0; y < y1; y++) if (near(x, y)) n++;
    return n / (y1 - y0) > 0.4;
  });
  const cards = groups(columns, Math.round(width * 0.02), 0)
    .filter(([a, b]) => b - a >= width * 0.15)
    .sort((a, b) => b[1] - b[0] - (a[1] - a[0]))
    .slice(0, 2)
    .sort((a, b) => a[0] - b[0]);
  if (cards.length < 2) return null;
  const top0 = Math.max(0, y0 - Math.round(height * 0.08));
  const bottom0 = Math.min(height, y1 + Math.round(height * 0.08));
  const rows = Array.from({ length: bottom0 - top0 }, (_, k) => {
    const y = top0 + k;
    let n = 0;
    let total = 0;
    for (const [a, b] of cards)
      for (let x = a; x <= b; x++) {
        total++;
        if (near(x, y)) n++;
      }
    return n / total > 0.4;
  });
  const center = Math.round(((band.top + band.bottom) / 200) * height);
  const span = groups(rows, Math.round(height * 0.015), top0).find(([a, b]) => a <= center && b >= center);
  if (!span) return null;
  const toX = (value: number) => Math.round((value / width) * 1000) / 10;
  const toY = (value: number) => Math.round((value / height) * 1000) / 10;
  return { left: toX(cards[0][0]), right: toX(cards[1][1] + 1), gap: toX(cards[1][0] - cards[0][1] - 1), top: toY(span[0]), bottom: toY(span[1] + 1) };
};

/**
 * 選ばれた方の丸の太さ・大きさ・高さを、丸の色の画素が一番多い場面とカードから測る。太さは横1080pxでのpx。
 * AIの見積もりの太さ(20px)では、正解の日韓の丸(約1.6倍の太さ)より細かった。測れなければ null。
 */
export const measureMarker = (
  frames: Uint8Array[],
  width: number,
  height: number,
  cards: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number }[],
  color: string
): { strokeWidthPx: number; diameterRatio: number; centerFromTopRatio: number } | null => {
  const target = hexToRgb(color);
  let best: { count: number; minX: number; maxX: number; minY: number; maxY: number; card: (typeof cards)[number]; pixels: Uint8Array } | null = null;
  for (const pixels of frames)
    for (const card of cards) {
      const x0 = Math.max(0, Math.round(((card.xPercent - card.widthPercent * 0.6) / 100) * width));
      const x1 = Math.min(width, Math.round(((card.xPercent + card.widthPercent * 0.6) / 100) * width));
      const y0 = Math.max(0, Math.round(((card.yPercent - card.heightPercent * 0.6) / 100) * height));
      const y1 = Math.min(height, Math.round(((card.yPercent + card.heightPercent * 0.6) / 100) * height));
      let count = 0;
      let minX = width;
      let maxX = 0;
      let minY = height;
      let maxY = 0;
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = (y * width + x) * 3;
          if (distance([pixels[i], pixels[i + 1], pixels[i + 2]], target) >= 90) continue;
          count++;
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      if (count > (best?.count ?? 0)) best = { count, minX, maxX, minY, maxY, card, pixels };
    }
  if (!best) return null;
  const diameter = best.maxX - best.minX + 1;
  const tall = best.maxY - best.minY + 1;
  // 丸として形がおかしい(縦横の比が大きく違う・小さすぎる)時は測らない
  if (diameter < width * 0.08 || Math.abs(tall * (width / height) * (height / width) - diameter) > diameter * 0.35) return null;
  // 線の太さ: 丸の中心を通る縦と横の線で、上下左右の端から内側へ丸の色が続く長さ(真ん中の値)。
  // 面積から出すと、カードの絵の赤(日の丸など)まで数えて太くなった
  const centerX = Math.round((best.minX + best.maxX) / 2);
  const centerY = Math.round((best.minY + best.maxY) / 2);
  const isMark = (x: number, y: number) => {
    const i = (y * width + x) * 3;
    return distance([best!.pixels[i], best!.pixels[i + 1], best!.pixels[i + 2]], target) < 90;
  };
  const runFrom = (x: number, y: number, dx: number, dy: number) => {
    let n = 0;
    while (n < diameter / 2 && isMark(x + dx * n, y + dy * n)) n++;
    return n;
  };
  const runs = [runFrom(best.minX, centerY, 1, 0), runFrom(best.maxX, centerY, -1, 0), runFrom(centerX, best.minY, 0, 1), runFrom(centerX, best.maxY, 0, -1)]
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  if (runs.length < 2) return null;
  const thickness = (runs[Math.floor((runs.length - 1) / 2)] + runs[Math.ceil((runs.length - 1) / 2)]) / 2;
  if (thickness < 1 || thickness > diameter * 0.3) return null;
  const cardTop = ((best.card.yPercent - best.card.heightPercent / 2) / 100) * height;
  const cardHeight = (best.card.heightPercent / 100) * height;
  const cardWidth = (best.card.widthPercent / 100) * width;
  return {
    strokeWidthPx: Math.round(thickness * (1080 / width) * 10) / 10,
    diameterRatio: Math.round((diameter / cardWidth) * 100) / 100,
    centerFromTopRatio: Math.round((((best.minY + best.maxY) / 2 - cardTop) / cardHeight) * 100) / 100,
  };
};

/**
 * 大きく出した項目の名前(帯)が出ている長さを、0.5秒ごとの場面で測り、続いた長さの真ん中の値(秒)を返す。
 * 手本ごとに違う(ランキングの正解は次の項目まで5〜20秒残し、こんな歯ランキングは数秒で消える)ので、AIの見積もり(2.5秒)は使わない。
 */
export const measureShownSeconds = (
  frames: { seconds: number; pixels: Uint8Array }[],
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number },
  bandColor: string,
  textColor: string
): number | null => {
  const band = hexToRgb(bandColor);
  const ink = hexToRgb(textColor);
  const y0 = Math.max(0, Math.round(((box.yPercent - 1) / 100) * height));
  const y1 = Math.min(height, Math.round(((box.yPercent + 1) / 100) * height) + 1);
  // 名前の帯は細いので、真ん中の狭い所(箱の幅の1/10ずつ)だけを見る。帯の色か字の色が大半で、帯の色が少しはある時に「出ている」
  const x0 = Math.max(0, Math.round(((box.xPercent - box.widthPercent / 10) / 100) * width));
  const x1 = Math.min(width, Math.round(((box.xPercent + box.widthPercent / 10) / 100) * width) + 1);
  if (y1 <= y0 || x1 <= x0) return null;
  const shown = frames.map(({ pixels }) => {
    let bandCount = 0;
    let inkCount = 0;
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = (y * width + x) * 3;
        const rgb: Rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
        if (distance(rgb, band) < 60) bandCount++;
        else if (distance(rgb, ink) < 90) inkCount++;
      }
    // 字はにじんで中間の色が多いので、帯の色が1/4以上と、字の色が少しある時に「出ている」
    const total = (y1 - y0) * (x1 - x0);
    return bandCount / total > 0.25 && inkCount / total > 0.05;
  });
  const runs: number[] = [];
  let from = -1;
  shown.forEach((on, k) => {
    if (on && from < 0) from = k;
    if ((!on || k === shown.length - 1) && from >= 0) {
      const last = on ? k : k - 1;
      const length = frames[last].seconds - frames[from].seconds + 0.5;
      if (length >= 1) runs.push(length);
      from = -1;
    }
  });
  if (runs.length === 0) return null;
  runs.sort((a, b) => a - b);
  return Math.round(runs[Math.floor(runs.length / 2)] * 10) / 10;
};

/**
 * ふつうの字幕の中で一部の言葉だけ色を変えている時(accentWords)の、その色を手本の画面で測る(内藤さん11/30①)。
 * 字幕が出ている場面(字幕の字の色の画素が箱の0.5%以上)だけを見て、字幕の縁の色のすぐ内側にある、字幕の字の色でも
 * 縁の色でもない色みのはっきりした画素を数え、一番多い色を取る(字幕が出ていない場面の強調テロップの赤などは数えない)。
 * share = その画素 ÷ 字幕の字の色の画素。見つからなければ color は null。
 * 日韓の正解は「20〜30万円」「保証期間が5年」が赤なのに、AIが #FF6699(ピンク)・#FF0000 と答える度に違い、ピンクの言葉が出ていた。
 */
export const measureAccentWords = (
  shots: Uint8Array[],
  width: number,
  height: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  textHex: string,
  strokeHex: string
): { share: number; color: string | null } => {
  const text = hexToRgb(textHex);
  const stroke = hexToRgb(strokeHex);
  const x0 = Math.max(3, Math.floor(((box.xPercent - box.widthPercent / 2) / 100) * width));
  const x1 = Math.min(width - 3, Math.ceil(((box.xPercent + box.widthPercent / 2) / 100) * width));
  const y0 = Math.max(3, Math.floor(((box.yPercent - box.heightPercent / 2) / 100) * height));
  const y1 = Math.min(height - 3, Math.ceil(((box.yPercent + box.heightPercent / 2) / 100) * height));
  const area = Math.max(1, (x1 - x0) * (y1 - y0));
  let textCount = 0;
  let accentCount = 0;
  const buckets = new Map<string, { sum: Rgb; count: number }>();
  const at = (pixels: Uint8Array, x: number, y: number): Rgb => {
    const i = (y * width + x) * 3;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  };
  for (const pixels of shots) {
    let frameText = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (distance(at(pixels, x, y), text) < 60) frameText++;
    if (frameText < area * 0.005) continue;
    textCount += frameText;
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const rgb = at(pixels, x, y);
        if (Math.max(...rgb) - Math.min(...rgb) < 80 || distance(rgb, text) < 120 || distance(rgb, stroke) < 80) continue;
        let nearStroke = false;
        for (let dy = -3; dy <= 3 && !nearStroke; dy++) for (let dx = -3; dx <= 3 && !nearStroke; dx++) if (distance(at(pixels, x + dx, y + dy), stroke) < 50) nearStroke = true;
        if (!nearStroke) continue;
        accentCount++;
        const key = rgb.map((v) => Math.round(v / 24)).join(",");
        const bucket = buckets.get(key) ?? { sum: [0, 0, 0], count: 0 };
        rgb.forEach((v, k) => (bucket.sum[k] += v));
        bucket.count++;
        buckets.set(key, bucket);
      }
  }
  const top = [...buckets.values()].sort((a, b) => b.count - a.count)[0];
  return {
    share: Math.round((accentCount / Math.max(1, textCount)) * 1000) / 1000,
    color: top ? rgbToHex(top.sum.map((v) => v / top.count) as Rgb) : null,
  };
};

/**
 * 大きく出した写真を出している長さを、項目ごとに、出た順に測る(0.5秒ごとの場面)。
 * 項目の始まり = 名前の所が急に変わり(前の場面との差が40より大きい)、そのあと落ち着いている場面。
 * 写真を出している長さ = 始まりから、写真の所が急に変わる(差が40より大きい)場面まで(始まりの1秒後から探す)。
 * 名前が次の項目まで残るか = 名前の所が次に変わるのが、次の項目の始まりと同じ(0.5秒以内)項目が多いか。
 * ランキングの正解は、写真を出す長さが項目ごとに約1・18・3.5・6・2・6秒と違い、名前は次の項目まで残っていた。
 * 項目が2つ未満しか見つからなければ null。
 */
export const measurePopupItems = (
  frames: { seconds: number; pixels: Uint8Array }[],
  width: number,
  height: number,
  popup: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number },
  nameYPercent: number,
  bandColor: string
): { itemSeconds: number[]; startSeconds: number[]; nameUntilNext: boolean } | null => {
  const region = (x0p: number, x1p: number, y0p: number, y1p: number) => ({
    x0: Math.max(0, Math.round((x0p / 100) * width)),
    x1: Math.min(width, Math.round((x1p / 100) * width)),
    y0: Math.max(0, Math.round((y0p / 100) * height)),
    y1: Math.min(height, Math.round((y1p / 100) * height)),
  });
  const photo = region(popup.xPercent - popup.widthPercent * 0.45, popup.xPercent + popup.widthPercent * 0.45, popup.yPercent - popup.heightPercent * 0.45, popup.yPercent + popup.heightPercent * 0.45);
  // 名前の所は、短い名前(「開咬」の2文字)でも帯の中に収まるよう、真ん中の狭い所(箱の幅の1/10ずつ)だけを見る
  // (広く見ると、帯の横で動く人を名前の変わり目と取り違えた)
  // 帯の高さはAIの答え(ずれる)に頼らず、答えの上下4%の中で、帯の色が多くの場面に出ている行から決める
  const band = hexToRgb(bandColor);
  const columns = region(popup.xPercent - popup.widthPercent / 10, popup.xPercent + popup.widthPercent / 10, 0, 100);
  const bandShare = (pixels: Uint8Array, y0: number, y1: number) => {
    let hit = 0;
    let n = 0;
    for (let y = y0; y < y1; y++)
      for (let x = columns.x0; x < columns.x1; x++) {
        const i = (y * width + x) * 3;
        if (distance([pixels[i], pixels[i + 1], pixels[i + 2]], band) < 60) hit++;
        n++;
      }
    return n ? hit / n : 0;
  };
  const search = region(0, 100, nameYPercent - 4, nameYPercent + 4);
  const rowCounts: { y: number; count: number }[] = [];
  for (let y = search.y0; y < search.y1; y++) rowCounts.push({ y, count: frames.filter((f) => bandShare(f.pixels, y, y + 1) >= 0.2).length });
  const most = Math.max(0, ...rowCounts.map((row) => row.count));
  const bandRows = rowCounts.filter((row) => most > 0 && row.count >= most * 0.6).map((row) => row.y);
  if (bandRows.length === 0) return null;
  const name = { x0: columns.x0, x1: columns.x1, y0: Math.min(...bandRows), y1: Math.max(...bandRows) + 1 };
  if (photo.x1 <= photo.x0 || photo.y1 <= photo.y0 || name.x1 <= name.x0) return null;
  const bandShown = frames.map((f) => bandShare(f.pixels, name.y0, name.y1) >= 0.2);
  const diff = (a: Uint8Array, b: Uint8Array, r: typeof photo) => {
    let sum = 0;
    let n = 0;
    for (let y = r.y0; y < r.y1; y++)
      for (let x = r.x0; x < r.x1; x++) {
        const i = (y * width + x) * 3;
        sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
        n++;
      }
    return n ? sum / n : 0;
  };
  const count = frames.length;
  const nameDiff = frames.map((f, k) => (k === 0 ? 0 : diff(f.pixels, frames[k - 1].pixels, name)));
  const photoDiff = frames.map((f, k) => (k === 0 ? 0 : diff(f.pixels, frames[k - 1].pixels, photo)));
  const starts: number[] = [];
  for (let k = 1; k + 2 < count; k++)
    // 名前は2段階で出たり、出た直後に少し揺れたりする(ランキングの正解の八重歯は 2秒・2.5秒と2回変わり、3.5秒に少し揺れた)ので、
    // 直後の場面が落ち着いていて、その後3つの場面の真ん中の値も落ち着いていれば始まりとする
    if (nameDiff[k] > 40 && bandShown[k + 1] && nameDiff[k + 1] < 15 && [nameDiff[k + 1], nameDiff[k + 2], nameDiff[k + 3] ?? 0].sort((a, b) => a - b)[1] < 15 && (starts.length === 0 || k - starts[starts.length - 1] >= 2))
      starts.push(k);
  if (starts.length < 2) return null;
  const itemSeconds: number[] = [];
  let stays = 0;
  starts.forEach((k, n) => {
    const next = starts[n + 1] ?? count;
    let end = next;
    for (let j = k + 2; j < next; j++) if (photoDiff[j] > 40) { end = j; break; }
    itemSeconds.push(Math.round((frames[Math.min(end, count - 1)].seconds - frames[k].seconds + (end >= count ? 0.5 : 0)) * 10) / 10);
    let nameEnd = next;
    for (let j = k + 2; j < next; j++) if (nameDiff[j] > 40) { nameEnd = j; break; }
    if (n + 1 < starts.length && next - nameEnd <= 1) stays++;
  });
  return { itemSeconds: itemSeconds.map((s) => Math.max(0.5, s)), startSeconds: starts.map((k) => frames[k].seconds), nameUntilNext: stays * 2 > starts.length - 1 };
};

/**
 * ランキングの枠の横の位置と幅を、枠の上の縁の横線から測る(EC-12)。各枠の上の縁の高さ(±0.8%)で、縁の色に近い画素が
 * いちばん長く続く横線を探し、その左右の端の真ん中の値に、角の丸みの分を足して返す。測れなければ null。
 * AIは枠の幅を細めに答えていた(手本は36%くらいなのに28%)。
 */
export const measureFrameSpan = (
  pixels: Uint8Array,
  width: number,
  height: number,
  borderTops: number[],
  borderColor: string,
  cornerRadiusPercent: number
): { xPercent: number; widthPercent: number } | null => {
  const target = hexToRgb(borderColor);
  const lefts: number[] = [];
  const rights: number[] = [];
  for (const topPercent of borderTops) {
    let best: [number, number] = [0, -1];
    for (let dy = -1.5; dy <= 1.5; dy += 0.1) {
      const y = Math.round(((topPercent + dy) / 100) * height);
      if (y < 0 || y >= height) continue;
      let start = -1;
      let previous = -10;
      for (let x = 0; x < width * 0.95; x++) {
        const i = (y * width + x) * 3;
        if (distance([pixels[i], pixels[i + 1], pixels[i + 2]], target) > 60) continue;
        if (x - previous > 2) start = x;
        previous = x;
        if (x - start > best[1] - best[0]) best = [start, x];
      }
    }
    if (best[1] - best[0] > width * 0.1) {
      lefts.push(best[0]);
      rights.push(best[1]);
    }
  }
  if (lefts.length < 2) return null;
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  // 左端が画面の端に着いた線は、縁が画面の端の暗い壁とつながって伸びた物なので、左端には使わない(ランキングの手本で幅が約1.3倍になった)
  const inner = lefts.filter((value) => value > width * 0.01);
  const left = (median(inner.length > 0 ? inner : lefts) / width) * 100 - cornerRadiusPercent;
  const right = (median(rights) / width) * 100 + cornerRadiusPercent;
  return { xPercent: Math.round(((left + right) / 2) * 10) / 10, widthPercent: Math.round((right - left) * 10) / 10 };
};

/** 端の列(文字の無い所)の、行ごとの平均の色。 */
const edgeRowColor = (pixels: Uint8Array, width: number, y: number): Rgb => {
  const sum: Rgb = [0, 0, 0];
  let n = 0;
  for (let x = 0; x < width; x++) {
    if (x > width * 0.08 && x < width * 0.92) continue;
    const i = (y * width + x) * 3;
    sum[0] += pixels[i];
    sum[1] += pixels[i + 1];
    sum[2] += pixels[i + 2];
    n++;
  }
  return [sum[0] / n, sum[1] / n, sum[2] / n];
};

/**
 * タイトルの帯の上下を測る。画面の左右の端の、帯の真ん中の行と色が近い(35以内)行が、上下に続く所。
 * 帯の真ん中は、AIの答えた帯の真ん中とタイトルの縦の位置の間で、端の色がいちばん色付いている行。測れなければ null。
 */
export const measureBandExtent = (
  pixels: Uint8Array,
  width: number,
  height: number,
  band: { topPercent: number; heightPercent: number },
  titleYPercent: number
): { topPercent: number; heightPercent: number } | null => {
  const toRow = (percent: number) => Math.max(0, Math.min(height - 1, Math.round((percent / 100) * height)));
  const saturation = (rgb: Rgb) => Math.max(...rgb) - Math.min(...rgb);
  const from = toRow(Math.min(band.topPercent + band.heightPercent / 2, titleYPercent) - 4);
  const to = toRow(Math.max(band.topPercent + band.heightPercent / 2, titleYPercent) + 4);
  let center = from;
  for (let y = from; y <= to; y++) if (saturation(edgeRowColor(pixels, width, y)) > saturation(edgeRowColor(pixels, width, center))) center = y;
  const target = edgeRowColor(pixels, width, center);
  const near = (y: number) => distance(edgeRowColor(pixels, width, y), target) <= 35;
  let top = center;
  let bottom = center;
  while (top > 0 && near(top - 1)) top--;
  while (bottom < height - 1 && near(bottom + 1)) bottom++;
  const heightPercent = ((bottom - top + 1) / height) * 100;
  if (heightPercent < 2 || heightPercent > 30) return null;
  return { topPercent: Math.round((top / height) * 1000) / 10, heightPercent: Math.round(heightPercent * 10) / 10 };
};

/**
 * タイトルの帯の透け方と本当の色を、帯のすぐ下(帯の無い所)の背景と比べて測る。
 * 透けた帯の色 = 透けない度合い × 帯の色 + (1 − 透けない度合い) × 背景 なので、左右の端の列ごとに
 * 「帯の所の明るさ」と「帯のすぐ下の明るさ」を並べ、その傾き(1 − 透けない度合い)を出す。背景の明るさに差が無い時は null。
 */
export const measureBandByBackground = (
  pixels: Uint8Array,
  width: number,
  height: number,
  band: { topPercent: number; heightPercent: number }
): { color: string; opacity: number } | null => {
  const yIn = Math.round(((band.topPercent + band.heightPercent * 0.15) / 100) * height);
  const yBelow = Math.round(((band.topPercent + band.heightPercent) / 100) * height) + 2;
  if (yBelow >= height) return null;
  const pairs: { inside: Rgb; below: Rgb }[] = [];
  for (let x = 0; x < width; x++) {
    if (x > width * 0.12 && x < width * 0.88) continue;
    const at = (y: number): Rgb => {
      const i = (y * width + x) * 3;
      return [pixels[i], pixels[i + 1], pixels[i + 2]];
    };
    pairs.push({ inside: at(yIn), below: at(yBelow) });
  }
  const lum = (rgb: Rgb) => 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  const xs = pairs.map((pair) => lum(pair.below));
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const mx = mean(xs);
  const varX = mean(xs.map((value) => (value - mx) ** 2));
  if (pairs.length < 10 || Math.sqrt(varX) < 25) return null;
  const ys = pairs.map((pair) => lum(pair.inside));
  const my = mean(ys);
  const slope = mean(xs.map((value, i) => (value - mx) * (ys[i] - my))) / varX;
  const opacity = Math.max(0.3, Math.min(1, 1 - slope));
  if (opacity > 0.95) return { color: rgbToHex([0, 1, 2].map((k) => mean(pairs.map((pair) => pair.inside[k]))) as Rgb), opacity: 1 };
  const solve = (k: number) =>
    Math.max(0, Math.min(255, Math.round(mean(pairs.map((pair) => (pair.inside[k] - (1 - opacity) * pair.below[k]) / opacity)))));
  return { color: rgbToHex([solve(0), solve(1), solve(2)]), opacity: Math.round(opacity * 100) / 100 };
};

/**
 * タイトルの縦の中心を測る。range(帯があれば帯の中、無ければAIの答えの上下10%)の中で、真ん中(横10〜90%)に文字の色の画素が並ぶ行の
 * かたまり(行の間が1.5%までの空きはつなぐ)のうち、文字の画素がいちばん多い物の、上の端と下の端の真ん中。測れなければ null。
 */
export const measureTitleCenter = (
  pixels: Uint8Array,
  width: number,
  height: number,
  color: string,
  range: { from: number; to: number }
): number | null => {
  const target = hexToRgb(color);
  const y0 = Math.max(0, Math.round((range.from / 100) * height));
  const y1 = Math.min(height - 1, Math.round((range.to / 100) * height));
  const inkRows: number[] = [];
  const inkCount = new Map<number, number>();
  for (let y = y0; y <= y1; y++) {
    let count = 0;
    for (let x = Math.round(width * 0.1); x < width * 0.9; x++) {
      const i = (y * width + x) * 3;
      if (distance([pixels[i], pixels[i + 1], pixels[i + 2]], target) <= 50) count++;
    }
    if (count >= width * 0.02) {
      inkRows.push(y);
      inkCount.set(y, count);
    }
  }
  if (inkRows.length === 0) return null;
  const gap = Math.max(1, Math.round(height * 0.015));
  const groups: number[][] = [];
  for (const y of inkRows) {
    const last = groups[groups.length - 1];
    if (last && y - last[last.length - 1] <= gap) last.push(y);
    else groups.push([y]);
  }
  const ink = (group: number[]) => group.reduce((sum, y) => sum + (inkCount.get(y) ?? 0), 0);
  const best = groups.reduce((a, b) => (ink(a) >= ink(b) ? a : b));
  const span = best[best.length - 1] - best[0];
  if (span < height * 0.015) return null;
  return Math.round((((best[0] + best[best.length - 1]) / 2) / height) * 1000) / 10;
};

/**
 * タイトルの帯の透け方と本当の色を測る(EC-6)。帯が透けていると、帯の中に後ろの模様がうっすら見え、明るさがばらつく。
 * 帯の中(文字の色に近い画素は除く)の明るさのばらつきを、帯のすぐ下の同じ高さの背景のばらつきと比べて、透け具合を出す。
 * 帯の本当の色は、測った色から背景の分を差し引いて求める。測れない時は null。
 */
export const measureBand = (
  pixels: Uint8Array,
  width: number,
  height: number,
  band: { topPercent: number; heightPercent: number },
  textColors: string[]
): { color: string; opacity: number } | null => {
  const rows = (top: number, size: number) => {
    const y0 = Math.max(0, Math.round((top / 100) * height));
    const y1 = Math.min(height, Math.round(((top + size) / 100) * height));
    return [y0, y1] as const;
  };
  const texts = textColors.map(hexToRgb);
  const stats = (y0: number, y1: number, skipText: boolean) => {
    let n = 0;
    const sum: Rgb = [0, 0, 0];
    let lum = 0;
    let lum2 = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = 0; x < width; x++) {
        // 文字の無い左右の端だけで測る(文字のふちの画素を混ぜない)
        if (x > width * 0.16 && x < width * 0.86) continue;
        const i = (y * width + x) * 3;
        const rgb: Rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
        if (skipText && texts.some((t) => distance(rgb, t) < 90)) continue;
        const l = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
        sum[0] += rgb[0];
        sum[1] += rgb[1];
        sum[2] += rgb[2];
        lum += l;
        lum2 += l * l;
        n++;
      }
    }
    if (n < 100) return null;
    const mean = lum / n;
    return { mean: [sum[0] / n, sum[1] / n, sum[2] / n] as Rgb, std: Math.sqrt(Math.max(0, lum2 / n - mean * mean)) };
  };
  const [by0, by1] = rows(band.topPercent + band.heightPercent * 0.1, band.heightPercent * 0.8);
  const [gy0, gy1] = rows(band.topPercent + band.heightPercent * 1.15, band.heightPercent * 0.8);
  const inside = stats(by0, by1, true);
  const below = stats(gy0, gy1, false);
  if (!inside || !below || below.std < 4) return null;
  const opacity = Math.max(0.35, Math.min(1, 1 - inside.std / below.std));
  if (opacity > 0.92) return { color: rgbToHex(inside.mean), opacity: 1 };
  const solve = (k: number) => Math.max(0, Math.min(255, Math.round((inside.mean[k] - (1 - opacity) * below.mean[k]) / opacity)));
  return { color: rgbToHex([solve(0), solve(1), solve(2)]), opacity: Math.round(opacity * 100) / 100 };
};

/**
 * 縁の無い字(白い明朝など)のまわりの、色の付いた光の色。字の画素から2〜3つ外の輪の4割以上が鮮やかな色の時だけ返す。
 * (マウスピースの「外すことも可能」(白い字・オレンジの光)と、最後の一言(白い字・水色の光)の光が落ち、白い服の上で字が見えなくなる所だった。2026-12-13)
 */
export const measureGlow = (pixels: Uint8Array, width: number, height: number, box: RawLook["box"], color: string): string | null => {
  const ink = hexToRgb(color);
  const at = (x: number, y: number): Rgb => {
    const i = (y * width + x) * 3;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  };
  const x0 = Math.max(8, Math.floor(((box.xPercent - box.widthPercent / 2) / 100) * width) - 4);
  const x1 = Math.min(width - 8, Math.ceil(((box.xPercent + box.widthPercent / 2) / 100) * width) + 4);
  const y0 = Math.max(8, Math.floor(((box.yPercent - box.heightPercent / 2) / 100) * height) - 4);
  const y1 = Math.min(height - 8, Math.ceil(((box.yPercent + box.heightPercent / 2) / 100) * height) + 4);
  const isInk = (x: number, y: number) => distance(at(x, y), ink) <= 40;
  const ring: Rgb[] = [];
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      if (isInk(x, y)) continue;
      const near = (d: number) => isInk(x - d, y) || isInk(x + d, y) || isInk(x, y - d) || isInk(x, y + d);
      if ((near(2) || near(3)) && !near(1)) ring.push(at(x, y));
    }
  const chroma = (rgb: Rgb) => Math.max(...rgb) - Math.min(...rgb);
  const vivid = ring.filter((rgb) => chroma(rgb) >= 70);
  if (ring.length < 200 || vivid.length < ring.length * 0.4) return null;
  const strong = vivid.sort((a, b) => chroma(b) - chroma(a)).slice(0, Math.ceil(vivid.length / 2));
  const middle = (c: 0 | 1 | 2) => strong.map((rgb) => rgb[c]).sort((a, b) => a - b)[strong.length >> 1];
  return rgbToHex([middle(0), middle(1), middle(2)]);
};

/**
 * 文字の周りの光は、その所に実際にある色で、文字・縁取り・帯の色とはっきり違う時だけ残す。
 * AIは無い光(特に白)を答えることが多く、そのまま使うと文字が白くぼやけて読みにくくなったため。
 */
export const keepGlow = (glow: string | null, measured: Rgb[], others: (string | null)[]): string | null => {
  if (!glow) return null;
  const target = hexToRgb(glow);
  const used = others.filter((other): other is string => !!other).map(hexToRgb);
  if (used.some((rgb) => distance(rgb, target) <= 80)) return null;
  const present = measured.find((rgb) => distance(rgb, target) <= 60 && used.every((other) => distance(rgb, other) > 40));
  return present ? rgbToHex(present) : null;
};

// ---------- 読み取りと覚えておく所 ----------

const memory = new Map<string, Promise<ReferenceTemplate | null>>();
// ローカルだけの生成で型もローカルで作る時(LOCAL_GEN=1 と LOCAL_TEMPLATE=1。手順8 2026-12-29)は、Gemini で作って保存した型を使わない。
// ローカルで作った型は頭に local_ を付けて別に保存する
const cachePath = (key: string) => path.join(CACHE_DIR, `${isLocalMode() && process.env.LOCAL_TEMPLATE === "1" ? "local_" : ""}${key.replace(/[^0-9a-zA-Z_-]/g, "_")}.json`);

/** 手本の保存場所から、型を覚えておく時の名前(ファイル名から拡張子を除いた物)。 */
/**
 * 手本の音から効果音とBGMを切り出し、型に入れる(referenceSounds.ts)。手元の動画の手本だけ。
 * 強調の見た目の並びは、型の強調の見た目と同じ順(toReferenceTemplate は1つずつ写す)。
 */
const addReferenceSounds = async (template: ReferenceTemplate, raw: ExtractedTemplate, file: StyleReferenceFile, id: string): Promise<ReferenceTemplate> => {
  if (file.kind !== "video") return template;
  const cut = await timed("音を分ける(demucs)", () => cutReferenceSounds(file.absolutePath, id));
  if (!cut) return template;
  const top = Math.max(0, raw.caption.topPercent - 6);
  const changes = await timed("字幕が変わった秒を測る", () => captionChangeTimes(file.absolutePath, top, raw.caption.topPercent + 16));
  const screen = await timed("画面が変わった秒を測る", () => screenChangeSeries(file.absolutePath));
  const matchedRaw = matchReferenceSounds({
    sounds: cut.sounds,
    captionChanges: changes,
    styleSeen: raw.emphasisStyles.map((style) => style.seen ?? []),
    stageStarts: (raw.ctaStages ?? []).flatMap((stage) => (stage.start !== undefined ? [stage.start] : [])),
    screen,
  });
  // 型の強調は、同じ見た目をまとめている(organizeEmphasisStyles)ので、AIが読んだ強調と数が合わない。
  // 型の強調ごとに、同じ見た目(字と縁の色が近い)の読んだ強調のうち、音が結び付いた最初の物の音を使う
  // (2026-12-03 数が合わない時に手本の音を全部入れずにいて、ランキングの型に手本の効果音・BGMが入らなかった)
  const matched = {
    ...matchedRaw,
    styles: template.emphasisStyles.map((style) => {
      const edge = style.bandColor ?? style.strokeColor ?? null;
      const k = raw.emphasisStyles.findIndex(
        (rawStyle, i) =>
          matchedRaw.styles[i] !== null &&
          nearHex(rawStyle.look.color, style.textColor) &&
          nearHex(rawStyle.look.bandColor ?? rawStyle.look.strokeColor ?? null, edge)
      );
      return k >= 0 ? matchedRaw.styles[k] : null;
    }),
  };
  if (process.env.EXACT_COPY_DEBUG)
    console.info(`[exactCopy] 字幕が変わった秒: ${changes.join(" ")} / 強調を読んだ秒: ${raw.emphasisStyles.map((style) => (style.seen ?? []).join(",")).join(" | ")} / 締めの段の始め: ${(raw.ctaStages ?? []).map((stage) => stage.start).join(" ")}`);
  console.info(
    `[exactCopy] 手本の効果音の結び付け: ${template.emphasisStyles.map((style, i) => `${style.role.slice(0, 12)}→${matched.styles[i] !== null ? `${cut.sounds[matched.styles[i]!].start}秒` : "なし"}`).join(" / ")} / 締め→${matched.closing !== null ? `${cut.sounds[matched.closing].start}秒` : "なし"} / 毎回同じ音→${matched.structure !== null ? `${cut.sounds[matched.structure].start}秒など` : "なし"}`
  );
  const perTen = soundsPerTenSeconds(cut.sounds, screen);
  if (perTen !== undefined) console.info(`[exactCopy] 手本の効果音: 10秒あたり${perTen}個`);
  return withReferenceSounds(template, id, cut, matched, perTen);
};

/**
 * 手本ファイルの印(中身のハッシュ)。中身が1バイトでも違えば印も変わり、測り直しになる。
 * 更新時刻は使わない(同じ手本を入れ直すたびに変わり、使い回しが効かなくなるため)。
 */
export const referenceFingerprint = async (file: StyleReferenceFile): Promise<string> => {
  const source = await readFile(file.absolutePath).catch(() => Buffer.from(`none:${Date.now()}`));
  return createHash("sha1").update(source).digest("hex").slice(0, 12);
};

/** 型が使う効果音・BGMのファイル(public/audio/exact-sfx の下)が全部あるか。 */
export const soundFilesPresent = (template: unknown, root = path.join(process.cwd(), "public")): boolean => {
  // 型の bgm(手本から切り出した曲)は動画に使っていないので見ない。bgm.wav はgitに入れないので、本番には無い(2026-12-16)
  const used = template && typeof template === "object" ? { ...(template as Record<string, unknown>), bgm: undefined } : template;
  const paths = JSON.stringify(used).match(/audio\/exact-sfx\/[^"]+/g) ?? [];
  return paths.every((rel) => existsSync(path.join(root, rel)));
};

/** 保存した型(同じ版・段階・手本)。無い・壊れている・効果音が消えている・REFERENCE_REMEASURE=1 の時は null。 */
const savedTemplate = async (key: string): Promise<ReferenceTemplate | null> => {
  if (process.env.REFERENCE_REMEASURE === "1") return null;
  const text = await readStoredText(cachePath(key));
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as ReferenceTemplate & { extractNote?: string };
    if (!soundFilesPresent(parsed)) {
      console.info("[exactCopy] 保存した型の効果音ファイルが無いので、手本から測り直します");
      return null;
    }
    delete parsed.extractNote;
    return parsed;
  } catch {
    return null;
  }
};

/** 手本の型を聞く回数。 */
const TEMPLATE_VOTES = 3;

/** 同じ手本を何回か読んだ答えのうち、ほかの答えとの違いの合計が一番小さい物の番号。 */
export const mostAgreedIndex = (answers: ExtractedTemplate[]): number => {
  const plate = (a: ExtractedTemplate) => Boolean(a.caption.look.bandColor) && !a.caption.look.strokeColor;
  const difference = (a: ExtractedTemplate, b: ExtractedTemplate) => {
    let sum = a.kind === b.kind ? 0 : 5;
    sum += Math.abs(a.title.lines.length - b.title.lines.length) * 3 + Math.abs(a.title.yPercent - b.title.yPercent) / 5;
    sum += a.title.vertical === b.title.vertical ? 0 : 3;
    sum += Boolean(a.title.intro) === Boolean(b.title.intro) ? 0 : 1;
    sum += Math.abs(a.caption.topPercent - b.caption.topPercent) / 5 + Math.abs(a.caption.xPercent - b.caption.xPercent) / 10;
    sum += (a.caption.vertical === b.caption.vertical ? 0 : 3) + (plate(a) === plate(b) ? 0 : 1);
    if (a.compare && b.compare) {
      const edges = (c: NonNullable<ExtractedTemplate["compare"]>) => [c.yPercent - c.heightPercent / 2, c.yPercent + c.heightPercent / 2, c.leftPercent, c.rightPercent];
      const other = edges(b.compare);
      sum += edges(a.compare).reduce((total, value, i) => total + Math.abs(value - other[i]) / 5, 0);
    }
    if (a.frames && b.frames) sum += Math.abs(a.frames.count - b.frames.count);
    return sum;
  };
  const totals = answers.map((a) => answers.reduce((sum, b) => sum + difference(a, b), 0));
  return totals.indexOf(Math.min(...totals));
};

/** ふつうの字幕の書体を、描いて比べて決められた手本。 */
const captionFontConfirmed = new Set<string>();
/** タイトルの行ごとの、描いて比べた書体の似かた。 */
const titleFontScores = new Map<string, { score: number; font: CaptionFontFamily }>();

export const referenceIdOf = (referencePath: string): string => path.basename(referencePath).replace(/\.[^.]+$/, "");

/**
 * 見た目の手本(1つ目)から型を読み取る。読み取れなかった時は null(今まで通り、AIが手本を見て決める)。
 * 2026-12-02 内藤さん(費用を下げるため・品質は下げない): 同じ手本なら、前に自動で測った型を保存から読んで使う。
 * 保存の名前には、型の版・色の段階・手本ファイルの中身のハッシュを入れる。手本・版・段階のどれかが変われば測り直す。
 * 手で直した型は読まない(11/30、手で書き替えた凍結の型でサブタイトルが手本と逆になったため。これは今も同じ)。
 * 型が使う効果音のファイルが消えていた時も測り直す。環境変数 REFERENCE_REMEASURE=1 なら、いつも測り直す。
 * fresh(工程1の時)は、アプリの中で覚えている物を捨てて、保存(無ければ手本)から読み直す。
 */
export const extractReferenceTemplate = (
  references: StyleReferenceFile[],
  referencePaths: string[],
  options: { fresh?: boolean } = {}
): Promise<ReferenceTemplate | null> => {
  const file = references[0];
  const referencePath = referencePaths[0];
  if (!file || !referencePath) return Promise.resolve(null);
  const id = referenceIdOf(referencePath);
  const baseKey = `v${EXTRACT_VERSION}${patternKeySuffix()}${promptKeySuffix()}_${id}`;
  if (options.fresh) memory.delete(baseKey);
  const running = memory.get(baseKey);
  if (running) return running;
  const task = (async () => {
    const key = `${baseKey}_${await referenceFingerprint(file)}`;
    const saved = await savedTemplate(key);
    if (saved) {
      console.info(`[exactCopy] 同じ手本の型を保存から読みました(手本を測るAIは使わない): ${cachePath(key)}`);
      return saved;
    }
    // 2026-12-22 MASAKIさん「型を作る時も、まず音声の内容を一回把握してから作り始める」: 測る前に手本の音声を一回だけ聞く(回ごとには聞かない)
    const speech = file.kind === "video" ? await timed("手本の音声を把握", () => graspSpeech({ absolutePath: file.absolutePath, mimeType: file.mimeType })) : null;
    if (speech) console.info(`[exactCopy] 手本の音声: ${speech.format}・${speech.order}・項目${speech.items.length}個(${speech.items.map((item) => item.name).join("・")})`);
    // 2026-12-17 鈴木さんの提案(MASAKIさん承知): 型を作る流れを2回まわして比べる。同じ所はそのまま、違った所は3回目を測り、
    // 数字は真ん中の値・言葉は多数決にする。違った所(ブレ)は型の measureWobble に残す
    const measureOnce = async (): Promise<{ template: ReferenceTemplate; snapped: Awaited<ReturnType<typeof refineLooks>>; note: string | undefined }> => {
      // 前の回の書体の比べを持ち越さない(回ごとに別に測る)
      captionFontConfirmed.delete(runKey(file.absolutePath));
      for (const k of [...titleFontScores.keys()]) if (k.startsWith(`${runKey(file.absolutePath)}:`)) titleFontScores.delete(k);
      const duration = file.kind === "video" ? await durationOf(file.absolutePath).catch(() => 0) : 0;
      // 2026-12-04 実験: ①を外す時は、場面の絵を渡さない(experimentSwitch.ts)
      const stillTimes = withoutStills() ? [] : file.kind === "video" ? stillTimesOf(duration) : [];
      const stills: Part[] = [];
      await timed("場面の絵を取り出す", async () => {
        for (const seconds of stillTimes) {
          const png = await stillAt(file, seconds).catch(() => null);
          if (!png) continue;
          stills.push({ text: `【${seconds.toFixed(1)}秒の場面】` }, { inlineData: { mimeType: "image/png", data: png.toString("base64") } });
        }
      });
      const media = await timed("手本の動画をGeminiに渡す", () => referenceMedia(geminiClient(), [file]));
      const ask = () => timed("AIに型を聞く(1回)", () => askJson({
        model: STEP_MODEL,
        label: "見た目の手本の型",
        timeoutMs: EXTRACT_TIMEOUT_MS,
        // 2026-12-22 MASAKIさん: 上の指示文は変えず、タイトル・サブタイトルの定義と、先に把握した手本の音声を別に足す
        parts: [
          { text: RGB_RULE },
          ...media,
          ...stills,
          { text: applyPromptVariant(TEMPLATE_EXTRACT_PROMPT(stillTimes)) },
          { text: REFERENCE_TITLE_NOTE },
          ...(speech ? [{ text: referenceSpeechNote(speech) }] : []),
        ],
        schema: RESPONSE_SCHEMA,
        parse: RESPONSE_PARSE,
      }));
      // 2026-12-13: 動画の手本は3回聞いて、ほかの答えと一番そろっている答えを使う(1回だと、看護師の手本でタイトルを1行と答えたり4行と答えたりした)。
      // 型は手本ごとに1度作ると保存して使い回すので、聞く回数が増えるのは最初の1度だけ
      const settledAnswers = await timed("AIに型を聞く(同時)", () => Promise.allSettled(Array.from({ length: file.kind === "video" ? TEMPLATE_VOTES : 1 }, ask)));
      const answers = settledAnswers.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
      if (answers.length === 0) throw (settledAnswers[0] as PromiseRejectedResult).reason;
      const raw = structuredClone(answers[mostAgreedIndex(answers)]);
      if (answers.length > 1)
        console.info(`[exactCopy] 型を${answers.length}回聞いた: ${answers.map((a, i) => `${i + 1}回目 ${a.kind}・タイトル${a.title.lines.length}行・字幕の上端${a.caption.topPercent}%${a.compare ? `・カード縦${a.compare.yPercent - a.compare.heightPercent / 2}〜${a.compare.yPercent + a.compare.heightPercent / 2}%` : ""}`).join(" / ")} → ${mostAgreedIndex(answers) + 1}回目を使う`);
      const debugRaw = JSON.stringify({ ...raw, frames: undefined });
      const withIntro = await timed("冒頭のタイトルを確かめる", () => checkIntro(raw, file, duration)).catch(() => raw);
      const withCta = await timed("締めの一言を確かめる", () => checkCta(withIntro, file, duration)).catch(() => withIntro);
      // AIが冒頭の大きなタイトルを見落とした時は、画素から探して入れる(色と書体を確かめる場面の秒も、これで正しくなる)
      if (!withCta.title.intro && !withCta.title.vertical) {
        const stable = await timed("冒頭のタイトルを画素から探す", () => measureStableTitle(withCta, file, 7)).catch(() => null);
        if (stable?.intro) {
          withCta.title.intro = stable.intro;
          console.info(`[exactCopy] 冒頭の大きなタイトル: AIの答えは無し → 画面から 0〜${stable.intro.seconds}秒・中心(${stable.intro.xPercent},${stable.intro.yPercent})・字の高さ${stable.intro.charHeightPercent}%`);
        }
      }
      const surveyed = await timed("字幕を1秒ごとに測る", () => surveyCaptions(withCta, file, duration)).catch(() => withCta);
      if (process.env.EXACT_COPY_DEBUG) console.info(`[exactCopy] AIの答え: ${debugRaw}`);
      const snapped = await timed("色と書体を測る(refineLooks)", () => refineLooks(surveyed, file));
      const titleLines = snapped.title.lines;
      const matchOf = (i: number) => titleFontScores.get(`${runKey(file.absolutePath)}:title${i + 1}`);
      const scoreOf = (i: number) => matchOf(i)?.score ?? 0;
      // タイトルの書体は、読んだ答えと、描いて比べて一番近かった書体の多数決にする(拡大した絵の1回の答えだけだと、看護師の手本で Mochiy Pop One になった)
      titleLines.forEach((line, i) => {
        const drawn = matchOf(i)?.font;
        if (answers.length < 2 || drawn === line.fontFamily) return;
        const votes = [...answers.filter((a) => a.title.lines.length === titleLines.length).map((a) => a.title.lines[i].fontFamily), line.fontFamily, ...(drawn ? [drawn] : [])];
        const counts = [...new Set(votes)].map((font) => ({ font, n: votes.filter((v) => v === font).length })).sort((a, b) => b.n - a.n || Number(b.font === "Noto Sans JP") - Number(a.font === "Noto Sans JP"));
        if (counts[0].font === line.fontFamily) return;
        console.info(`[exactCopy] タイトル${i + 1}行目の書体: ${line.fontFamily} → ${counts[0].font}(${counts.map((c) => `${c.font} ${c.n}票`).join("・")})`);
        titleLines[i] = { ...line, fontFamily: counts[0].font };
      });
      // 同じ色・同じ縁のタイトルの行は、同じ書体にする(似かたが一番高い行の書体。マウスピースの手本で、同じ書体の2行が別々の書体になった)
      titleLines.forEach((line, i) => {
        const alike = titleLines
          .map((other, k) => ({ other, k }))
          .filter(({ other }) => hexNear(other.color, line.color) && (other.strokeColor === line.strokeColor || hexNear(other.strokeColor, line.strokeColor)));
        const lead = alike.reduce((a, b) => (scoreOf(b.k) > scoreOf(a.k) ? b : a));
        if (scoreOf(lead.k) > scoreOf(i) && lead.other.fontFamily !== line.fontFamily) {
          console.info(`[exactCopy] タイトル${i + 1}行目の書体: ${line.fontFamily} → ${lead.other.fontFamily}(同じ色の${lead.k + 1}行目に合わせた)`);
          titleLines[i] = { ...line, fontFamily: lead.other.fontFamily };
        }
      });
      // 書体を描いて比べても決まらなかった字幕は、読んだ答えの多数決にする(1回ごとに Noto Sans JP・M PLUS Rounded 1c・Mochiy Pop One と変わった)
      if (!captionFontConfirmed.has(runKey(file.absolutePath)) && answers.length > 1) {
        const surveyFont = surveyed.caption.look.fontFamily;
        const votes = [...answers.map((a) => a.caption.look.fontFamily), surveyFont, surveyFont, snapped.caption.look.fontFamily];
        const counts = [...new Set(votes)].map((font) => ({ font, n: votes.filter((v) => v === font).length })).sort((a, b) => b.n - a.n || Number(b.font === "Noto Sans JP") - Number(a.font === "Noto Sans JP"));
        if (counts[0].font !== snapped.caption.look.fontFamily) console.info(`[exactCopy] 字幕の書体: ${snapped.caption.look.fontFamily} → ${counts[0].font}(${counts.map((c) => `${c.font} ${c.n}票`).join("・")})`);
        snapped.caption.look = { ...snapped.caption.look, fontFamily: counts[0].font };
      }
      await timed("縦書きのタイトルを測る", () => measureVerticalTitle(snapped, surveyed, file, duration)).catch((error: unknown) => console.warn("[exactCopy] 縦書きのタイトルを測れませんでした", error));
      await timed("字幕の板を測る", () => measureCaptionPlate(snapped, file)).catch((error: unknown) => console.warn("[exactCopy] 字幕の板を測れませんでした", error));
      const measured = toReferenceTemplate(snapped, { name: "見た目の手本", referenceIds: [id] });
      return { template: measured, snapped, note: raw.note };
    };
    const started = Date.now();
    type Run = Awaited<ReturnType<typeof measureOnce>> & { seconds: number };
    const runs: Run[] = [];
    // 回ごとに覚える物を分けて測る(measureRun)。2026-12-22 高速化: 1回目と2回目は互いに使わないので同時に走らせる
    // (前は順に走らせ、NG習慣の手本で 606秒+439秒 かかった)。1回目が失敗したら今まで通り止め、2回目だけの失敗は1回目の型を使う
    const runOnce = async (n: number): Promise<Run> => {
      const at = Date.now();
      const result = await measureRun.run(n, () => timed(`測る${n}回目`, measureOnce));
      return { ...result, seconds: Math.round((Date.now() - at) / 1000) };
    };
    const twice = file.kind === "video" && MEASURE_RUNS >= 2;
    const [first, second] = await Promise.allSettled([runOnce(1), ...(twice ? [runOnce(2)] : [])]);
    if (first.status === "rejected") throw first.reason;
    runs.push(first.value);
    if (second?.status === "fulfilled") runs.push(second.value);
    else if (second) console.warn("[exactCopy] 型の2回目の測りに失敗したので、1回目の型を使います", second.reason);
    if (twice && runs.length >= 2 && wobbleOf(runs.map((run) => run.template)).length > 0) {
      await runOnce(3).then((run) => void runs.push(run)).catch((error: unknown) => console.warn("[exactCopy] 型の3回目の測りに失敗しました", error));
    }
    const settled = settleMeasurements(runs.map((run) => run.template));
    const merged: ReferenceTemplate =
      runs.length >= 2 ? { ...settled.template, measureWobble: { runs: runs.length, seconds: runs.map((run) => run.seconds), items: settled.wobble } } : runs[0].template;
    // 手本の効果音は、突き合わせた後に1回だけ切り出す(回ごとに切り出すと、同じ名前のファイルを後の回が上書きする)
    const template = await timed("手本の効果音を切り出す", () => addReferenceSounds(merged, runs[0].snapped, file, id)).catch((error: unknown) => {
      console.warn("[exactCopy] 手本の効果音を型に入れられませんでした", error);
      return merged;
    });
    if (runs.length >= 2)
      console.info(`[exactCopy] 型を${runs.length}回測った(${runs.map((run) => `${run.seconds}秒`).join("・")}・合わせて${Math.round((Date.now() - started) / 1000)}秒)。違った所${settled.wobble.length}: ${settled.wobble.slice(0, 12).map((item) => `${item.path}=${item.values.map((v) => JSON.stringify(v)).join("/")}→${JSON.stringify(item.chosen)}`).join("・")}`);
    const raw = { note: runs[0].note };
    const withSpeech: ReferenceTemplate = speech ? { ...template, speech } : template;
    await writeStoredText(cachePath(key), JSON.stringify({ ...withSpeech, extractNote: raw.note }, null, 2)).catch(() => undefined);
    return withSpeech;
  })().catch((error: unknown) => {
    console.warn("[referenceTemplate] 見た目の手本の型を読み取れませんでした", error);
    // 失敗は覚えない(次の工程で読み取り直す)
    memory.delete(baseKey);
    return null;
  });
  memory.set(baseKey, task);
  return task;
};

/** 字の数(横の幅の目安)。全角は1字、半角(英数字・半角カナ)とかぎかっこは0.5字、空白は数えない。 */
export const visualCharCount = (text: string): number =>
  [...text.replace(/\s/g, "")].reduce((sum, char) => sum + (/[ -~｡-ﾟ「」『』（）]/.test(char) ? 0.5 : 1), 0);

/** 2つの文が、続いた length 字以上の同じ並びを持つか(空白は除く)。 */
export const sharesRun = (a: string, b: string, length: number): boolean => {
  const x = a.replace(/\s/g, "");
  const y = b.replace(/\s/g, "");
  for (let i = 0; i + length <= x.length; i++) if (y.includes(x.slice(i, i + length))) return true;
  return false;
};

/**
 * 2026-12-04 鈴木さんの変更点1: 型が無い時も、ふつうの字幕の字と縁の色を、手本の字幕の所の画素から測ってRGBで返す(AIに色を聞かない)。
 * 字幕の1行目の上端(topPercent)と字の高さ(charHeightPercent)は、手本の並び(readReferenceLayout)から。動画の15〜85%の10か所を、
 * 前後0.12秒の3枚ずつで測り、一番多い字と縁の組(縁が測れた物だけ・測れた秒の過半数かつ3秒以上)。測れなければ null。
 */
export const measureCaptionColorsOf = async (
  file: StyleReferenceFile,
  caption: { topPercent: number; charHeightPercent: number }
): Promise<{ fill: string; edge: string; count: number; total: number } | null> => {
  if (file.kind !== "video") return null;
  const duration = await durationOf(file.absolutePath).catch(() => 0);
  if (duration < 3) return null;
  const heightPercent = Math.max(4, caption.charHeightPercent * 2.8);
  // 手本の並びの字幕の高さはAIの見積もりで少しずれるので、箱を上下にずらして測る(-8〜+9%)。字幕は1〜2秒で替わり、見出しは長く同じなので、
  // 測れた箱のうち、1.2秒後の画面との違いが一番大きい箱を字幕の所とする(2026-12-04 日韓の手本で、字幕の下の見出し(白い帯・黒い字)を測った)
  let best: { fill: string; edge: string; count: number; total: number; change: number } | null = null;
  for (const offset of [0, 3, -2, 6, -4, 9, -6, -8]) {
    const found = await measureCaptionBox(file, duration, { xPercent: 50, yPercent: caption.topPercent + offset + heightPercent / 2, widthPercent: 86, heightPercent });
    if (found && (!best || found.change > best.change)) best = found;
  }
  return best ? { fill: best.fill, edge: best.edge, count: best.count, total: best.total } : null;
};

const measureCaptionBox = async (
  file: StyleReferenceFile,
  duration: number,
  box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number }
): Promise<{ fill: string; edge: string; count: number; total: number; change: number } | null> => {
  const width = 1080;
  const height = 1920;
  const results = [];
  let change = 0;
  for (let i = 0; i < 10; i++) {
    const seconds = duration * (0.15 + (0.7 * i) / 9);
    const frames: Uint8Array[] = [];
    for (const t of [seconds - 0.12, seconds, seconds + 0.12]) {
      const frame = await rgbFrameAt(file, Math.max(0, t), width, height).catch(() => null);
      if (frame && frame.length >= width * height * 3) frames.push(new Uint8Array(frame.buffer, frame.byteOffset, width * height * 3));
    }
    const measured = frames.length === 3 ? measureTelopBothSizes(frames, width, height, box) : null;
    results.push(measured && measured.edge && isTelopLook(measured) ? measured : null);
    const later = await rgbFrameAt(file, seconds + 1.2, width, height).catch(() => null);
    if (frames.length === 3 && later && later.length >= width * height * 3) change += boxDifference(frames[1], new Uint8Array(later.buffer, later.byteOffset, width * height * 3), width, height, box);
  }
  const common = commonTelop(results);
  if (!common || !common.edge || common.count * 2 <= common.total || common.count < 3) return null;
  return { fill: common.fill.toUpperCase(), edge: common.edge.toUpperCase(), count: common.count, total: common.total, change };
};

/** 2枚の画面の、箱の中の明るさの違いの平均(0〜255)。 */
const boxDifference = (a: Uint8Array, b: Uint8Array, width: number, height: number, box: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number }): number => {
  const x0 = Math.max(0, Math.floor(((box.xPercent - box.widthPercent / 2) / 100) * width));
  const x1 = Math.min(width, Math.ceil(((box.xPercent + box.widthPercent / 2) / 100) * width));
  const y0 = Math.max(0, Math.floor(((box.yPercent - box.heightPercent / 2) / 100) * height));
  const y1 = Math.min(height, Math.ceil(((box.yPercent + box.heightPercent / 2) / 100) * height));
  let sum = 0;
  let n = 0;
  for (let y = y0; y < y1; y += 2)
    for (let x = x0; x < x1; x += 2) {
      const i = (y * width + x) * 3;
      sum += Math.abs(a[i] + a[i + 1] + a[i + 2] - b[i] - b[i + 1] - b[i + 2]) / 3;
      n++;
    }
  return n > 0 ? sum / n : 0;
};
