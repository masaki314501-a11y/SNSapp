import { createReadStream } from "node:fs";
import { noteDraw, timed } from "./templateTiming";
import { mkdir, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import path from "node:path";
import { renderStill, selectComposition } from "@remotion/renderer";
import { Type } from "@google/genai";
import sharp from "sharp";
import { z } from "zod";
import { VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from "@video/shared/constants";
import { CAPTION_FONT_FAMILY_OPTIONS, type CaptionFontFamily, type TextOverlay } from "@video/shared/schema";
import type { StandardVideoProps } from "@video/templates/standard/schema";
import { estimateOverlayBox, estimateTextWidthPx } from "@video/shared/textWrap";
import { getServeUrl } from "@/lib/remotion/bundle";
import { getBrowserInstance } from "@/lib/remotion/browser";
import { REFERENCE_STORE_DIR, readStoredText, writeStoredText } from "@/lib/referenceStore";
import { nearestCaptionColor } from "@/lib/editSteps/captionPalette";
import { drawGrid, encodePng } from "@/lib/editSteps/gridImage";
import { mergeMeasured, templateKeyOfPart, templateKeysOfDifferences } from "./templateParts";
import {
  frameNumberText,
  plainCaptionLook,
  plainTitle,
  templateCardBoxes,
  templateFrameBoxes,
  whitenMeasured,
  type ReferenceTemplate,
  type TemplateBox,
} from "@/lib/editSteps/template";
import { STEP_MODEL, askJson, type StyleReferenceFile } from "@/lib/editSteps/ai";
import { durationOf, referenceIdOf, rgbFrameAt, measureBand, measureBandByBackground } from "./extract";
import { measureStackedCards, stackedLayoutOf } from "./stackedCards";
import { activeBorderOf, applyFrameWords, frameFillOf, frameWordsOf, titleTwoColorsOf } from "./frameWords";
import { alignGlyphs, colorGapRgb, edgeProfile, edgeShift, glyphsOf, hexOf, lookAt, rgbOf, splitGlyphs, type Placement, type PxBox, type Raster, type Rgb } from "./reproMeasure";
import { withUsageTag } from "@/lib/gemini/usageLog";
import { propsFor, type Hint, type Material, type Shot } from "./templateScene";
export type { Material } from "./templateScene";
import { usageBetween, type Usage } from "./reproUsage";
import { setTemplateDetail } from "@/lib/editSteps/templateProgress";
import { isLocalMode } from "@/lib/local/localMode";

/**
 * 手本の再現テスト(2026-12-14 ピースさん・MASAKIさん)。
 * 型を作った後、本番の生成に入る前に、その型で手本そのものを作り直せるかを試す。
 * 1. 手本に出ている文言を読む(AIを1回だけ使う)。2. 手本の動画を素材に、同じ文言・同じ秒で、本番と同じ部品で描く。
 * 3. 手本の画面と重ねて、色・位置・大きさ・縁・影・消える時・字幕の幅と位置を数字で比べる。
 * 4. 違った分だけ型の数字を自動で直し、もう一度試す(MAX_TESTS回まで)。合わなければ本番に進ませない(reproGate.ts)。
 * 版3(2026-12-17): カードの辺を場面ごとの真ん中の値で測る・カードのそろい・タイトルの出始め・枠の名前の細めの字を足した。前の結果は使わずに試し直す。
 */
export const REPRO_VERSION = 5;
/** ローカルだけの生成で型もローカルで作る時(LOCAL_GEN=1・LOCAL_TEMPLATE=1)は、Gemini が読んだ手本の文言を使わない(保存の名前の頭に local_)。2026-12-29 */
const localTemplatePrefix = () => (isLocalMode() && process.env.LOCAL_TEMPLATE === "1" ? "local_" : "");
/** 手本の文言を読んだ答えの版(合格ラインを変えても、文言は読み直さない)。 */
const TEXTS_VERSION = 1;
/** テストの回数の上限。 */
const MAX_TESTS = 6;
/** 手本と同じとみなす差。 */
// 2026-12-15 内藤さん「合格ラインを上げる。精度がかなり高くないと合格にしない」で狭くした(前は 横1・縦0.6・大きさ0.05・色60・縁の比0.4・縁3px・四角0.8・秒0.6)
// 2026-12-16 境界の精査(docs/repro-test-boundary.md): 縁の太さは 2px → 4px。手本は576×1024で、手本の1画素は描く側の約1.9画素。
// 2px は手本の約1画素で、1画素きざみでしか測れない値の差だった(日韓のタイトルで同じ型のまま 4.5px と 3.5px が入れ替わる)
export const LIMITS = { xPercent: 0.7, yPercent: 0.4, size: 0.03, color: 40, edgeRatio: 0.25, edgePx: 4, rectPercent: 0.5, seconds: 0.4 } as const;
/** 重なりの良さがこれより低い時は、字の形・文言・場所のどれかが違っていて、数字を比べられない。 */
const MIN_SCORE = 0.5;
/** 重なりの良さがこれより低い時は、字を分けて置き直してみる。 */
const FONT_RETRY_SCORE = 0.72;
/**
 * 字の形(書体)が手本と同じとみなす重なりの良さ。これより低いと「違う」にする(2026-12-15 内藤さん。
 * 前は書体を合否に入れておらず、この症状の手本でタイトルが丸い書体のまま「違い0」で通っていた)。
 */
export const SHAPE_PASS = 0.8;
/** 字の中の明るさの幅がこれより大きい字は、上下で色の変わる字(グラデーション。ランキングの金・銀の番号)。型は1色でしか描けない。 */
const GRADIENT_SPREAD = 60;
/** 板でない字幕の色を数えない理由(2026-12-29 MASAKIさんの決め)。 */
export const SPEAKER_COLOR_NOTE = "字幕の色は話す人ごとの色固定(縁は白)。型には字幕の色を含めないので、手本との違いに数えない(12/29 MASAKIさんの決め)";

const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;
const W = VIDEO_WIDTH;
const H = VIDEO_HEIGHT;

export type Finding = {
  /** 何を(「タイトル1行目」「字幕」など)。 */
  part: string;
  /** どこが(「縦の位置」「字の色」など)。 */
  what: string;
  reference: string;
  drawn: string;
  /** ok=手本と同じ、different=違う、rule=型は合っているが、前からの決まりで手本と違う、info=参考(合否に入れない)。 */
  result: "ok" | "different" | "rule" | "info";
  note?: string;
};
export type ReproRound = { test: number; findings: Finding[]; fixes: string[]; sheet?: string };
export type ReproResult = {
  version: number;
  referenceId: string;
  at: string;
  seconds: number;
  status: "match" | "different";
  rounds: ReproRound[];
  /** 手本に出ているが、型に入っていない物(AIが読んだ物)。 */
  notInTemplate: string[];
  usage: Usage;
  template: ReferenceTemplate;
  /** 前の回の直しの後にも同じ値で残った違い(直すのをやめた所。2026-12-23)。 */
  repeated?: string[];
};

// ---------- 手本の文言 ----------

const PARTS = ["title", "caption", "emphasis", "cardName", "topic", "frameNumber", "closing", "other"] as const;
const textsParse = z.object({
  items: z.array(
    z.object({
      seconds: z.number(),
      part: z.enum(PARTS).catch("other"),
      text: z.string().catch(""),
      xPercent: z.number().catch(50),
      yPercent: z.number().catch(50),
    })
  ),
});
export type ReferenceTexts = z.infer<typeof textsParse>["items"];

export const TEXTS_PROMPT = (times: number[]) => `
上は、1本のショート動画から取り出した${times.length}枚の場面です(目盛りは位置を読むための物で、動画には入っていません)。
それぞれの場面に、編集で重ねて置いてある物を全部書き出してください。

part は次のどれかです。
- title: 動画の題名。上の方などに、ほぼずっと出ている文字(冒頭だけ大きく出る題名も title)
- caption: 話した言葉をそのまま出す、ふつうの見た目の字幕
- emphasis: 話した言葉の字幕のうち、色・書体・大きさがふつうの字幕と違う物
- cardName: 横に並べた箱(カード)に付いている名前
- topic: カードの近くに出る、今の話題の見出し
- frameNumber: 縦に並べた枠の番号(1位・2位など)
- closing: 最後の案内の一言(予約・フォローの案内など)
- other: 上のどれでもない、重ねて置いてある物(写真・絵・丸や矢印の印・QRコード・医院名・別の箱など)

決まり:
- text は、画面に出ている文字を、改行の場所も含めて見えるとおりに書く(改行は \\n)。文字でない物(other)は、何が置いてあるかを短く書く。
- 1つのまとまりは1つの項目にする(2行の題名は1項目)。横に並んだ名前は別々の項目にする。
- xPercent・yPercent は、そのまとまりの真ん中の位置(画面の左上が0、右下が100)。
- seconds は、その場面の秒数(${times.map((t) => t.toFixed(1)).join("・")}のどれか)。
- 撮影した部屋にもともとある物、TikTokなどのロゴと投稿者名の透かしは書かない。
`.trim();

const readTexts = async (file: StyleReferenceFile, times: number[]): Promise<ReferenceTexts> => {
  const parts = [];
  for (const seconds of times) {
    const pixels = await rgbFrameAt(file, seconds, 540, 960);
    if (pixels.length < 540 * 960 * 3) continue;
    parts.push({ text: `【${seconds.toFixed(1)}秒】` }, { inlineData: { mimeType: "image/png", data: encodePng(drawGrid(pixels, 540, 960), 540, 960).toString("base64") } });
  }
  const answer = await askJson({
    model: STEP_MODEL,
    label: "再現テストの文言",
    timeoutMs: 300_000,
    parts: [...parts, { text: TEXTS_PROMPT(times) }],
    schema: {
      type: Type.OBJECT,
      properties: {
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              seconds: { type: Type.NUMBER },
              part: { type: Type.STRING, format: "enum", enum: [...PARTS] },
              text: { type: Type.STRING },
              xPercent: { type: Type.NUMBER },
              yPercent: { type: Type.NUMBER },
            },
            required: ["seconds", "part", "text", "xPercent", "yPercent"],
          },
        },
      },
      required: ["items"],
    },
    parse: textsParse,
  });
  return answer.items.map((item) => ({ ...item, text: item.text.replace(/\\n/g, "\n").split("\n").map((line) => line.trim()).filter(Boolean).join("\n") }));
};

// ---------- 描く ----------

/** 手本の動画を、描く部品(ブラウザ)に渡すための、その場だけの置き場。 */
const serveFile = async (file: StyleReferenceFile): Promise<{ url: string; close: () => void }> => {
  const { size } = await stat(file.absolutePath);
  const server = createServer((request, response) => {
    const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range ?? "");
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
    const headers = {
      "Content-Type": file.mimeType,
      "Accept-Ranges": "bytes",
      "Content-Length": String(Math.max(0, end - start + 1)),
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
    };
    if (request.method === "OPTIONS" || request.method === "HEAD" || start >= size) {
      response.writeHead(start >= size ? 416 : 200, headers).end();
      return;
    }
    response.writeHead(range ? 206 : 200, headers);
    createReadStream(file.absolutePath, { start, end }).on("error", () => response.destroy()).pipe(response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return { url: `http://127.0.0.1:${port}/reference${path.extname(file.absolutePath)}`, close: () => server.close() };
};

/** 速度の内訳(12/15 内藤さん「工程ごとに何分かかるか」)。描いた回数と秒数を数えて、回ごとに出す。結果には使わない。 */
export const reproTimings = { draw: 0, drawMs: 0, frame: 0, frameMs: 0 };
const drawStill = async (props: StandardVideoProps, seconds: number): Promise<Raster> => {
  const started = Date.now();
  try {
    return await drawStillOnce(props, seconds);
  } finally {
    reproTimings.draw++;
    reproTimings.drawMs += Date.now() - started;
    noteDraw(Date.now() - started);
  }
};
const drawStillOnce = async (props: StandardVideoProps, seconds: number): Promise<Raster> => {
  const serveUrl = await getServeUrl();
  const puppeteerInstance = await getBrowserInstance();
  const options = { serveUrl, inputProps: props as unknown as Record<string, unknown>, puppeteerInstance, timeoutInMilliseconds: 90_000 };
  const composition = await selectComposition({ ...options, id: "Standard" });
  const { buffer } = await renderStill({
    ...options,
    composition,
    frame: Math.min(composition.durationInFrames - 1, Math.max(0, Math.round(seconds * VIDEO_FPS))),
    imageFormat: "png",
    output: null,
  });
  const { data, info } = await sharp(buffer!).removeAlpha().resize(W, H, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  return { pixels: new Uint8Array(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height };
};

/** テストする場面1つ分の中身(手本のその秒に出ている文言)。 */

const middleOf = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)];
const most = (values: string[]): string => {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
};

/** AIが読んだ文言を、場面ごとの中身に直す。 */
export const materialOf = (given: ReferenceTexts, times: number[], duration: number, template: ReferenceTemplate): Material => {
  const lineCount = template.title.lines.length;
  const stacked = template.kind === "compare" ? template.compare?.boxes : undefined;
  // 箱を縦に積む手本では、箱の中の言葉は箱の中身で、字幕ではない(字幕の板と取り違えて測った板があっても使わない)
  const plate = template.caption.style === "pill" && !stacked ? template.caption.box : undefined;
  const counterFormat = template.kind === "compare" ? template.compare?.topic?.format : undefined;
  const wordFrames = template.kind === "ranking" && template.frames?.number.texts?.length ? template.frames : undefined;
  const wordBoxes = wordFrames ? templateFrameBoxes(wordFrames, wordFrames.defaultCount) : undefined;
  const boxOf = (item: { yPercent: number }) => (stacked ?? []).findIndex((box) => Math.abs(item.yPercent - box.yPercent) < box.heightPercent / 2);
  const items = given.map((item) => {
    // 番号の見出し(「3/8問」)は、AIが番号・話題のどちらと答えても見出し
    if (counterFormat && /^\s*\d+\s*[/／]\s*\d+/.test(item.text)) return { ...item, part: "topic" as const };
    // 板の上の字の手本では、板の中に出ている言葉は、AIが何と答えても字幕
    const inPlate = plate && item.part !== "title" && item.part !== "other" && Math.abs(item.yPercent - template.caption.topPercent - plate.heightPercent / 2) < plate.heightPercent / 2 && Math.abs(item.xPercent - template.caption.xPercent) < plate.widthPercent * 0.25;
    if (inPlate) return { ...item, part: "caption" as const };
    // 最後の一言の左右の「＼ ／」は飾りで、文言ではない
    return item.part === "closing" ? { ...item, text: item.text.split("\n").map((line) => line.replace(/^[＼\\／/\s]+|[＼\\／/\s]+$/g, "")).filter(Boolean).join("\n") } : item;
  });
  const titles = items.filter((item) => item.part === "title").map((item) => item.text).filter(Boolean);
  const sameLines = titles.filter((text) => text.split("\n").length === lineCount);
  const shots = times.map((seconds) => {
    const here = items.filter((item) => Math.abs(item.seconds - seconds) < 0.06);
    const captions = here.filter((item) => item.part === "caption" && item.text);
    const emphasis = here.filter((item) => item.part === "emphasis" && item.text);
    const topic = here.find((item) => item.part === "topic" && item.text && (!stacked || boxOf(item) < 0));
    const contents = stacked?.map((_, i) => {
      const found = here.find((item) => item.part === "topic" && item.text && boxOf(item) === i);
      return found ? { text: found.text.replace(/\n/g, ""), at: { xPercent: found.xPercent, yPercent: found.yPercent } } : { text: "" };
    });
    // 番号の代わりの枠の言葉の手本(このワード): 項目を言った後の枠は「出っ歯の文字とイラストのカード」と読んでいる
    const frameNames = wordBoxes?.map((box) => {
      const found = here.find((item) => item.part === "other" && /の文字/.test(item.text) && Math.abs(item.yPercent - box.yPercent) < box.heightPercent / 2 && Math.abs(item.xPercent - box.xPercent) < box.widthPercent / 2 + 3);
      // 2行の名前(「深い\n噛み合わせ」)は、手本どおり2行で描く
      return found ? found.text.split(/の文字/)[0].trim() : "";
    });
    return {
      seconds,
      ...(frameNames ? { frameNames } : {}),
      // 同じ場面に強調の字幕もある時は、ふつうの字幕だけを比べる
      caption: captions.length === 1 ? captions[0].text : "",
      emphasis: captions.length === 0 && emphasis.length === 1 ? emphasis[0].text : "",
      ...(captions.length === 1 ? { captionAt: { xPercent: captions[0].xPercent, yPercent: captions[0].yPercent } } : captions.length === 0 && emphasis.length === 1 ? { captionAt: { xPercent: emphasis[0].xPercent, yPercent: emphasis[0].yPercent } } : {}),
      topic: topic?.text ?? "",
      ...(topic ? { topicAt: { xPercent: topic.xPercent, yPercent: topic.yPercent } } : {}),
      names: here
        .filter((item) => item.part === "cardName" && item.text)
        .sort((a, b) => (stacked ? a.yPercent - b.yPercent : a.xPercent - b.xPercent))
        .map((item) => item.text.replace(/\n/g, "")),
      numbers: here.filter((item) => item.part === "frameNumber").length,
      ...(contents ? { contents } : {}),
    };
  });
  // 縦書きの列のタイトル(インプラントの手本の「自由診療専門」「妥協しない歯科医」「鶴田剛士」): AIは列を分けたりまとめたりして答えるので、
  // タイトルが出ている間の1つの場面の文言を、右の列から順につなぐ(後で出る縦書きの言葉は字幕なので入れない。12/16)
  const columnTitle = (() => {
    const columns = template.title.columns?.length ?? 0;
    if (columns === 0) return null;
    const until = template.title.seconds ?? duration;
    const early = items.filter((item) => item.part === "title" && item.text && item.seconds <= until);
    for (const seconds of [...new Set(early.map((item) => item.seconds))].sort((a, b) => a - b)) {
      const lines = early
        .filter((item) => item.seconds === seconds)
        .sort((a, b) => b.xPercent - a.xPercent)
        .flatMap((item) => item.text.split("\n").map((line) => line.trim()).filter(Boolean));
      if (lines.length === columns) return lines.join("\n");
    }
    return null;
  })();
  const closing = items.filter((item) => item.part === "closing" && item.text).at(-1);
  const nameSets = shots.map((shot) => shot.names).filter((names) => names.length >= 2);
  return {
    duration,
    title: columnTitle ?? most(sameLines.length > 0 ? sameLines : titles),
    ...(() => {
      const found = items.filter((item) => item.part === "title" && item.text && !item.text.includes("\n"));
      return found.length > 0 ? { titleAt: { xPercent: middleOf(found.map((item) => item.xPercent)), yPercent: middleOf(found.map((item) => item.yPercent)) } } : {};
    })(),
    closing: closing?.text ?? "",
    ...(closing ? { closingAt: { xPercent: closing.xPercent, yPercent: closing.yPercent, seconds: closing.seconds } } : {}),
    shots,
    frameCount: Math.max(0, ...shots.map((shot) => shot.numbers)),
    cardNames: nameSets.length > 0 ? (JSON.parse(most(nameSets.map((names) => JSON.stringify(names)))) as string[]) : [],
  };
};

/** 手本に出ている物を、型が出せるか(カード・枠の中の絵と、話題の絵は出せる)。 */
const supportedBy = (template: ReferenceTemplate) => {
  const box = template.caption.style === "pill" ? template.caption.box : undefined;
  const compare = template.kind === "compare" ? template.compare : undefined;
  const frames = template.kind === "ranking" ? template.frames : undefined;
  return (item: ReferenceTexts[number]): boolean => {
    if (item.part === "title" || item.part === "caption" || item.part === "emphasis" || item.part === "closing") return true;
    const photo = template.photo;
    if (photo && item.part === "other" && Math.abs(item.xPercent - photo.xPercent) <= photo.widthPercent / 2 + 4 && Math.abs(item.yPercent - photo.yPercent) <= photo.heightPercent / 2 + 4) return true;
    if (box && item.part !== "other" && Math.abs(item.yPercent - template.caption.topPercent - box.heightPercent / 2) < box.heightPercent / 2) return true;
    if (compare) {
      if (item.part === "cardName" || (item.part === "topic" && compare.topic)) return true;
      if (compare.boxes?.length) {
        // 箱に重ねる丸の印(型の丸が受け持つ)
        const marked = compare.marker?.boxIndex !== undefined ? compare.boxes[compare.marker.boxIndex] : undefined;
        if (marked && item.part === "other" && Math.abs(item.yPercent - marked.yPercent) < marked.heightPercent / 2 + 3) return true;
        if (compare.topic?.format && /^\s*\d+\s*[/／]\s*\d+/.test(item.text)) return true;
        if (item.part === "topic" && compare.boxes.some((box) => Math.abs(item.yPercent - box.yPercent) < box.heightPercent / 2)) return true;
      }
      const inCards = Math.abs(item.yPercent - compare.row.yPercent) < compare.row.heightPercent / 2;
      const overTopic = compare.topic && item.yPercent < compare.topic.yPercent && item.yPercent > compare.topic.yPercent - 25;
      return item.part === "other" && Boolean(inCards || overTopic);
    }
    if (frames) {
      if (item.part === "frameNumber") return true;
      const popup = frames.popup;
      const inFrames = item.yPercent > frames.topPercent - 2 && item.yPercent < frames.bottomPercent + 2 && Math.abs(item.xPercent - frames.xPercent) < frames.widthPercent / 2 + 3;
      return inFrames || Boolean(popup && Math.abs(item.xPercent - popup.xPercent) < popup.widthPercent / 2 + 3 && Math.abs(item.yPercent - popup.yPercent) < popup.heightPercent / 2 + 6);
    }
    return false;
  };
};

/**
 * 手本の何場面にも出ているのに、型に入れ物が無い物(型に無い2つ目の箱の言葉・問題の番号・印など)。同じ所に出る物は1つにまとめる。
 * カード・枠の中の絵と、話題の絵は、型が出せるので数えない。
 */
export const missingFromTemplate = (items: ReferenceTexts, template: ReferenceTemplate): { text: string; xPercent: number; yPercent: number; shots: number }[] => {
  const supported = supportedBy(template);
  const groups: { items: ReferenceTexts }[] = [];
  for (const item of items) {
    if (!item.text || supported(item)) continue;
    const group = groups.find(({ items: [lead] }) => (lead.part === "other") === (item.part === "other") && Math.abs(lead.xPercent - item.xPercent) < 8 && Math.abs(lead.yPercent - item.yPercent) < 4);
    if (group) group.items.push(item);
    else groups.push({ items: [item] });
  }
  return groups.flatMap(({ items: list }) => {
    const shots = new Set(list.map((item) => item.seconds)).size;
    const texts = [...new Set(list.map((item) => item.text.replace(/\n/g, " ")))];
    return shots >= 3 ? [{ text: texts.length > 2 ? `${texts.slice(0, 2).join("・")}など` : texts.join("・"), xPercent: Math.round(list[0].xPercent), yPercent: Math.round(list[0].yPercent), shots }] : [];
  });
};

// ---------- 比べる ----------

type TextMeasure = { score: number; /** 行全体の幅の倍率(字の詰め方の違いも入る)。 */ span: number; /** 実際に描いた字の大きさ(px)。 */ fontPx?: number; dx: number; dy: number; sx: number; sy: number; ink: Rgb; edge: Rgb | null; edgeWidth: number | null; below: number | null; ring?: Rgb | null; inkSpread?: number; inkTop?: Rgb | null; inkBottom?: Rgb | null; innerShare?: number; drawn: { ink: Rgb; edge: Rgb | null; edgeWidth: number; below: number | null; box: PxBox } };
const labels0 = (n: number) => Array.from({ length: n }, (_, i) => i);
const middle = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)];
const white = (rgb: Rgb): Rgb => rgbOf(whitenMeasured(hexOf(rgb)));


/** 1つの文字を、手本の画面に重ねて測る。hint があれば、その近くも探す(型の位置が大きく違う時のため)。 */
const measureText = (reference: Raster, drawn: Raster, blank: Raster, area: PxBox, fill: string | string[], hint?: Hint): TextMeasure | null => {
  const glyphs = glyphsOf(drawn, blank, area, fill);
  if (!glyphs) return null;
  const centerOf = (box: PxBox) => ({ x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 });
  const whole = centerOf(glyphs.box);
  const far = hint ? { dx: (hint.xPercent / 100) * W - whole.x, dy: (hint.yPercent / 100) * H - whole.y } : null;
  const centers = far && (Math.abs(far.dx) > 60 || Math.abs(far.dy) > 80) ? [{ dx: 0, dy: 0 }, far] : undefined;
  let place: Placement = alignGlyphs(reference, glyphs, { x: 90, y: 110, centers, ...(hint ? { minScale: 0.42 } : {}) });
  let seen = lookAt(reference, glyphs, place);
  let span = place.sx;
  const chunks = place.score < FONT_RETRY_SCORE ? splitGlyphs(glyphs) : [];
  if (chunks.length > 0) {
    const near = { x: 100, y: 30, ...(hint ? { minScale: 0.42 } : {}), centers: [{ dx: place.dx, dy: place.dy }, ...(centers ?? [{ dx: 0, dy: 0 }])] };
    const placed = chunks.map((chunk) => ({ chunk, at: alignGlyphs(reference, chunk, near) }));
    const sy = middle(placed.map(({ at }) => at.sy));
    const dy = middle(placed.map(({ at }) => at.dy));
    const good = placed.filter(({ at }) => at.score >= MIN_SCORE && Math.abs(at.sy / sy - 1) < 0.08 && Math.abs(at.dy - dy) < 10);
    const score = middle(good.map(({ at }) => at.score)) ?? 0;
    // 両端を含む大半のかたまりが、同じ大きさ・同じ高さで重なる時だけ、1つの行として使う
    if (score > place.score + 0.05 && good.length >= Math.ceil(chunks.length * 0.7) && good.includes(placed[0]) && good.includes(placed[placed.length - 1])) {
      const edge = (box: PxBox, at: Placement, side: "x0" | "x1") => centerOf(box).x + (box[side] - centerOf(box).x) * at.sx + at.dx;
      const x0 = edge(chunks[0].box, placed[0].at, "x0");
      const x1 = edge(chunks[chunks.length - 1].box, placed[placed.length - 1].at, "x1");
      const lead = good.reduce((one, other) => (other.at.score > one.at.score ? other : one));
      seen = lookAt(reference, lead.chunk, lead.at);
      place = { score, dx: (x0 + x1) / 2 - whole.x, dy, sx: middle(good.map(({ at }) => at.sx)), sy };
      span = (x1 - x0) / (glyphs.box.x1 - glyphs.box.x0);
    }
  }
  const own = lookAt(drawn, glyphs, { sx: 1, sy: 1, dx: 0, dy: 0, score: 1 });
  return {
    score: round2(place.score),
    dx: (place.dx / W) * 100,
    dy: (place.dy / H) * 100,
    sx: place.sx,
    sy: place.sy,
    span,
    ...seen,
    drawn: { ink: glyphs.inkColor, edge: glyphs.edgeColor, edgeWidth: glyphs.edgeWidth, below: own.below, box: glyphs.box },
  };
};

/** 何場面かで測った物を1つにまとめる(重なった場面だけ。真ん中の値)。 */
const combine = (measures: TextMeasure[]): TextMeasure | null => {
  const good = measures.filter((m) => m.score >= MIN_SCORE);
  if (good.length === 0) return null;
  const lead = good.reduce((a, b) => (b.score > a.score ? b : a));
  const widths = good.flatMap((m) => (m.edgeWidth !== null ? [m.edgeWidth] : []));
  return { ...lead, span: middle(good.map((m) => m.span)), dx: middle(good.map((m) => m.dx)), dy: middle(good.map((m) => m.dy)), sx: middle(good.map((m) => m.sx)), sy: middle(good.map((m) => m.sy)), edgeWidth: widths.length > 0 ? middle(widths) : null };
};
const sizeOf = (m: TextMeasure) => Math.sqrt(m.sx * m.sy);
/**
 * 枠ごとに測った物のうち、ほかの枠(2つ以上)の重なった位置のずれの真ん中から、横か縦で許しの3倍より離れた物の番号。
 * 枠の番号・名前は全部の枠で同じ所に描くので、1つの枠だけ大きく離れた所で重なったのは、手本の別の字との取り違え
 * (2026-12-29 ローカルの型の再現テスト: このワードの枠1の番号を横13.2%・縦33.6%で測った。ほかのテストではいつも横19.5%・縦25.5%)。
 */
export const strayMeasures = (list: ({ dx: number; dy: number } | null)[]): Set<number> => {
  const strays = new Set<number>();
  list.forEach((m, i) => {
    if (!m) return;
    const others = list.filter((o, k): o is { dx: number; dy: number } => k !== i && o !== null);
    if (others.length < 2) return;
    const mx = middle(others.map((o) => o.dx));
    const my = middle(others.map((o) => o.dy));
    const spread = Math.max(...others.map((o) => Math.abs(o.dx - mx))) <= LIMITS.xPercent * 3 && Math.max(...others.map((o) => Math.abs(o.dy - my))) <= LIMITS.yPercent * 3;
    if (spread && (Math.abs(m.dx - mx) > LIMITS.xPercent * 3 || Math.abs(m.dy - my) > LIMITS.yPercent * 3)) strays.add(i);
  });
  return strays;
};
const STRAY_NOTE = "測る誤差: ほかの枠と離れた所で重なった(手本の別の字との取り違え。型の直しにも使わない)";
/** 位置・大きさが合格の幅に入っている(書体の描き比べは、これが合ってからの値を使う)。 */
/** 行の終わりの全角の「！」などは右側が空くので、半角で書いた手本とは真ん中が少しずれて見える。その分の横の許し(%)。 */
const trailingSlack = (text: string | undefined, fontPx: number | undefined): number => (/[！？。、」）]$/.test(text ?? "") ? ((fontPx ?? 0) * 25) / W : 0);
// 2026-12-16: 「！」で終わる行も、比べる時と同じ横の許しで「位置が合った」とみる(ランキングの最後の一言で、
// 2行目の「！」のずれだけで、縁を足した後の書体の描き比べ直しが1度も走らなかった)
const placedRight = (m: TextMeasure | null | undefined, text?: string): boolean => !!m && Math.abs(sizeOf(m) - 1) <= LIMITS.size && Math.abs(m.dx) <= LIMITS.xPercent + trailingSlack(text, m.fontPx) && Math.abs(m.dy) <= LIMITS.yPercent;

const compareText = (part: string, m: TextMeasure, options: { otherColors?: string[]; plate?: boolean; text?: string; glow?: boolean } = {}): Finding[] => {
  const box = m.drawn.box;
  const cx = (((box.x0 + box.x1) / 2) / W) * 100;
  const cy = (((box.y0 + box.y1) / 2) / H) * 100;
  const width = ((box.x1 - box.x0) / W) * 100;
  const row = (what: string, reference: string, drawn: string, ok: boolean): Finding => ({ part, what, reference, drawn, result: ok ? "ok" : "different" });
  // 行の終わりの全角の「！」などは右側が空くので、半角で書いた手本とは真ん中が少しずれて見える
  const limitX = LIMITS.xPercent + trailingSlack(options.text, m.fontPx);
  const inkGap = Math.min(...[m.drawn.ink, ...(options.otherColors ?? []).map(rgbOf)].map((rgb) => colorGapRgb(white(m.ink), white(rgb))));
  const rows = [
    row("横の位置", `中心${round1(cx + m.dx)}%`, `中心${round1(cx)}%`, Math.abs(m.dx) <= limitX),
    row("縦の位置", `中心${round1(cy + m.dy)}%`, `中心${round1(cy)}%`, Math.abs(m.dy) <= LIMITS.yPercent),
    row("字の大きさ", `描いた字の${Math.round(sizeOf(m) * 100)}%`, "100%", Math.abs(sizeOf(m) - 1) <= LIMITS.size),
    row("幅", `${round1(width * m.span)}%`, `${round1(width)}%`, Math.abs(m.span - 1) * width <= 3),
    row("字の色", hexOf(m.ink), hexOf(m.drawn.ink), inkGap <= LIMITS.color),
    row("字の形(書体)", `重なりの良さ${SHAPE_PASS}以上`, `${round2(m.score)}`, m.score >= SHAPE_PASS),
  ];
  // 上下で色の変わる字は、描いた1色の字と一部しか重ならず、大きさ・縁を測り損ねる(12/16 ランキングの金の「1位」を123%・縁を暗い色と測った。
  // 手本の「1位」と「4位」は同じ大きさで、どちらも白い縁)。字の色は型が1色でしか描けないので違いのまま
  if ((m.inkSpread ?? 0) > GRADIENT_SPREAD)
    for (const r of rows) if ((r.what === "字の大きさ" || r.what === "幅") && r.result === "different") Object.assign(r, { result: "info", note: `測る誤差: 上下で色の変わる字(明るさの幅${m.inkSpread})` });
  if (!options.plate) {
    const bothEdges = m.edge && m.drawn.edge;
    // 手本で縁が見えなくても、字のすぐ外側が描いた縁と同じ色なら、縁と後ろ(明るい壁など)を見分けられないだけ(12/16 境界の精査)
    const hidden = !m.edge && m.drawn.edge && m.ring && colorGapRgb(white(m.ring), white(m.drawn.edge)) <= LIMITS.color;
    // 光のある字は、手本の縁の色に光が混ざり、描いた縁の色を変えるだけで手本の側の値が動く
    // (12/16 この症状の最後の一言2行目: 同じ手本の同じ所を #AFD9F4(3回)と #64BBE1(1回)と測った。差は約80)。両方に縁がある時の色の差は参考
    const glowMixed = options.glow && bothEdges && colorGapRgb(white(m.edge!), white(m.drawn.edge!)) > LIMITS.color;
    rows.push(
      hidden
        ? { part, what: "縁の色", reference: `縁と見分けられない(字のまわり ${hexOf(m.ring!)})`, drawn: hexOf(m.drawn.edge!), result: "info", note: "測る誤差: 手本の字のまわりが描いた縁と同じ色" }
        : glowMixed
        ? { part, what: "縁の色", reference: hexOf(m.edge!), drawn: hexOf(m.drawn.edge!), result: "info", note: "測る誤差: 光のある字は、縁の色に光が混ざる" }
        : row("縁の色", m.edge ? hexOf(m.edge) : "縁なし", m.drawn.edge ? hexOf(m.drawn.edge) : "縁なし", bothEdges ? colorGapRgb(white(m.edge!), white(m.drawn.edge!)) <= LIMITS.color : !m.edge && !m.drawn.edge)
    );
    if (bothEdges && m.edgeWidth !== null)
      rows.push(options.glow ? { part, what: "縁の太さ", reference: `${round1(m.edgeWidth)}px`, drawn: `${round1(m.drawn.edgeWidth)}px`, result: "info", note: "光と混ざるので合否に入れない" } : row("縁の太さ", `${round1(m.edgeWidth)}px`, `${round1(m.drawn.edgeWidth)}px`, Math.abs(m.edgeWidth - m.drawn.edgeWidth) <= Math.max(LIMITS.edgePx, m.drawn.edgeWidth * LIMITS.edgeRatio)));
    // 影はパターン1・2の決まりで付けたり外したりするので、数字だけ残す
    if ((m.inkSpread ?? 0) > GRADIENT_SPREAD)
      for (const r of rows) if ((r.what === "縁の色" || r.what === "縁の太さ") && r.result === "different") Object.assign(r, { result: "info", note: `測る誤差: 上下で色の変わる字(明るさの幅${m.inkSpread})` });
    if (m.below !== null) rows.push({ part, what: "影(字の下の暗さ)", reference: `${m.below}`, drawn: m.drawn.below === null ? "測れない" : `${m.drawn.below}`, result: "info", note: "影はパターン1・2の決まりで決める" });
  }
  return rows;
};

const noMatch = (part: string, best: number): Finding => ({
  part,
  what: "重なり",
  reference: "手本の画面で見つからない",
  drawn: `重なりの良さ${best}(${MIN_SCORE}以上で同じ字)`,
  result: "different",
  note: "書体・文言・行の分け方・置き場所のどれかが違う",
});

const areaOf = (overlay: TextOverlay): PxBox => {
  const box = estimateOverlayBox(overlay);
  return { x0: (box.left / 100) * W - 10, x1: (box.right / 100) * W + 10, y0: (box.top / 100) * H, y1: (box.bottom / 100) * H };
};
const FULL: PxBox = { x0: 0, y0: 0, x1: W, y1: H };
const activeAt = (item: { startOffsetSeconds?: number; durationInSeconds?: number }, seconds: number) =>
  (item.startOffsetSeconds ?? 0) <= seconds && (item.durationInSeconds === undefined || (item.startOffsetSeconds ?? 0) + item.durationInSeconds > seconds);

/** 見比べる絵の1組: made=手本の動画を素材に描いた物、plain=無地の上に描いた物。 */
type Pair = { shot: Shot; made: Raster; plain: Raster };
type Corrections = { findings: Finding[]; template: ReferenceTemplate; fixes: string[] };

/** 四角の4辺のずれ(手本 − 型。%)。はっきりした辺が無い所は null。 */
const rectShift = (reference: Raster[], drawn: Raster, box: TemplateBox, skip?: { from: number; to: number }[]) => {
  const left = ((box.xPercent - box.widthPercent / 2) / 100) * W;
  const right = ((box.xPercent + box.widthPercent / 2) / 100) * W;
  const top = ((box.yPercent - box.heightPercent / 2) / 100) * H;
  const bottom = ((box.yPercent + box.heightPercent / 2) / 100) * H;
  // 字の所を飛ばす時は、上下の辺を端の近くまで調べる(帯の真ん中はタイトルの字でほとんど埋まっている)
  const inX = skip ? Math.max(W * 0.02 - left, 0) : (right - left) * 0.15;
  const inY = (bottom - top) * 0.15;
  const one = (along: "x" | "y", at: number, from: number, to: number): number | null => {
    const size = along === "y" ? W : H;
    const reach = Math.round(size * 0.05);
    // 画面の端から端までの帯は、左右の辺が無い
    if (at < size * 0.02 || at > size * 0.98) return 0;
    const side = { along, at, from, to, ...(along === "x" && skip ? { skip } : {}) };
    const shift = edgeShift(edgeProfile(reference, side, reach), edgeProfile([drawn], side, reach), reach);
    return shift === null ? null : (shift / size) * 100;
  };
  return { left: one("y", left, top + inY, bottom - inY), right: one("y", right, top + inY, bottom - inY), top: one("x", top, left + inX, right - inX), bottom: one("x", bottom, left + inX, right - inX) };
};

const compareRect = (part: string, box: TemplateBox, shift: ReturnType<typeof rectShift>): Finding[] => {
  const edges = {
    left: box.xPercent - box.widthPercent / 2,
    right: box.xPercent + box.widthPercent / 2,
    top: box.yPercent - box.heightPercent / 2,
    bottom: box.yPercent + box.heightPercent / 2,
  };
  const names = { left: "左の辺", right: "右の辺", top: "上の辺", bottom: "下の辺" } as const;
  return (Object.keys(names) as (keyof typeof names)[]).map((key) => ({
    part,
    what: names[key],
    reference: shift[key] === null ? "はっきりした辺が見つからない" : `${round1(edges[key] + shift[key]!)}%`,
    drawn: `${round1(edges[key])}%`,
    result: shift[key] === null ? "info" : Math.abs(shift[key]!) <= LIMITS.rectPercent ? "ok" : "different",
  }));
};

/** 場面ごとに測った辺のずれの、真ん中の値(半分以上の場面で辺が見つからない辺は null)。 */
export const medianRectShift = (list: { left: number | null; right: number | null; top: number | null; bottom: number | null }[]) => {
  const mid = (values: (number | null)[]): number | null => {
    const found = values.filter((v): v is number => v !== null).sort((a, b) => a - b);
    if (found.length === 0 || found.length * 2 < values.length) return null;
    const half = Math.floor(found.length / 2);
    return found.length % 2 ? found[half] : (found[half - 1] + found[half]) / 2;
  };
  return { left: mid(list.map((s) => s.left)), right: mid(list.map((s) => s.right)), top: mid(list.map((s) => s.top)), bottom: mid(list.map((s) => s.bottom)) };
};

/**
 * 横に並べたカード同士の、上の辺・下の辺・高さ・幅のそろい(2026-12-17 ピース)。手本の辺(描いた辺+ずれ)と描いた辺の、
 * 1枚目のカードとの差を比べる。手本でそろっていて、描いた方がそろっていなければ違い。
 */
export const compareCardEvenness = (boxes: TemplateBox[], shifts: { left: number | null; right: number | null; top: number | null; bottom: number | null }[]): Finding[] => {
  const sides = (box: TemplateBox) => ({ top: box.yPercent - box.heightPercent / 2, bottom: box.yPercent + box.heightPercent / 2, width: box.widthPercent, height: box.heightPercent });
  const drawn = boxes.map(sides);
  const reference = boxes.map((box, i) => {
    const d = drawn[i];
    const s = shifts[i];
    if (!s || s.top === null || s.bottom === null) return null;
    const width = s.left !== null && s.right !== null ? d.width + s.right - s.left : null;
    return { top: d.top + s.top, bottom: d.bottom + s.bottom, height: d.height + s.bottom - s.top, width };
  });
  const findings: Finding[] = [];
  const first = reference[0];
  for (let i = 1; i < boxes.length; i++) {
    const ref = reference[i];
    if (!first || !ref) continue;
    for (const key of ["top", "bottom", "height", "width"] as const) {
      const r = ref[key] !== null && first[key] !== null ? ref[key]! - first[key]! : null;
      if (r === null) continue;
      const d = drawn[i][key] - drawn[0][key];
      const name = { top: "上の辺の差", bottom: "下の辺の差", height: "高さの差", width: "幅の差" }[key];
      findings.push({
        part: "カードの大きさのそろい",
        what: `カード${i + 1}とカード1の${name}`,
        reference: `${round1(r)}%`,
        drawn: `${round1(d)}%`,
        result: Math.abs(r - d) <= LIMITS.rectPercent ? "ok" : "different",
      });
    }
  }
  return findings;
};

export type Frames = { at: (seconds: number) => Promise<Raster> };

/** 手本で、その文字がいつまで出ているか(秒)。今の場所に重ねたまま、重なりが続く所を0.1秒まで調べる。最後まで出ていれば null。 */
const lastShown = async (frames: Frames, duration: number, from: number, shown: (raster: Raster) => boolean): Promise<number | null> => {
  const end = duration - 0.6;
  if (shown(await frames.at(end)) || shown(await frames.at(end - 1))) return null;
  let on = from;
  let off = end - 1;
  for (let t = from; t <= end - 1; t += 1) {
    const visible = shown(await frames.at(t));
    if (visible) on = t;
  }
  off = Math.min(off, on + 1);
  while (off - on > 0.1) {
    const half = (on + off) / 2;
    if (shown(await frames.at(half))) on = half;
    else off = half;
  }
  return round1(off);
};

/** 手本で、その文字がいつから出ているか(秒)。確かに出ている秒(from)から、前へたどる。 */
const firstShown = async (frames: Frames, from: number, shown: (raster: Raster) => boolean): Promise<number> => {
  let on = from;
  while (on - 0.5 > 0.1 && shown(await frames.at(on - 0.5))) on -= 0.5;
  let off = Math.max(0, on - 0.5);
  while (on - off > 0.1) {
    const half = (on + off) / 2;
    if (shown(await frames.at(half))) on = half;
    else off = half;
  }
  return round1(on);
};

/** タイトルの字の上と下に、画面の幅いっぱいに続く辺があれば、帯(位置・色・透けない度合い)として返す。 */
const findBand = (shots: Raster[], inkTop: number, inkBottom: number): NonNullable<ReferenceTemplate["title"]["band"]> | null => {
  const reach = Math.round(H * 0.03);
  const strongest = (center: number) => {
    const profile = edgeProfile(shots, { along: "x", at: center, from: W * 0.02, to: W * 0.98 }, reach);
    const k = profile.indexOf(Math.max(...profile));
    const typical = [...profile].sort((a, b) => a - b)[Math.floor(profile.length / 2)];
    return profile[k] >= 8 && profile[k] > typical * 4 ? Math.round(center) + k - reach : null;
  };
  const top = strongest(inkTop - reach - 4);
  const bottom = strongest(inkBottom + reach + 4);
  if (top === null || bottom === null) return null;
  const band = { topPercent: round1((top / H) * 100), heightPercent: round1(((bottom - top) / H) * 100) };
  const colors = shots.flatMap((shot) => measureBandByBackground(shot.pixels, W, H, band) ?? measureBand(shot.pixels, W, H, band, []) ?? []);
  if (colors.length === 0) return null;
  const rgb = [0, 1, 2].map((c) => middle(colors.map((color) => rgbOf(color.color)[c]))) as Rgb;
  return { ...band, color: hexOf(rgb), opacity: round2(middle(colors.map((color) => color.opacity))) };
};

/** 型で手本を作り直し、違いを数え、違った分だけ型を直す(1回分)。 */
const testOnce = async (params: { template: ReferenceTemplate; material: Material; texts: ReferenceTexts; frames: Frames; src: string; /** 書体を描き比べ終えた所(1つの所は1度だけ)。 */ fontsTried: Set<string>; /** 描き比べた所ごとの、使える書体で一番良い重なり。 */ fontCeiling: Map<string, number>; /** 書体を替えた所ごとの、替える前の書体と重なり(替えて悪くなったら戻す)。 */ fontSwaps: Map<string, { font: CaptionFontFamily; score: number }> }): Promise<Corrections & { pairs: Pair[] }> => {
  const { template, material, frames, src } = params;
  const next = structuredClone(template);
  const findings: Finding[] = [];
  const fixes: string[] = [];
  const blank = await drawStill(propsFor(template, material, material.shots[0], "", "none"), material.shots[0].seconds);
  const change = (text: string) => void fixes.push(text);
  const introEnd = template.title.intro?.seconds ?? 0;
  const bodyShots = material.shots.filter((shot) => shot.seconds > introEnd + 0.6);
  const pairs: Pair[] = [];

  // ----- 手本に出ているのに、型に入れ物が無い物 -----
  for (const item of missingFromTemplate(params.texts, template))
    findings.push({ part: "型に無い物", what: `「${item.text}」(横${item.xPercent}%・縦${item.yPercent}%)`, reference: `${item.shots}場面に出ている`, drawn: "型に入れ物が無い", result: "different" });
  if (template.photo)
    findings.push({ part: "写真の入れ物", what: "中身", reference: `横${template.photo.xPercent}%・縦${template.photo.yPercent}%に写真`, drawn: "用意した写真がある時だけ出す", result: "info", note: "用意した写真が無い時は何も出さない(12/16 内藤さん)" });

  // ----- タイトル -----
  const titleShots = bodyShots.length > 3 ? [bodyShots[0], bodyShots[Math.floor(bodyShots.length / 3)], bodyShots[Math.floor((bodyShots.length * 2) / 3)]] : bodyShots;
  // 言葉ごとに色を変える行は、手本の画素から読んだ印({1:言葉})が付いていることがある。字を探す時は印を外した文言
  const writtenLines = material.title.split("\n").filter(Boolean).map(plainTitle);
  if (writtenLines.length === 0) findings.push({ part: "タイトル", what: "文言", reference: "手本の場面からタイトルを読めない", drawn: `${template.title.lines.length}行`, result: "different" });
  else if (writtenLines.length !== template.title.lines.length)
    findings.push({ part: "タイトル", what: "行の数", reference: `${writtenLines.length}行`, drawn: `${template.title.lines.length}行の型`, result: "different" });
  const drawnObjects = new Map<number, { raster: Raster; props: StandardVideoProps }>();
  const objectsAt = async (shot: Shot) => {
    const had = drawnObjects.get(shot.seconds);
    if (had) return had;
    const props = propsFor(template, material, shot, "", "objects");
    const made = { raster: await drawStill(props, shot.seconds), props };
    drawnObjects.set(shot.seconds, made);
    return made;
  };
  const measureLines = async (shots: Shot[], lines: string[], pick: (overlays: TextOverlay[], line: string) => TextOverlay | undefined, hints: (Hint | undefined)[] = []) => {
    const all: TextMeasure[][] = lines.map(() => []);
    for (const shot of shots) {
      const { raster, props } = await objectsAt(shot);
      const reference = await frames.at(shot.seconds);
      lines.forEach((line, i) => {
        const overlay = pick((props.globalOverlays ?? []).filter((o) => activeAt(o, shot.seconds)), line);
        // 言葉ごとに色を変える行は、全部の色の字を拾う(行の色だけだと、有名人の3行目は「の芸能人」の4字だけで重ね、冒頭で0.39になった。12/16)
        const fills = overlay?.parts?.length ? [...new Set([overlay.color, ...overlay.parts.map((p) => p.color)])] : overlay?.color;
        const m = overlay && measureText(reference, raster, blank, areaOf(overlay), fills!, hints[i]);
        if (m) all[i].push({ ...m, fontPx: overlay.fontSizePx });
      });
    }
    return all;
  };
  /** 字の形が手本とよく重ならない所は、使える書体を全部で描き比べ、はっきり良く重なる書体があれば型をそれにする。 */
  const swapFont = async (
    part: string,
    covers: string[],
    score: number,
    current: string | undefined,
    draw: (font: CaptionFontFamily) => Promise<TextMeasure | null>,
    apply: (font: CaptionFontFamily) => void,
    aligned = false,
    /** 細めの字(Noto Sans JP の太さ400)も描き比べる所(12/17 このワードの枠の名前: 手本は中くらいの太さで、太さ900の書体より細い丸ゴシックの方が重なっていた)。 */
    thin?: { draw: () => Promise<TextMeasure | null>; apply: (on: boolean) => void }
  ) => {
    // 2026-12-15: 重なりが良く見えても、毎回すべての書体で描き比べる(丸い書体でも0.72を超えて、試さないまま残っていた)
    // 2026-12-16: 位置・大きさが合った後に、もう1度だけ描き比べる(この症状の手本で、大きさが89%ずれていた1回目の値で
    // Noto Sans JP 0.85 を選び、合った後は同じ書体で0.77・0.72だった)
    const settled = `${part}(位置が合ってから)`;
    // 前の回に替えた書体で、替える前より重ならなくなった時(見つからなくなった時)は、元の書体に戻す。位置が合ってから描き比べ直す
    // (12/16 このワードの手本のタイトルで、位置が合う前に RocknRoll One 0.57 に替え、次の回から0.31〜0.42で見つからないままだった)
    const swapped = params.fontSwaps.get(part);
    if (swapped && !aligned && score < SHAPE_PASS && score < swapped.score - 0.02) {
      params.fontSwaps.delete(part);
      apply(swapped.font);
      change(`${part}の書体を戻す ${current ?? "決まっていない"} → ${swapped.font}(替えた後の重なりの良さ ${round2(score)} が、替える前の ${round2(swapped.score)} より低い)`);
      return;
    }
    // 2026-12-29 内藤さん「全く治せない」: 描き比べた時は合格の重なりに届く書体があったのに、後の回で今の書体が届かなくなった時は、
    // もう1度だけ描き比べ直す(矯正の手本の字幕: 描き比べで Zen Maru Gothic 0.84 を選び、3回目は同じ型のまま0.77。
    // 一番良い書体の重なりが0.84のままなので、直す所も決まりの側に分ける所も無く止まっていた)
    const again = `${part}(もう一度)`;
    const stale = aligned && score < SHAPE_PASS && (params.fontCeiling.get(part) ?? 0) >= SHAPE_PASS && !params.fontsTried.has(again);
    if (stale) params.fontsTried.add(again);
    else if (aligned && params.fontsTried.has(settled)) return;
    if (!aligned && params.fontsTried.has(part)) return;
    params.fontsTried.add(part);
    if (aligned) params.fontsTried.add(settled);
    let best: { font: CaptionFontFamily; score: number; thin?: boolean } = { font: current as CaptionFontFamily, score };
    const tried: string[] = [`${current ?? "決まっていない"} ${round2(score)}`];
    for (const { value } of CAPTION_FONT_FAMILY_OPTIONS) {
      if (value === current) continue;
      const m = await draw(value).catch(() => null);
      tried.push(`${value} ${m ? m.score : "測れない"}`);
      if (m && m.score > best.score) best = { font: value, score: m.score };
    }
    if (thin) {
      const m = await thin.draw().catch(() => null);
      tried.push(`Noto Sans JP(細め400) ${m ? m.score : "測れない"}`);
      if (m && m.score > best.score) best = { font: "Noto Sans JP", score: m.score, thin: true };
    }
    console.info(`[再現テスト] ${part}の書体の描き比べ: ${tried.join("・")}`);
    for (const cover of covers) params.fontCeiling.set(cover, best.score);
    // 合格の重なり(SHAPE_PASS)を超える書体があれば、差が小さくても替える
    const crosses = best.score >= SHAPE_PASS && score < SHAPE_PASS;
    if ((best.font === current && !best.thin) || (best.score < score + 0.04 && !crosses)) return;
    // どの書体も同じ字とみなせる所(MIN_SCORE)まで重ならない時は、差は測る誤差の内なので替えない
    // (2026-12-16 看護師の手本の細いペン書きの締めで、0.33 → 0.37 の差だけで極太の書体に替わっていた)
    if (best.score < MIN_SCORE) {
      console.info(`[再現テスト] ${part}の書体: どの書体も重なりの良さが${MIN_SCORE}に届かないので替えない(一番は ${best.font} ${best.score})。使える書体に近い物が無い`);
      return;
    }
    apply(best.font);
    thin?.apply(Boolean(best.thin));
    if (current) params.fontSwaps.set(part, { font: current as CaptionFontFamily, score });
    change(`${part}の書体 ${current ?? "決まっていない"} → ${best.font}${best.thin ? "(細め400)" : ""}(重なりの良さ ${round2(score)} → ${best.score})`);
  };
  /** 型を少し変えて、1つの文字だけを描いて測る(書体の描き比べ用)。 */
  const measureChanged = async (edit: (t: ReferenceTemplate) => void, shot: Shot, line: string, hint?: Hint) => {
    const changed = structuredClone(template);
    edit(changed);
    const props = propsFor(changed, material, shot, "", "objects");
    const overlay = (props.globalOverlays ?? []).find((o) => o.text.replace(/\n/g, "") === line.replace(/\n/g, "") && activeAt(o, shot.seconds));
    const fills = overlay?.parts?.length ? [...new Set([overlay.color, ...overlay.parts.map((p) => p.color)])] : overlay?.color;
    return overlay ? measureText(await frames.at(shot.seconds), await drawStill(props, shot.seconds), blank, areaOf(overlay), fills!, hint) : null;
  };
  const byText = (overlays: TextOverlay[], line: string) => overlays.find((o) => o.text === line);
  const titleLook = (index: number) => next.title.lines[Math.min(index, next.title.lines.length - 1)];
  /** 行ごとの見た目(色・縁)を直す。 */
  const fixLook = (part: string, look: { color: string; strokeColor?: string; strokeWidthPx?: number; glowColor?: string; parts?: unknown[]; gradient?: { top: string; bottom: string } }, m: TextMeasure, plate: boolean) => {
    // 上下で色の変わる字: 手本の上3割・下3割の色で塗る(型は前は1色しか持てず、ランキングの金の「1位」の色が残っていた。12/16)
    // 上下の色が見分けられない字(白・黒の1色の字の縁のにじみで明るさの幅が出た物)には塗りを入れない
    if (process.env.REPRO_DEBUG && m.inkTop && m.inkBottom) console.info(`[再現テスト][調べ] ${part} 明るさの幅${m.inkSpread}・上${hexOf(m.inkTop)}・下${hexOf(m.inkBottom)}・内側の割合${m.innerShare}`);
    // 線の細い字(字の画素のうち、縁から3画素より内の画素が25%未満)は、書体のわずかな違いで縁の際の画素が混ざり、上下の色を測り損ねる
    // (12/16 内側の割合: ランキングの金の1位0.31〜0.40・銀の2位0.31。有名人のタイトル2行目(白い縁の黒い字)0.17で上#61615F・下#2F2F2Fと測った)
    if ((m.inkSpread ?? 0) > GRADIENT_SPREAD && (m.innerShare ?? 0) >= 0.25 && m.inkTop && m.inkBottom && colorGapRgb(m.inkTop, m.inkBottom) > LIMITS.color && !look.parts?.length) {
      const top = hexOf(m.inkTop);
      const bottom = hexOf(m.inkBottom);
      if (!look.gradient || colorGapRgb(rgbOf(look.gradient.top), m.inkTop) > LIMITS.color || colorGapRgb(rgbOf(look.gradient.bottom), m.inkBottom) > LIMITS.color) {
        change(`${part}の字の塗り ${look.gradient ? `${look.gradient.top}→${look.gradient.bottom}` : look.color} → 上${top}・下${bottom}`);
        look.gradient = { top, bottom };
      }
    }
    // 言葉ごとに色を変える行(2色の行)は、測った色が2色の混ざった色なので、行の色は直さない
    // (12/16 有名人の手本で、黒の行に赤い言葉の3行目を、混ざった色 #822E30 に書き換えていた)
    if (!look.parts?.length && colorGapRgb(white(m.ink), white(m.drawn.ink)) > LIMITS.color) {
      change(`${part}の字の色 ${look.color} → ${hexOf(m.ink)}`);
      look.color = hexOf(m.ink);
    }
    if (plate || (m.inkSpread ?? 0) > GRADIENT_SPREAD) return;
    if (m.edge && (!m.drawn.edge || colorGapRgb(white(m.edge), white(m.drawn.edge)) > LIMITS.color)) {
      // 光のある字は、縁の色と光の色が混ざって見える。描いた時の混ざり方の分を足し引きする
      const own = look.strokeColor && look.glowColor && m.drawn.edge ? rgbOf(look.strokeColor) : null;
      const color = own ? (own.map((v, c) => Math.min(255, Math.max(0, v + m.edge![c] - m.drawn.edge![c]))) as Rgb) : m.edge;
      change(`${part}の縁の色 ${look.strokeColor ?? "なし"} → ${hexOf(color)}`);
      look.strokeColor = hexOf(color);
      // 縁の無かった行は、太さも無いので描いても縁が出ない(日韓のタイトル2行目で、6回とも「縁なし」のままだった)。手本で測った太さを入れる
      // 光のある字は、測った縁の太さに光が混ざる(この症状の最後の一言で20.5pxと測り、字の形が崩れて手本で見つからなくなった。12/16)ので4px
      if (!look.strokeWidthPx) {
        look.strokeWidthPx = round1(Math.min(40, Math.max(1, look.glowColor ? 4 : (m.edgeWidth ?? 4))));
        change(`${part}の縁の太さ なし → ${look.strokeWidthPx}px`);
        return;
      }
    } else if (!m.edge && m.drawn.edge && look.strokeColor && !(m.ring && colorGapRgb(white(m.ring), white(m.drawn.edge)) <= LIMITS.color)) {
      // 手本の字のすぐ外側が描いた縁と同じ色の時は、縁があっても後ろ(明るい壁など)と見分けられないだけなので外さない
      // (12/16 有名人の手本で、白い縁を外して黒い字だけになり、手本の3行目の黒い字と取り違えた)
      change(`${part}の縁 ${look.strokeColor} → なし`);
      delete look.strokeColor;
      delete look.strokeWidthPx;
    }
    // 光のある字の縁の太さは、縁と光が混ざって測れない(境界の一覧で「参考」)ので直さない
    if (!look.glowColor && m.edge && m.drawn.edge && m.edgeWidth !== null && look.strokeWidthPx && Math.abs(m.edgeWidth - m.drawn.edgeWidth) > Math.max(LIMITS.edgePx, m.drawn.edgeWidth * LIMITS.edgeRatio)) {
      const before = look.strokeWidthPx;
      // 1回で変える幅は1.5倍まで(小さい字の縁は測り損ねやすく、2.4倍にして字の形が崩れ、手本の字を見つけられなくなった。12/16 有名人の手本)
      const ratio = Math.min(1.5, Math.max(1 / 1.5, m.edgeWidth / Math.max(1, m.drawn.edgeWidth)));
      look.strokeWidthPx = round1(Math.min(40, Math.max(1, before * ratio)));
      change(`${part}の縁の太さ ${before}px → ${look.strokeWidthPx}px`);
    }
  };
  if (writtenLines.length > 0 && titleShots.length > 0) {
    // 1行のタイトルは、AIが読んだ手本のタイトルの真ん中の近くも探す(12/16 NG習慣の手本で、型の横35.6%・手本の約50%と離れていて見つからず、帯の青を字の色と測った)
    const titleHints = writtenLines.length === 1 && material.titleAt ? [material.titleAt] : [];
    const measured = (await measureLines(titleShots, writtenLines, byText, titleHints)).map((list) => ({ list, m: combine(list) }));
    if (process.env.REPRO_DEBUG) measured.forEach(({ list }, i) => console.info(`[再現テスト][調べ] タイトル${i + 1}行目 ${list.map((m) => `重なり${m.score}・横${round2(m.dx)}・縦${round2(m.dy)}・倍${round2(sizeOf(m))}`).join(" / ")}`));
    // 手本で重なった場所が、自分の行より別の行の近くにある時は、別の行の字と取り違えている。その測りは使わない
    // (12/16 有名人の手本で、2行目が3行目の赤い字の所と重なったと測られ、型の2行目がそこへ動いて、次の回から見つからなくなった)
    const centerY = (m: TextMeasure) => (((m.drawn.box.y0 + m.drawn.box.y1) / 2) / H) * 100;
    for (const [i, entry] of measured.entries()) {
      const m = entry.m;
      if (!m) continue;
      const at = centerY(m) + m.dy;
      const nearOther = measured.some((other, k) => k !== i && other.m && Math.abs(centerY(other.m) - at) < Math.abs(centerY(m) - at));
      if (nearOther) {
        console.info(`[再現テスト] タイトル${i + 1}行目: 手本で重なった所(縦${round1(at)}%)が別の行の近くなので、取り違えとして使わない`);
        entry.m = null;
      }
    }
    // 言葉ごとに色を変える行: 手本の画素で、字ごとに色の付いた言葉か見て、テストで描くタイトルに印を付ける(型は変えない)
    // (12/16 有名人の手本の3行目「矯正モデル」が赤・「の芸能人」が黒。印が無いと全部1色で描き、冒頭の大きい字で見つからなかった)
    const markedLines = material.title.split("\n").filter(Boolean);
    let marked = false;
    for (const [i, { m }] of measured.entries()) {
      const parts = template.title.lines[i]?.parts;
      // 字ごとの色を読むには字の並びが分かれば足りるので、位置・大きさは合格の幅の2倍の内なら読む
      // (12/16 有名人の手本で、3行目の横のずれ0.9%が続いて4回目まで読めず、その間冒頭の3行目を全部黒で描いて比べ、重なり0.47〜0.57で見つかる境目を行き来した)
      const nearRight = m && Math.abs(sizeOf(m) - 1) <= LIMITS.size * 2 && Math.abs(m.dx) <= LIMITS.xPercent * 2 && Math.abs(m.dy) <= LIMITS.yPercent * 2;
      if (!parts?.length || !m || !nearRight || /\{\d+:/.test(markedLines[i] ?? "")) continue;
      const reference = await frames.at(titleShots[0].seconds);
      const chars = Array.from(writtenLines[i]);
      const em = chars.map((c) => (/[ -~｡-ﾟ]/.test(c) ? 0.55 : 1));
      const total = em.reduce((a, b) => a + b, 0);
      const box = m.drawn.box;
      // 手本での行の左端: 描いた行の真ん中を、測ったずれだけ動かし、測った倍率で広げた幅の半分だけ左
      const width = (box.x1 - box.x0) * m.sx;
      const x0 = (box.x0 + box.x1) / 2 + (m.dx / 100) * W - width / 2;
      const half = ((box.y1 - box.y0) * m.sy) / 2;
      const yc = (box.y0 + box.y1) / 2 + (m.dy / 100) * H;
      const y0 = Math.round(yc - half);
      const y1 = Math.round(yc + half);
      const partColor = rgbOf(parts[0].color);
      const baseColor = rgbOf(template.title.lines[i].color);
      let at = 0;
      const isPart = chars.map((_, k) => {
        const from = Math.round(x0 + (at / total) * width);
        at += em[k];
        const to = Math.round(x0 + (at / total) * width);
        let p = 0;
        let b = 0;
        for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++)
          for (let x = Math.max(0, from); x < Math.min(W, to); x++) {
            const idx = (y * W + x) * 3;
            const rgb: Rgb = [reference.pixels[idx], reference.pixels[idx + 1], reference.pixels[idx + 2]];
            if (colorGapRgb(rgb, partColor) < 70) p++;
            else if (colorGapRgb(rgb, baseColor) < 70) b++;
          }
        // 黒い字の所には赤い画素がほとんど無い。字のまわりの暗い縁も黒い字の色に近いので、多い方では決めず、赤い画素の割合で決める
        // (「モデル」のような線の細い字は、暗い縁の画素の方が多く、黒い字と読んでいた)
        return p >= 15 && p / Math.max(1, p + b) > 0.2;
      });
      if (!isPart.some(Boolean) || isPart.every(Boolean)) continue;
      let line = "";
      chars.forEach((c, k) => {
        if (isPart[k] && !isPart[k - 1]) line += "{1:";
        line += c;
        if (isPart[k] && !isPart[k + 1]) line += "}";
      });
      markedLines[i] = line;
      marked = true;
      console.info(`[再現テスト] タイトル${i + 1}行目の色を変える言葉を手本の画素から読んだ: ${line}`);
    }
    if (marked) material.title = markedLines.join("\n");
    measured.forEach(({ list, m }, i) => {
      const part = `タイトル${i + 1}行目`;
      if (!m) {
        findings.push(noMatch(part, Math.max(0, ...list.map((x) => x.score))));
        return;
      }
      const onBand = Boolean(template.title.band);
      // 画面の内側の線(幅8割)で縮めて描いている行は、手本の方が大きくても、大きさ・幅は決まりで違う(冒頭のタイトルと同じ。11/30)
      const capped = (m.fontPx ?? 0) > 0 && estimateTextWidthPx(writtenLines[i], m.fontPx!) >= VIDEO_WIDTH * 0.8 - 1 && sizeOf(m) > 1;
      const twoColors = Boolean(template.title.lines[i]?.parts?.length);
      findings.push(
        ...compareText(part, m, { text: writtenLines[i], glow: Boolean(titleLook(i).glowColor), otherColors: titleLook(i).parts?.map((p) => p.color), plate: onBand && !titleLook(i).strokeColor })
          .map((f) => (capped && (f.what === "字の大きさ" || f.what === "幅") && f.result === "different" ? { ...f, result: "rule" as const, note: "描く字は画面の内側の線(幅8割)に収まる大きさまで縮める決まり(11/30)" } : f))
          .map((f) => (twoColors && f.what === "字の色" && f.result === "different" ? { ...f, result: "info" as const, note: "測る誤差: 言葉ごとに色を変える行は、2色の混ざった色しか測れない" } : f))
      );
      // 測った字の色が帯の色と同じ時は、帯を字と取り違えている(直すと字が帯に溶けて見えなくなる。12/16 NG習慣の手本で青い帯の色を字の色にした)
      const bandColor = template.title.band?.color;
      const inkIsBand = Boolean(bandColor) && colorGapRgb(m.ink, rgbOf(bandColor!)) <= LIMITS.color;
      if (inkIsBand) console.info(`[再現テスト] ${part}: 測った字の色 ${hexOf(m.ink)} が帯の色 ${bandColor} と同じなので、見た目は直さない`);
      if (i < next.title.lines.length && !inkIsBand) fixLook(part, next.title.lines[i], m, onBand && !titleLook(i).strokeColor);
    });
    // 同じ色・同じ縁の行は、同じ書体にする(行ごとに別の書体を選ばない)。まとめて描き比べ、重なりの良さの平均で選ぶ
    const groups = new Map<string, number[]>();
    next.title.lines.slice(0, writtenLines.length).forEach((_, i) => {
      const line = template.title.lines[i];
      const key = `${whitenMeasured(line.color)}${whitenMeasured(line.strokeColor ?? "#000000")}`;
      const same = [...groups].find(([other]) => colorGapRgb(rgbOf(other.slice(0, 7)), rgbOf(key.slice(0, 7))) <= LIMITS.color && colorGapRgb(rgbOf(other.slice(7)), rgbOf(key.slice(7))) <= LIMITS.color);
      if (same) same[1].push(i);
      else groups.set(key, [i]);
    });
    const scoreOf = (i: number) => measured[i].m?.score ?? Math.max(0, ...measured[i].list.map((x) => x.score));
    // 冒頭だけ大きく出るタイトルは、同じ書体で大きく描く。冒頭の字も描き比べに入れる
    // (12/16 有名人の手本で、いつもの所の小さい字だけで 0.5 → 0.55 の Zen Kaku Gothic New に替え、冒頭の3行目が 0.57 → 0.37 になり見つからなくなった)
    const introShot: Shot | null = template.title.intro ? { ...material.shots[0], seconds: round2(Math.min(introEnd * 0.6, introEnd - 0.2)), caption: "", topic: "" } : null;
    for (const rows of groups.values()) {
      const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
      const introNow = introShot ? await Promise.all(rows.map(async (i) => (await measureChanged(() => {}, introShot, writtenLines[i]))?.score ?? 0)) : [];
      await swapFont(
        `タイトル${rows.map((i) => i + 1).join("・")}行目`,
        rows.flatMap((i) => [`タイトル${i + 1}行目`, `冒頭のタイトル${i + 1}行目`]),
        mean([...rows.map(scoreOf), ...introNow]),
        template.title.lines[rows[0]].fontFamily,
        async (font) => {
          const list: TextMeasure[] = [];
          const scores: number[] = [];
          const edit = (t: ReferenceTemplate) => rows.forEach((k) => void (t.title.lines[k].fontFamily = font));
          for (const i of rows) {
            const m = await measureChanged(edit, titleShots[0], writtenLines[i]);
            if (m) list.push(m);
            if (m) scores.push(m.score);
            if (introShot) scores.push((await measureChanged(edit, introShot, writtenLines[i]))?.score ?? 0);
          }
          return list.length === rows.length ? { ...list[0], score: round2(mean(scores)) } : null;
        },
        (font) => rows.forEach((i) => void (next.title.lines[i].fontFamily = font)),
        rows.every((i) => placedRight(measured[i].m))
      );
    }
    const good = measured.flatMap(({ m }, i) => (m ? [{ m, i }] : []));
    // 縦書きの列のタイトル: 列ごとに、測ったずれの分だけ位置と大きさを直す(12/16 インプラントの手本で、列の位置を直す所が無く2回で止まった)
    if (good.length > 0 && template.title.columns?.length) {
      for (const { m, i } of good) {
        const column = next.title.columns![i];
        if (!column) continue;
        const s = sizeOf(m);
        if (Math.abs(m.dx) <= LIMITS.xPercent && Math.abs(m.dy) <= LIMITS.yPercent && Math.abs(s - 1) <= LIMITS.size) continue;
        const before = `横${round1(column.xPercent)}%・上端${round1(column.topPercent)}%・${column.fontSizePx}px`;
        // 縦書きの列は上端で持っているので、字が大きくなった分の半分だけ上端を上げる
        const heightPercent = ((m.drawn.box.y1 - m.drawn.box.y0) / H) * 100;
        column.xPercent = round2(column.xPercent + m.dx);
        column.topPercent = round2(column.topPercent + m.dy - (heightPercent * (s - 1)) / 2);
        column.fontSizePx = Math.round(Math.min(220, Math.max(24, column.fontSizePx * s)));
        change(`タイトル${i + 1}列目 ${before} → 横${round1(column.xPercent)}%・上端${round1(column.topPercent)}%・${column.fontSizePx}px`);
      }
    }
    if (good.length > 0 && !template.title.columns?.length) {
      const sizes = good.map(({ m }) => sizeOf(m));
      const base = sizes[0];
      // 画面の内側の線(幅8割)に当たっている行があると、全体の大きさを上げても描く字は大きくならない。
      // その時は、当たっていない行だけを行ごとの倍率で直す(12/16 ランキングの手本で、1行目が109%のまま「48px → 48px」を繰り返した)
      const atCap = good.filter(({ m, i }) => (m.fontPx ?? 0) > 0 && estimateTextWidthPx(writtenLines[i], m.fontPx!) >= VIDEO_WIDTH * 0.8 - 1);
      if (atCap.length > 0 && good.length > atCap.length) {
        for (const { m, i } of good) {
          const line = next.title.lines[i];
          if (!line || atCap.some((c) => c.i === i) || Math.abs(sizeOf(m) - 1) <= LIMITS.size) continue;
          const before = line.sizeScale ?? 1;
          line.sizeScale = round2(Math.min(2, Math.max(0.5, before * sizeOf(m))));
          change(`タイトル${i + 1}行目の大きさの倍率 ${before} → ${line.sizeScale}(${atCap.map((c) => c.i + 1).join("・")}行目が画面の内側の線に当たっているので、行ごとに直す)`);
        }
      } else if (sizes.some((s) => Math.abs(s - 1) > LIMITS.size / 2)) {
        const before = next.title.fontSizePx;
        // 画面の内側の線(幅8割)に当たって縮めて描いた行は、縮めた後の大きさに掛ける
        // (12/16 このワードの手本の1行の長いタイトルで、89pxを縮めて描いていたのに 89px × 81% = 72px にして、前より大きくなり帯からはみ出した)
        const lead = good[0];
        const fitted = lead.m.fontPx! * Math.min(1, (VIDEO_WIDTH * 0.8) / Math.max(1, estimateTextWidthPx(writtenLines[lead.i], lead.m.fontPx!)));
        next.title.fontSizePx = Math.round(Math.min(160, Math.max(24, (fitted / (template.title.lines[lead.i]?.sizeScale ?? 1)) * base)));
        good.forEach(({ m, i }) => {
          const line = next.title.lines[i];
          if (!line || i === good[0].i) return;
          const ratio = round2(((line.sizeScale ?? 1) * sizeOf(m)) / base);
          if (Math.abs(ratio - (line.sizeScale ?? 1)) > 0.02) line.sizeScale = ratio;
        });
        const widest = Math.max(...good.map(({ m }) => (((m.drawn.box.x1 - m.drawn.box.x0) * m.span) / W) * 100));
        next.title.maxWidthPercent = round1(Math.min(96, Math.max(next.title.maxWidthPercent, widest + 3)));
        if (sizes.some((s) => Math.abs(s - 1) > LIMITS.size)) change(`タイトルの字の大きさ ${before}px → ${next.title.fontSizePx}px${next.title.lines.some((l) => l.sizeScale) ? `(行ごとの倍率 ${next.title.lines.map((l) => l.sizeScale ?? 1).join("・")})` : ""}`);
      }
      const dx = good.reduce((sum, { m }) => sum + m.dx, 0) / good.length;
      const dy = good.reduce((sum, { m }) => sum + m.dy, 0) / good.length;
      const moved = good.some(({ m }) => Math.abs(m.dx) > LIMITS.xPercent || Math.abs(m.dy) > LIMITS.yPercent);
      const before = { x: next.title.xPercent, y: next.title.yPercent };
      // 許しの内のずれは動かさない(12/16 ランキングの手本で、許しの内の小さなずれを毎回黙って足し込み、4回目に行ごとのずれ
      // ±0.54%が入って、5回目から1行目が手本の別の所に重なり、重なりの良さが0.92 → 0.73になった。直した所の記録にも出ていなかった)
      if (moved) {
        next.title.xPercent = round2(next.title.xPercent + dx);
        next.title.yPercent = round2(next.title.yPercent + dy);
        const shift = writtenLines.map((_, i) => {
          const old = template.title.lineShift?.[i] ?? { xPercent: 0, yPercent: 0 };
          const m = good.find((g) => g.i === i)?.m;
          return m ? { xPercent: round2(old.xPercent + m.dx - dx), yPercent: round2(old.yPercent + m.dy - dy) } : old;
        });
        if (shift.some((s) => Math.abs(s.xPercent) > 0.3 || Math.abs(s.yPercent) > 0.2)) next.title.lineShift = shift;
      }
      if (moved) change(`タイトルの位置 横${round1(before.x)}%・縦${round1(before.y)}% → 横${round1(next.title.xPercent)}%・縦${round1(next.title.yPercent)}%${next.title.lineShift ? `(行ごとのずれ ${next.title.lineShift.map((s) => `横${round1(s.xPercent)}・縦${round1(s.yPercent)}`).join("・")})` : ""}`);
    }
    // 消える時: 手本で、いつまで出ているか
    const lead = good[0];
    if (lead) {
      // 手本でタイトルが読めた最初の場面で測る(途中から出るタイトルは、本文の最初の場面には無い)
      const titleSeen = params.texts.filter((item) => item.part === "title").map((item) => item.seconds);
      const shot = titleShots.find((candidate) => titleSeen.some((seconds) => Math.abs(seconds - candidate.seconds) < 0.05)) ?? titleShots[0];
      const { raster, props } = await objectsAt(shot);
      const overlay = byText((props.globalOverlays ?? []).filter((o) => activeAt(o, shot.seconds)), writtenLines[lead.i]);
      const glyphs = overlay && glyphsOf(raster, blank, areaOf(overlay), overlay.color);
      if (glyphs) {
        // 今の場所に重ねて測るため、手本の場所へずらしてから比べる
        const fixed = { dx: (lead.m.dx / 100) * W, dy: (lead.m.dy / 100) * H };
        const score = (reference: Raster) => alignAround(reference, glyphs, fixed, lead.m);
        const gone = await lastShown(frames, material.duration, shot.seconds, (reference) => score(reference) >= lead.m.score * 0.6);
        const drawnEnd = template.title.hideBeforeEndSeconds ? material.duration - template.title.hideBeforeEndSeconds : overlay?.durationInSeconds ? (overlay.startOffsetSeconds ?? 0) + overlay.durationInSeconds : null;
        const label = (value: number | null) => (value === null ? "最後まで出ている" : `${round1(value)}秒で消える`);
        const same = gone === null ? drawnEnd === null : drawnEnd !== null && Math.abs(drawnEnd - gone) <= LIMITS.seconds;
        findings.push({ part: "タイトル", what: "消える時", reference: label(gone), drawn: label(drawnEnd), result: same ? "ok" : "different" });
        if (!same) {
          if (gone === null) {
            delete next.title.hideBeforeEndSeconds;
            delete next.title.seconds;
          } else next.title.hideBeforeEndSeconds = round1(material.duration - gone);
          change(`タイトルが消える時 ${label(drawnEnd)} → ${label(gone)}`);
        }
        // 出始める時(2026-12-17 ピース: 有名人の手本は、0.6秒・1.8秒の場面にタイトルが無く、3秒から出ていたのに測っていなかった)。
        // 手本の文言でタイトルが最初に読めた場面が、一番早い場面より後なら、そこから前へたどる
        if (!template.title.intro) {
          const titleTimes = params.texts.filter((item) => item.part === "title").map((item) => item.seconds);
          const firstTitle = titleTimes.length > 0 ? Math.min(...titleTimes) : null;
          const earliest = Math.min(...params.texts.map((item) => item.seconds));
          if (firstTitle !== null) {
            const found = firstTitle > earliest + 0.05 ? await firstShown(frames, firstTitle, (reference) => score(reference) >= lead.m.score * 0.6) : 0;
            const appear = found < 0.3 ? 0 : round1(found);
            const drawnStart = template.title.startSeconds ?? 0;
            const sameStart = Math.abs(appear - drawnStart) <= LIMITS.seconds;
            const startLabel = (value: number) => (value === 0 ? "冒頭から出ている" : `${round1(value)}秒から出る`);
            findings.push({ part: "タイトル", what: "出始める時", reference: startLabel(appear), drawn: startLabel(drawnStart), result: sameStart ? "ok" : "different" });
            if (!sameStart) {
              if (appear === 0) delete next.title.startSeconds;
              else next.title.startSeconds = appear;
              change(`タイトルが出始める時 ${startLabel(drawnStart)} → ${startLabel(appear)}`);
            }
          }
        }
      }
    }
  }
  // 冒頭だけ大きく出るタイトル
  if (template.title.intro && writtenLines.length > 0) {
    const shot: Shot = { ...material.shots[0], seconds: round2(Math.min(introEnd * 0.6, introEnd - 0.2)), caption: "", topic: "" };
    const lists = await measureLines([shot], writtenLines, byText);
    const measured = lists.map((list) => combine(list) ?? null);
    if (process.env.REPRO_DEBUG) lists.forEach((list, i) => console.info(`[再現テスト][調べ] 冒頭のタイトル${i + 1}行目 ${list.map((m) => `重なり${m.score}・横${round2(m.dx)}・縦${round2(m.dy)}・倍${round2(sizeOf(m))}`).join(" / ") || "描いた字が見つからない"}`));
    // 手本で重なった場所が別の行の近くにある時は、取り違えとして使わない(いつもの所のタイトルと同じ)
    {
      const centerOf = (m: TextMeasure) => (((m.drawn.box.y0 + m.drawn.box.y1) / 2) / H) * 100;
      const wrong = measured.map((m, i) => {
        if (!m) return false;
        const at = centerOf(m) + m.dy;
        return measured.some((other, k) => k !== i && other && Math.abs(centerOf(other) - at) < Math.abs(centerOf(m) - at));
      });
      wrong.forEach((bad, i) => {
        if (!bad) return;
        console.info(`[再現テスト] 冒頭のタイトル${i + 1}行目: 手本で重なった所が別の行の近くなので、取り違えとして使わない`);
        measured[i] = null;
      });
    }
    const good = measured.flatMap((m, i) => (m ? [{ m, i }] : []));
    // 置く文字は、見積もった幅が画面の8割に収まる大きさまで縮めて描く(画面の内側の線の決まり 11/30)。
    // その上限に当たっている行は、手本の方が大きくても、大きさ・幅は決まりで違う(型を大きくしても描く字は変わらない)
    const capped = writtenLines.map((line, i) => (measured[i]?.fontPx ?? 0) > 0 && estimateTextWidthPx(line, measured[i]!.fontPx!) >= VIDEO_WIDTH * 0.8 - 1);
    // 冒頭の字は、いつもの所の字を大きくした物(手本も同じ字)。縁の色・太さは、いつもの所の同じ行で合っていれば、
    // 冒頭で違って見えるのは後ろ(暗い服など)で縁を測り損ねた誤差として数えない(12/16 有名人の手本で、白い縁が「縁なし」と測れた)
    const usualOk = (i: number, what: string) => findings.some((f) => f.part === `タイトル${i + 1}行目` && f.what === what && f.result !== "different");
    measured.forEach((m, i) => {
      if (!m) findings.push(noMatch(`冒頭のタイトル${i + 1}行目`, Math.max(0, ...lists[i].map((x) => x.score))));
      else
        findings.push(
          ...compareText(`冒頭のタイトル${i + 1}行目`, m, { otherColors: titleLook(i).parts?.map((p) => p.color) })
            .filter((f) => f.result !== "info")
            .map((f) => (capped[i] && sizeOf(m) > 1 && (f.what === "字の大きさ" || f.what === "幅") && f.result === "different" ? { ...f, result: "rule" as const, note: "描く字は画面の内側の線(幅8割)に収まる大きさまで縮める決まり(11/30)" } : f))
            // 言葉ごとに色を変える行は、2色の混ざった色しか測れない(いつもの所のタイトルと同じ)
            .map((f) => (template.title.lines[i]?.parts?.length && f.what === "字の色" && f.result === "different" ? { ...f, result: "info" as const, note: "測る誤差: 言葉ごとに色を変える行は、2色の混ざった色しか測れない" } : f))
            .map((f) => ((f.what === "縁の色" || f.what === "縁の太さ") && f.result === "different" && usualOk(i, f.what) ? { ...f, result: "info" as const, note: "測る誤差: いつもの所の同じ行では合っている(冒頭は同じ字を大きくした物)" } : f))
        );
    });
    // 冒頭の大きい字で形が合わない行は、冒頭の場面でも使える書体を全部描いて、一番良い重なりを測る
    // (書体はいつもの所の行と同じ物を使うので替えない。どれも届かなければ決まりの側に分ける。12/16 内藤さん「A」)
    for (const [i, m] of measured.entries()) {
      const part = `冒頭のタイトル${i + 1}行目`;
      // 大きさ・位置がずれている間に測ると、書体の差でなく置き方の差を測ってしまうので、合ってから測る
      const placedRight = m && Math.abs(sizeOf(m) - 1) <= LIMITS.size && Math.abs(m.dx) <= LIMITS.xPercent && Math.abs(m.dy) <= LIMITS.yPercent;
      if (!m || !placedRight || m.score >= SHAPE_PASS || params.fontsTried.has(part)) continue;
      params.fontsTried.add(part);
      let top = { score: m.score, font: template.title.lines[i]?.fontFamily };
      for (const { value } of CAPTION_FONT_FAMILY_OPTIONS) {
        const other = await measureChanged((t) => void (t.title.lines[i].fontFamily = value), shot, writtenLines[i]).catch(() => null);
        if (other && other.score > top.score) top = { score: other.score, font: value };
      }
      console.info(`[再現テスト] ${part}の書体: 使える書体で一番良い重なり ${top.font} ${top.score}(今 ${template.title.lines[i]?.fontFamily} ${m.score})`);
      params.fontCeiling.set(part, top.score);
    }
    if (good.length > 0) {
      const intro = next.title.intro!;
      // 画面の内側の線で縮めて描いている行は、手本の方が大きく測れる(有名人の冒頭1行目1.12倍)ので、全体の大きさを決める時には使わない
      // (12/16 ほかの行が測れなかった回に、その行だけで冒頭全体を98px → 105pxにして、2・3行目が見つからなくなった)
      // 縮めて描いている行がある時は、冒頭の字の大きさはその行の幅で決まり、全体の大きさを変えても描く字は変わらない
      // (12/16 有名人の冒頭で 98 → 93 → 88px と下げても2行目は95%のまま)。その時は全体の大きさは変えず、行ごとの倍率で直す
      const sized = good.filter(({ m, i }) => !(capped[i] && sizeOf(m) > 1));
      const s = capped.some(Boolean) ? 1 : sized.length > 0 ? middle(sized.map(({ m }) => sizeOf(m))) : 1;
      const dx = middle(good.map(({ m }) => m.dx));
      const dy = good.reduce((sum, { m }) => sum + m.dy, 0) / good.length;
      if (Math.abs(s - 1) > LIMITS.size || Math.abs(dx) > LIMITS.xPercent || Math.abs(dy) > LIMITS.yPercent) {
        const before = `${intro.fontSizePx}px・縦${round1(intro.yPercent)}%`;
        next.title.intro = { ...intro, xPercent: round2(intro.xPercent + dx), yPercent: round2(intro.yPercent + dy), fontSizePx: Math.round(Math.min(220, intro.fontSizePx * s)) };
        change(`冒頭のタイトル ${before} → ${next.title.intro.fontSizePx}px・縦${round1(next.title.intro.yPercent)}%`);
      }
      // 行ごとの大きさ・縁の太さ(手本の冒頭で、行ごとに違う時)
      const scales = writtenLines.map((_, i) => intro.lineScales?.[i] ?? 1);
      const strokes = writtenLines.map((_, i) => intro.strokeScales?.[i] ?? 1);
      let lineChanged = false;
      // 行ごとの縦のずれ(全体の位置を直さない回だけ。全体が合格の幅の中で、1行だけ端に寄っている時)
      const movedAll = Math.abs(s - 1) > LIMITS.size || Math.abs(dx) > LIMITS.xPercent || Math.abs(dy) > LIMITS.yPercent;
      const lineDy = writtenLines.map((_, i) => intro.lineDy?.[i] ?? 0);
      if (!movedAll && good.length >= 2)
        for (const { m, i } of good)
          if (Math.abs(m.dy) > LIMITS.yPercent * 0.75) {
            lineDy[i] = round2(lineDy[i] + m.dy);
            lineChanged = true;
          }
      for (const { m, i } of good) {
        const r = sizeOf(m) / s;
        if (good.length >= 2 && Math.abs(r - 1) > LIMITS.size && !(capped[i] && r > 1)) {
          scales[i] = round2(Math.min(2, Math.max(0.5, scales[i] * r)));
          lineChanged = true;
        }
        // 縁の太さは冒頭の場面では直さない。冒頭の字はいつもの所の字を大きくした物で、縁もいつもの所の行で直せば同じ倍率で入る。
        // 冒頭で違って見えるのは後ろ(暗い服など)で測り損ねた物(境界の一覧)(12/16 有名人の冒頭で、縁の太さの倍率を0.5にして、
        // 2行目の重なりが0.67 → 0.50、3行目が0.57 → 0.49に下がり、見つからなくなった)。前の型の倍率は消す
        if (strokes.some((v) => v !== 1)) {
          strokes.fill(1);
          lineChanged = true;
        }
      }
      if (lineChanged) {
        change(`冒頭のタイトルの行ごとの大きさ ${(intro.lineScales ?? writtenLines.map(() => 1)).join("・")} → ${scales.join("・")}、縁の太さ ${(intro.strokeScales ?? writtenLines.map(() => 1)).join("・")} → ${strokes.join("・")}`);
        next.title.intro = { ...next.title.intro!, lineScales: scales, strokeScales: strokes, ...(lineDy.some((v) => v !== 0) ? { lineDy } : {}) };
      }
    }
  }

  // ----- ふつうの字幕 -----
  const plate = template.caption.style === "pill";
  const measureCaption = async (t: ReferenceTemplate, shot: Shot) => {
    const drawn = await drawStill(propsFor(t, material, shot, "", "caption"), shot.seconds);
    const fill = plainCaptionLook(t.caption, nearestCaptionColor).textColor;
    const glyphs = glyphsOf(drawn, blank, FULL, fill);
    // 字を見分ける色は、描いた見た目の色(見た目の種類で描いた時は、その種類の色)
    return { m: measureText(await frames.at(shot.seconds), drawn, blank, FULL, fill, shot.captionAt), rows: glyphs ? rowsOf(glyphs.ink) : 0 };
  };
  const nearType = (m: TextMeasure | null) => !!m && m.score >= MIN_SCORE && colorGapRgb(white(m.ink), white(rgbOf(template.caption.textColor))) <= LIMITS.color;
  // 型の字幕の見た目の種類(手本が字幕ごとに見た目を変えていた時)。生成では字幕ごとにAIが種類を選ぶので、
  // いつもの見た目で重ならない場面は、種類のどれかで重なるかも見る(2026-12-16 有名人の手本は字幕の見た目が5種類あり、全部いつもの見た目で比べていた)
  const variants = template.caption.variants ?? [];
  const withVariant = (t: ReferenceTemplate, k: number): ReferenceTemplate => {
    const variant = variants[k];
    return { ...t, caption: { ...t.caption, textColor: variant.textColor, accentColor: variant.edgeColor ?? t.caption.accentColor, fontFamily: variant.fontFamily, style: t.caption.style === "pill" ? "outline" : t.caption.style } };
  };
  const measureBest = async (shot: Shot): Promise<{ m: TextMeasure | null; rows: number; variant?: number }> => {
    const plain = await measureCaption(template, shot);
    if ((plain.m?.score ?? 0) >= MIN_SCORE || variants.length === 0) return plain;
    let best: { m: TextMeasure | null; rows: number; variant?: number } = plain;
    for (const k of variants.keys()) {
      const made = await measureCaption(withVariant(template, k), shot);
      if ((made.m?.score ?? 0) > (best.m?.score ?? 0)) best = { ...made, variant: k };
    }
    return (best.m?.score ?? 0) >= MIN_SCORE ? best : plain;
  };
  const captions: { shot: Shot; m: TextMeasure | null; rows: number; variant?: number }[] = [];
  for (const shot of material.shots.filter((x) => x.caption).slice(0, 7)) captions.push({ shot, ...(await measureBest(shot)) });
  // AIが強調と答えた字幕のうち、手本の画面で測った色がふつうの字幕の色と同じ物は、ふつうの字幕(マウスピースの手本で、全部を強調と答えた)
  if (captions.filter(({ m }) => nearType(m)).length < 3)
    for (const shot of material.shots.filter((x) => x.emphasis)) {
      const as = { ...shot, caption: shot.emphasis };
      const made = await measureCaption(template, as);
      if (nearType(made.m)) captions.push({ shot: as, ...made });
    }
  const captionShots = captions.map(({ shot }) => shot);
  // 手本にふつうの字幕が無い時は、比べる物が無いだけで違いではない(12/16 境界の精査)。字幕の見た目を確かめられていないことは残す
  if (captionShots.length === 0) findings.push({ part: "字幕", what: "文言", reference: "選んだ場面に、ふつうの字幕が出ていない", drawn: "-", result: "info", note: "手本にふつうの字幕が無いので、字幕の見た目は手本で確かめられていない" });
  else {
    const measures: TextMeasure[] = [];
    const lineCounts: string[] = [];
    let wrapped = 0;
    for (const { shot, m, rows } of captions) {
      const wanted = shot.caption.split("\n").length;
      if (rows !== wanted) wrapped++;
      lineCounts.push(`${shot.seconds}秒 手本${wanted}行・描いた${rows}行`);
      if (m) measures.push(m);
    }
    // 色・書体は、いつもの見た目で重なった場面だけで見る(種類で重なった場面は、その種類の色を見る)
    const mainMeasures = captions.flatMap(({ m: one, variant }) => (one && variant === undefined ? [one] : []));
    const mainLook = combine(mainMeasures);
    const m = mainLook ?? combine(measures);
    const matched = measures.filter((x) => x.score >= MIN_SCORE).length;
    for (const k of variants.keys()) {
      const mv = combine(captions.flatMap(({ m: one, variant }) => (one && variant === k ? [one] : [])));
      if (!mv) continue;
      const own = withVariant(template, k).caption;
      const rows = compareText(`字幕(見た目${k + 1})`, mv, {}).filter((row) => row.what === "字の色" || row.what === "縁の色");
      // 2026-12-29 MASAKIさんの決め: 字幕の色は話す人ごとの色固定。型には字幕の色を含めないので、見た目の種類の色も数えず、直さない
      if (!plate) {
        findings.push(...rows.map((row) => ({ ...row, result: "info" as const, note: SPEAKER_COLOR_NOTE })));
        continue;
      }
      findings.push(...rows);
      const variant = next.caption.variants![k];
      if (colorGapRgb(white(mv.ink), white(rgbOf(own.textColor))) > LIMITS.color) {
        change(`字幕(見た目${k + 1})の字の色 ${variant.textColor} → ${hexOf(mv.ink)}`);
        variant.textColor = hexOf(mv.ink);
      }
      if (mv.edge && variant.edgeColor && colorGapRgb(white(mv.edge), white(rgbOf(variant.edgeColor))) > LIMITS.color) {
        change(`字幕(見た目${k + 1})の縁の色 ${variant.edgeColor} → ${hexOf(mv.edge)}`);
        variant.edgeColor = hexOf(mv.edge);
      }
    }
    // 2027-01-01 MASAKIさんの決め: 行の分け方の違いは「記録だけ」。門では止めない(違う場面は info で残す)
    findings.push({ part: "字幕", what: "行の分け方", reference: lineCounts.join(" / "), drawn: `${lineCounts.length}場面のうち${lineCounts.length - wrapped}場面が同じ行数`,
      ...(wrapped * 2 > lineCounts.length ? { result: "info" as const, note: "記録だけ: 字幕の行の分け方(2027-01-01 MASAKIさんの決め)" } : { result: "ok" as const }) });
    if (!m || matched * 2 < measures.length) findings.push(noMatch("字幕", measures.length > 0 ? middle(measures.map((x) => x.score)) : 0));
    const mainCaptions = captions.filter(({ variant }) => variant === undefined);
    const typical = mainCaptions.find(({ m: one }) => one?.score === (measures.length > 0 ? middle(measures.map((x) => x.score)) : -1)) ?? mainCaptions[0] ?? captions[0];
    // 書体の良し悪しは、字の形の合否と同じ測り方で決める(2026-12-29: 合否は一番よく重なった場面の値、描き比べは真ん中の値の1場面で、
    // 描き比べで0.84の書体を選んでも合否は0.77になることがあった)。今の書体でよく重なった3場面で描き、一番良い値で比べる
    const fontShots = mainCaptions
      .filter(({ m: one }) => one)
      .sort((a, b) => b.m!.score - a.m!.score)
      .slice(0, 3)
      .map(({ shot }) => shot);
    const leadScore = (list: (TextMeasure | null)[]) => list.reduce<TextMeasure | null>((a, b) => (b && (!a || b.score > a.score) ? b : a), null);
    if (mainCaptions.length > 0)
      await swapFont(
        "字幕",
        ["字幕"],
        fontShots.length > 0 ? (mainLook?.score ?? 0) : measures.length > 0 ? middle(measures.map((x) => x.score)) : 0,
        template.caption.fontFamily,
        async (font) => {
          const changed = { ...template, caption: { ...template.caption, fontFamily: font } };
          if (fontShots.length === 0) return (await measureCaption(changed, typical.shot)).m;
          const list: (TextMeasure | null)[] = [];
          for (const shot of fontShots) list.push((await measureCaption(changed, shot)).m);
          return leadScore(list);
        },
        (font) => void (next.caption.fontFamily = font),
        placedRight(m)
      );
    if (m) {
      // いつもの見た目で重なった場面が無い時は、色・縁・字の形は見た目の種類の所で見たので、位置と大きさだけにする
      const rows = compareText("字幕", m, { plate }).filter((row) => mainLook || !["字の色", "縁の色", "縁の太さ", "字の形(書体)"].includes(row.what));
      // 色は、型の色が手本と合っていて、5色に寄せる決まりで変わっただけなら「決まりで違う」にする
      const colorRow = rows.find((row) => row.what === "字の色");
      const typeRight = colorGapRgb(white(m.ink), white(rgbOf(template.caption.textColor))) <= LIMITS.color;
      if (colorRow?.result === "different" && typeRight) Object.assign(colorRow, { result: "rule", note: "型の色は手本と同じ。通常テロップは決めた5色のうち近い色にする決まり(12/7)" });
      const edgeRow = rows.find((row) => row.what === "縁の色");
      const edgeRight = m.edge !== null && colorGapRgb(white(m.edge), white(rgbOf(template.caption.accentColor))) <= LIMITS.color;
      if (edgeRow?.result === "different" && edgeRight) Object.assign(edgeRow, { result: "rule", note: "型の縁は手本と同じ。色の付いた通常テロップの縁は白にする決まり(12/7)" });
      // 2026-12-29 MASAKIさんの決め: 板でない字幕の色は話す人ごとの色固定(縁は白)。手本との違いに数えず、型の色も直さない
      // (型の字幕の色のデータは消さずに残す)。話す人ごとの決まった色かは、書き出しの前後の確かめ(precheck・render_vs_reference・回4)で見る
      if (!plate)
        for (const row of rows) if (row.what === "字の色" || row.what === "縁の色") Object.assign(row, { result: "info", note: SPEAKER_COLOR_NOTE });
      findings.push(...rows);
      if (plate && mainLook && !typeRight) {
        change(`字幕の字の色 ${template.caption.textColor} → ${hexOf(m.ink)}`);
        next.caption.textColor = hexOf(m.ink);
      }
      const s = sizeOf(m);
      if (Math.abs(s - 1) > LIMITS.size / 2) {
        const before = next.caption.sizeScale ?? 1;
        next.caption.sizeScale = round2(Math.min(2, Math.max(0.5, before * s)));
        if (Math.abs(s - 1) > LIMITS.size) change(`字幕の字の大きさの倍率 ${before} → ${next.caption.sizeScale}`);
      }
      // 描いた字幕のうち、手本の幅が一番広い物が入る幅にする
      const widest = Math.max(...measures.filter((x) => x.score >= MIN_SCORE).map((x) => (((x.drawn.box.x1 - x.drawn.box.x0) * x.sx) / W) * 100)) + 3;
      if (!plate && widest > next.caption.maxWidthPercent) {
        change(`字幕の幅の上限 ${next.caption.maxWidthPercent}% → ${round1(Math.min(96, widest))}%`);
        next.caption.maxWidthPercent = round1(Math.min(96, widest));
      }
      const before = { x: next.caption.xPercent, y: next.caption.topPercent };
      next.caption.xPercent = round2(next.caption.xPercent + m.dx);
      next.caption.topPercent = round2(next.caption.topPercent + m.dy);
      if (next.caption.bottomPercent !== undefined) next.caption.bottomPercent = round2(next.caption.bottomPercent + m.dy);
      if (Math.abs(m.dx) > LIMITS.xPercent || Math.abs(m.dy) > LIMITS.yPercent) change(`字幕の位置 横${round1(before.x)}%・上端${round1(before.y)}% → 横${round1(next.caption.xPercent)}%・上端${round1(next.caption.topPercent)}%`);
      if (!plate && m.edge && m.edgeWidth !== null && Math.abs(m.edgeWidth - m.drawn.edgeWidth) > Math.max(LIMITS.edgePx, m.drawn.edgeWidth * LIMITS.edgeRatio)) {
        const old = next.caption.strokeScale ?? 1;
        next.caption.strokeScale = round2(Math.min(4, Math.max(0.2, (old * m.edgeWidth) / Math.max(1, m.drawn.edgeWidth))));
        change(`字幕の縁の太さの倍率 ${old} → ${next.caption.strokeScale}`);
      }
    }
    if (plate && template.caption.box) {
      const shot = captionShots[0];
      const drawn = await drawStill(propsFor(template, material, shot, "", "caption"), shot.seconds);
      const box: TemplateBox = { xPercent: template.caption.xPercent, yPercent: template.caption.topPercent + template.caption.box.heightPercent / 2, widthPercent: template.caption.box.widthPercent, heightPercent: template.caption.box.heightPercent };
      const shift = rectShift(await Promise.all(captionShots.slice(0, 5).map((s) => frames.at(s.seconds))), drawn, box);
      findings.push(...compareRect("字幕の板", box, shift));
      const l = shift.left ?? 0;
      const r = shift.right ?? 0;
      if (Math.abs(l) > LIMITS.rectPercent || Math.abs(r) > LIMITS.rectPercent) {
        next.caption.box = { ...next.caption.box!, widthPercent: round1(box.widthPercent + r - l) };
        next.caption.maxWidthPercent = next.caption.box.widthPercent;
        next.caption.xPercent = round2(box.xPercent + (l + r) / 2);
        change(`字幕の板の幅 ${box.widthPercent}% → ${next.caption.box.widthPercent}%`);
      }
      const t = shift.top ?? 0;
      const b = shift.bottom ?? 0;
      if (Math.abs(t) > LIMITS.rectPercent || Math.abs(b) > LIMITS.rectPercent) {
        next.caption.box = { ...next.caption.box!, heightPercent: round1(box.heightPercent + b - t) };
        next.caption.topPercent = round2(template.caption.topPercent + t);
        change(`字幕の板の縦 上端${round1(template.caption.topPercent)}%・高さ${box.heightPercent}% → 上端${round1(next.caption.topPercent)}%・高さ${next.caption.box.heightPercent}%`);
      }
    }
  }

  // ----- 帯・カード・枠 -----
  const rectFrames = async () => Promise.all(bodyShots.slice(0, 8).map((shot) => frames.at(shot.seconds)));
  if (!template.title.band && !template.title.columns?.length && bodyShots.length >= 3 && writtenLines.length > 0) {
    const { raster, props } = await objectsAt(bodyShots[0]);
    const boxes = writtenLines.flatMap((line) => {
      const overlay = byText((props.globalOverlays ?? []).filter((o) => activeAt(o, bodyShots[0].seconds)), line);
      const glyphs = overlay && glyphsOf(raster, blank, areaOf(overlay), overlay.color);
      return glyphs ? [glyphs.box] : [];
    });
    const found = boxes.length > 0 ? findBand(await rectFrames(), Math.min(...boxes.map((box) => box.y0)), Math.max(...boxes.map((box) => box.y1))) : null;
    if (found) {
      findings.push({ part: "タイトルの帯", what: "有無", reference: `縦${found.topPercent}〜${round1(found.topPercent + found.heightPercent)}%・${found.color}`, drawn: "型に帯が無い", result: "different" });
      next.title.band = found;
      change(`タイトルの帯 なし → 縦${found.topPercent}〜${round1(found.topPercent + found.heightPercent)}%・${found.color}(透けない度合い${found.opacity})`);
    }
  }
  if (template.title.band && bodyShots.length > 0) {
    const band = template.title.band;
    const { raster, props } = await objectsAt(bodyShots[0]);
    const box: TemplateBox = { xPercent: band.xPercent ?? 50, yPercent: band.topPercent + band.heightPercent / 2, widthPercent: band.widthPercent ?? 100, heightPercent: band.heightPercent };
    // 帯の上に載った字(タイトル)の下の端を、帯の下の辺と取り違えないよう、字のある横の範囲は飛ばして測る
    // (2026-12-15 ランキングで、2行目の字の下の端14.3%を帯の下の辺にして、帯を7.8%から6.5%に縮めていた。手本の帯は15.7%まで)
    const reachPx = H * 0.05;
    const skip = (props.globalOverlays ?? [])
      .filter((overlay) => activeAt(overlay, bodyShots[0].seconds))
      .map(areaOf)
      .filter((area) => area.y1 >= ((band.topPercent / 100) * H) - reachPx && area.y0 <= (((band.topPercent + band.heightPercent) / 100) * H) + reachPx)
      .map((area) => ({ from: area.x0, to: area.x1 }));
    const shift = rectShift(await rectFrames(), raster, box, skip);
    findings.push(...compareRect("タイトルの帯", box, shift).filter((f) => band.widthPercent !== undefined || /上|下/.test(f.what)));
    const t = shift.top ?? 0;
    const b = shift.bottom ?? 0;
    const l = band.widthPercent ? (shift.left ?? 0) : 0;
    const r = band.widthPercent ? (shift.right ?? 0) : 0;
    if ([t, b, l, r].some((v) => Math.abs(v) > LIMITS.rectPercent)) {
      next.title.band = { ...band, topPercent: round1(band.topPercent + t), heightPercent: round1(Math.max(1, band.heightPercent + b - t)), ...(band.widthPercent ? { widthPercent: round1(band.widthPercent + r - l), xPercent: round1((band.xPercent ?? 50) + (l + r) / 2) } : {}) };
      change(`タイトルの帯 上端${band.topPercent}%・高さ${band.heightPercent}% → 上端${next.title.band.topPercent}%・高さ${next.title.band.heightPercent}%`);
    }
  }
  if (template.kind === "compare" && template.compare && bodyShots.length > 0) {
    const withCards = bodyShots.filter((shot) => shot.names.length >= 2);
    const shots = withCards.length >= 3 ? withCards : bodyShots;
    const { raster } = await objectsAt(shots[0]);
    const references = await Promise.all(shots.slice(0, 8).map((shot) => frames.at(shot.seconds)));
    const count = Math.max(2, material.cardNames.length);
    const cardBoxes = templateCardBoxes(template.compare, count);
    // 横に並べたカードは、場面ごとに辺を測り、真ん中の値を取る(2026-12-17 日韓: 8場面の画素を平均してから測ると、
    // 一部の場面だけに重なる赤い丸・話題の札の白を辺と取り違え、手本では同じ高さ(上端60.4%)の2枚を58.1%と59.7%と測った。
    // 型にカードごとのずれが入り、日本のカードだけ高さが約7%大きく描かれた)。縦に積んだ箱は今まで通り
    const perShot = !template.compare.boxes?.length;
    const shifts = cardBoxes.map((box, i) => {
      const shift = perShot ? medianRectShift(references.map((reference) => rectShift([reference], raster, box))) : rectShift(references, raster, box);
      findings.push(...compareRect(`カード${i + 1}`, box, shift));
      return shift;
    });
    // カード同士の大きさのそろい: 手本のカードの上下の辺がそろっていれば、描いたカードもそろっていること
    if (perShot && cardBoxes.length >= 2) findings.push(...compareCardEvenness(cardBoxes, shifts));
    const row = { ...template.compare.row };
    const avg = (values: (number | null)[]) => {
      const list = values.filter((v): v is number => v !== null);
      return list.length > 0 ? list.reduce((a, b) => a + b, 0) / list.length : 0;
    };
    const t = avg(shifts.map((s) => s.top));
    const b = avg(shifts.map((s) => s.bottom));
    const l = shifts[0].left ?? 0;
    const r = shifts[shifts.length - 1].right ?? 0;
    const gap = shifts[0].right !== null && shifts[1].left !== null ? shifts[1].left - shifts[0].right : 0;
    const stackedBoxes = template.compare.boxes;
    if (stackedBoxes?.length) {
      // 縦に積んだ箱は、箱ごとに、測ったずれの分だけ動かす
      const moved = stackedBoxes.map((box, i) => {
        const shift = shifts[i];
        const [st, sb, sl, sr] = [shift?.top ?? 0, shift?.bottom ?? 0, shift?.left ?? 0, shift?.right ?? 0];
        if (![st, sb, sl, sr].some((v) => Math.abs(v) > LIMITS.rectPercent)) return box;
        const top = box.yPercent - box.heightPercent / 2 + st;
        const bottom = box.yPercent + box.heightPercent / 2 + sb;
        const left = box.xPercent - box.widthPercent / 2 + sl;
        const right = box.xPercent + box.widthPercent / 2 + sr;
        const next = { xPercent: round2((left + right) / 2), yPercent: round2((top + bottom) / 2), widthPercent: round2(right - left), heightPercent: round2(bottom - top) };
        change(`箱${i + 1} 縦${round1(box.yPercent - box.heightPercent / 2)}〜${round1(box.yPercent + box.heightPercent / 2)}%・横${round1(box.xPercent - box.widthPercent / 2)}〜${round1(box.xPercent + box.widthPercent / 2)}% → 縦${round1(top)}〜${round1(bottom)}%・横${round1(left)}〜${round1(right)}%`);
        return next;
      });
      next.compare = { ...next.compare!, boxes: moved };
    } else if ([t, b, l, r, gap].some((v) => Math.abs(v) > LIMITS.rectPercent)) {
      const before = `左${round1(row.leftPercent)}〜右${round1(row.rightPercent)}%・縦${round1(row.yPercent - row.heightPercent / 2)}〜${round1(row.yPercent + row.heightPercent / 2)}%・すき間${round1(row.gapPercent)}%`;
      row.leftPercent = round1(row.leftPercent + l);
      row.rightPercent = round1(row.rightPercent + r);
      row.gapPercent = round1(Math.max(0, row.gapPercent + gap));
      row.yPercent = round2(row.yPercent + (t + b) / 2);
      row.heightPercent = round2(row.heightPercent + b - t);
      next.compare = { ...next.compare!, row };
      change(`カードの並び ${before} → 左${row.leftPercent}〜右${row.rightPercent}%・縦${round1(row.yPercent - row.heightPercent / 2)}〜${round1(row.yPercent + row.heightPercent / 2)}%・すき間${row.gapPercent}%`);
    } else {
      // 並び全体は合っていて、カードごとに辺がずれている時(日韓の手本で、左右のカードの上の辺が58.1%と59.7%): カードごとのずれで直す
      // 2026-12-29 内藤さん「全く治せない」: カード同士のそろい(差)が違う時は、1枚ごとのずれが許しの内でも動かす
      // (矯正の手本で、カード1の右の辺 +0.4%・カード2の右の辺 -0.5% と1枚ずつは許しの内で、幅の差 -0.9% が直らないまま止まった)
      // 動かすのは、違っていたそろいの辺だけ(幅なら左右)。合っている辺まで小さく動かすと、赤い丸などを辺と取り違えて測り直しがぶれた
      const evenWrong = findings.filter((f) => f.part === "カードの大きさのそろい" && f.result === "different").map((f) => f.what);
      const evenSides = new Set<string>(
        evenWrong.flatMap((what) => (what.endsWith("幅の差") ? ["left", "right"] : what.endsWith("高さの差") ? ["top", "bottom"] : what.endsWith("上の辺の差") ? ["top"] : what.endsWith("下の辺の差") ? ["bottom"] : []))
      );
      shifts.forEach((shift, i) => {
        const keys = (["top", "bottom", "left", "right"] as const).filter((k) => shift[k] !== null && Math.abs(shift[k]!) > (evenSides.has(k) ? 0.1 : LIMITS.rectPercent));
        if (keys.length === 0) return;
        const cards: NonNullable<NonNullable<ReferenceTemplate["compare"]>["cards"]> = next.compare!.cards?.length ? next.compare!.cards : Array.from({ length: shifts.length }, () => ({}));
        next.compare = { ...next.compare!, cards };
        if (!cards[i]) return;
        const edges = { ...(cards[i].edges ?? {}) };
        for (const k of keys) edges[k] = round2((edges[k] ?? 0) + shift[k]!);
        cards[i].edges = edges;
        change(`カード${i + 1}の辺のずれ ${keys.map((k) => `${k} ${round1(edges[k]!)}%`).join("・")}`);
      });
    }
    // カードの名前
    if (material.cardNames.length >= 2) {
      const measured = (await measureLines(shots.slice(0, 2), material.cardNames, byText)).map((list) => ({ list, m: combine(list) }));
      const onTag = Boolean(template.compare.cards?.some((card) => card.nameBand));
      // 名前の書体も、ほかの所と同じく全部の書体で描き比べる(12/16 看護師の手本のカード1の名前が0.76〜0.79で、0.8の境目を回ごとに行き来した)
      const nameShot = shots[0];
      await swapFont(
        "カードの名前",
        material.cardNames.map((_, i) => `カード${i + 1}の名前`),
        // 名前は全部のカードで1つの書体なので、一番低いカードの重なりで比べる
        Math.min(...measured.map(({ list, m }) => m?.score ?? Math.max(0, ...list.map((x) => x.score)))),
        template.compare.name.look.fontFamily,
        async (font) => {
          const list: TextMeasure[] = [];
          for (const name of material.cardNames) {
            const m = await measureChanged((t) => void (t.compare!.name.look.fontFamily = font), nameShot, name);
            if (m) list.push(m);
          }
          return list.length === material.cardNames.length ? { ...list[0], score: round2(Math.min(...list.map((m) => m.score))) } : null;
        },
        (font) => void (next.compare!.name.look.fontFamily = font),
        measured.every(({ m }) => placedRight(m))
      );
      measured.forEach(({ list, m }, i) => (m ? findings.push(...compareText(`カード${i + 1}の名前`, m, { plate: onTag }).filter((f) => f.result !== "info")) : findings.push(noMatch(`カード${i + 1}の名前`, Math.max(0, ...list.map((x) => x.score))))));
      const good = measured.flatMap(({ m }) => (m ? [m] : []));
      if (good.length > 0) {
        const name = next.compare!.name;
        const s = middle(good.map(sizeOf));
        const dy = middle(good.map((m) => m.dy));
        if (Math.abs(s - 1) > LIMITS.size) {
          change(`カードの名前の大きさ ${name.fontSizePx}px → ${Math.round(good[0].fontPx! * s)}px`);
          name.fontSizePx = Math.round(Math.min(140, good[0].fontPx! * s));
        }
        // カードごとの大きさ: 真ん中で直した後に残る差を、カードの倍率で直す
        if (measured.length >= 2) {
          measured.forEach(({ m }, i) => {
            if (!m) return;
            // この回で全体の大きさを直す時は、直した後に残る比。直さない時は、そのままの比(4位の97%が、真ん中との比では許しの内に入り直らなかった)
          const r = Math.abs(s - 1) > LIMITS.size ? sizeOf(m) / s : sizeOf(m);
            if (Math.abs(r - 1) <= LIMITS.size) return;
            const cards: NonNullable<NonNullable<ReferenceTemplate["compare"]>["cards"]> = next.compare!.cards?.length ? next.compare!.cards : material.cardNames.map(() => ({}));
            next.compare!.cards = cards;
            if (!cards[i]) return;
            const before = cards[i].nameScale ?? 1;
            cards[i].nameScale = round2(Math.min(1.5, Math.max(0.67, before * r)));
            change(`カード${i + 1}の名前の大きさの倍率 ${before} → ${cards[i].nameScale}`);
          });
        }
        const dx = middle(good.map((m) => m.dx));
        // 箱の外の札: 箱の左上の角からのずれで持っている(箱が動いた分は引く)
        if (name.at) {
          const ax = dx - (stackedBoxes?.length ? l : 0);
          const ay = dy - (stackedBoxes?.length ? t : 0);
          if (Math.abs(ax) > LIMITS.xPercent || Math.abs(ay) > LIMITS.yPercent) {
            const before = `横${round1(name.at.dxPercent)}%・縦${round1(name.at.dyPercent)}%`;
            name.at = { dxPercent: round2(name.at.dxPercent + ax), dyPercent: round2(name.at.dyPercent + ay) };
            change(`札の名前の所(箱の左上から) ${before} → 横${round1(name.at.dxPercent)}%・縦${round1(name.at.dyPercent)}%`);
          }
        }
        // 縦の位置は、カードの下の辺からの高さで持っている(下の辺が動いた分も足す)
        const fromBottom = name.fromBottomPercent + b - dy;
        if (!name.at && (Math.abs(dy) > LIMITS.yPercent || Math.abs(b) > LIMITS.rectPercent)) {
          change(`カードの名前の高さ(下の辺から) ${round1(name.fromBottomPercent)}% → ${round1(fromBottom)}%`);
          name.fromBottomPercent = round2(Math.max(0.5, fromBottom));
        }
        measured.forEach(({ m }, i) => {
          if (!m || colorGapRgb(white(m.ink), white(m.drawn.ink)) <= LIMITS.color) return;
          const cards: NonNullable<NonNullable<ReferenceTemplate["compare"]>["cards"]> = next.compare!.cards?.length ? next.compare!.cards : material.cardNames.map(() => ({}));
          next.compare!.cards = cards;
          if (cards[i]) cards[i].nameColor = hexOf(m.ink);
          change(`カード${i + 1}の名前の色 → ${hexOf(m.ink)}`);
        });
        const lead = good[0];
        if (lead.edge && (!lead.drawn.edge || colorGapRgb(white(lead.edge), white(lead.drawn.edge)) > LIMITS.color)) {
          change(`カードの名前の縁の色 ${name.look.strokeColor ?? "なし"} → ${hexOf(lead.edge)}`);
          name.look.strokeColor = hexOf(lead.edge);
        }
      }
    }
    // 縦に積んだ箱の中の言葉(箱ごとに)
    const contentText = next.compare!.contentText;
    if (stackedBoxes?.length && contentText) {
      const sizes: number[] = [];
      for (const i of stackedBoxes.keys()) {
        const withText = shots.filter((shot) => shot.contents?.[i]?.text).slice(0, 3);
        if (withText.length === 0) continue;
        const list: TextMeasure[] = [];
        for (const shot of withText) list.push(...(await measureLines([shot], [shot.contents![i].text], byText, [shot.contents![i].at]))[0]);
        const m = combine(list);
        if (!m) {
          findings.push(noMatch(`箱${i + 1}の中の言葉`, Math.max(0, ...list.map((x) => x.score))));
          continue;
        }
        findings.push(...compareText(`箱${i + 1}の中の言葉`, m).filter((f) => f.result !== "info"));
        sizes.push(m.fontPx! * sizeOf(m));
        if (i === 0) fixLook("箱の中の言葉", contentText.look, m, false);
      }
      if (sizes.length > 0 && Math.abs(middle(sizes) / contentText.fontSizePx - 1) > LIMITS.size) {
        change(`箱の中の言葉の大きさ ${contentText.fontSizePx}px → ${Math.round(middle(sizes))}px`);
        contentText.fontSizePx = Math.round(Math.min(160, middle(sizes)));
      }
    }
    // 話題の見出し
    const topicShots = shots.filter((shot) => shot.topic && !shot.topic.includes("\n")).sort((a, b) => [...b.topic].length - [...a.topic].length).slice(0, 4);
    if (template.compare.topic && topicShots.length > 0) {
      const list: TextMeasure[] = [];
      for (const shot of topicShots) list.push(...(await measureLines([shot], [shot.topic.replace(/\n/g, "")], byText, [shot.topicAt]))[0]);
      const m = combine(list);
      const topic = next.compare!.topic!;
      const onBand = Boolean(topic.look.bandColor);
      await swapFont("話題の見出し", ["話題の見出し"], m?.score ?? Math.max(0, ...list.map((x) => x.score)), topic.look.fontFamily, (font) => measureChanged((t) => void (t.compare!.topic!.look.fontFamily = font), topicShots[0], topicShots[0].topic, topicShots[0].topicAt), (font) => void (topic.look.fontFamily = font), placedRight(m));
      if (!m) findings.push(noMatch("話題の見出し", Math.max(0, ...list.map((x) => x.score))));
      else {
        // 見出しの横の位置は、文字の長さで変わる手本がある。縦・大きさ・色を比べる
        findings.push(...compareText("話題の見出し", m, { plate: onBand }).filter((f) => f.result !== "info"));
        const s = sizeOf(m);
        const before = `${topic.fontSizePx}px・横${round1(topic.xPercent)}%・縦${round1(topic.yPercent)}%`;
        if (Math.abs(s - 1) > LIMITS.size || Math.abs(m.dx) > LIMITS.xPercent || Math.abs(m.dy) > LIMITS.yPercent) {
          topic.fontSizePx = Math.round(Math.min(140, m.fontPx! * s));
          topic.xPercent = round2(topic.xPercent + m.dx);
          topic.yPercent = round2(topic.yPercent + m.dy);
          change(`話題の見出し ${before} → ${topic.fontSizePx}px・横${round1(topic.xPercent)}%・縦${round1(topic.yPercent)}%`);
        }
        fixLook("話題の見出し", topic.look, m, onBand);
      }
    }
  }
  if (template.kind === "ranking" && template.frames && bodyShots.length > 0) {
    const count = Math.min(10, Math.max(2, material.frameCount >= 2 ? material.frameCount : template.frames.defaultCount));
    const boxes = templateFrameBoxes(template.frames, count);
    const { raster } = await objectsAt(bodyShots[0]);
    const references = await rectFrames();
    const shifts = boxes.map((box, i) => {
      const shift = rectShift(references, raster, box);
      findings.push(...compareRect(`枠${i + 1}`, box, shift));
      return shift;
    });
    const list = (key: "left" | "right") => shifts.flatMap((s) => (s[key] !== null ? [s[key]!] : []));
    const l = list("left").length > 0 ? middle(list("left")) : 0;
    const r = list("right").length > 0 ? middle(list("right")) : 0;
    // 枠は全部同じ横の所に並べるので、真ん中が合っていれば、一部の枠だけの左右の辺のずれは測る誤差
    // (12/16 NG習慣の手本で、すぐ右に白衣のある枠3・4の右の辺だけ 0.9% ずれ、ほかの3つは合っていた)
    if (shifts.length >= 3)
      for (const [key, what, mid] of [["left", "左の辺", l], ["right", "右の辺", r]] as const) {
        if (Math.abs(mid) > LIMITS.rectPercent || list(key).length < 3) continue;
        for (const row of findings) if (/^枠\d+$/.test(row.part) && row.what === what && row.result === "different") Object.assign(row, { result: "info", note: "測る誤差: ほかの枠の辺は合っている(枠は全部同じ横の所に並べる)" });
      }
    // 1つ目の枠の上の辺だけが、ほかの枠の上の辺と逆の向きに1%より大きくずれている時は、上にある物(タイトルの帯)の辺と取り違えている
    // (12/16 ランキングの手本で、枠1の上の辺を直すたびに 16.6% → 15.2% → 13.9% と上へ逃げた。手本の枠1の上の辺は約17.5%)
    const otherTops = shifts.slice(1).flatMap((s) => (s.top !== null ? [s.top] : []));
    const topConfused = shifts[0].top !== null && otherTops.length >= 2 && Math.sign(shifts[0].top) !== Math.sign(middle(otherTops)) && Math.abs(shifts[0].top - middle(otherTops)) > 1;
    if (topConfused) {
      const row = findings.find((f) => f.part === "枠1" && f.what === "上の辺");
      if (row) Object.assign(row, { result: "info", note: "測る誤差: ほかの枠の上の辺と逆の向きにずれている(上のタイトルの帯の辺と取り違え)" });
    }
    const t = topConfused ? 0 : (shifts[0].top ?? 0);
    const b = shifts[shifts.length - 1].bottom ?? 0;
    // 枠と枠のすき間: 内側の辺(上の枠の下の辺と、下の枠の上の辺)のずれの差の真ん中
    // (12/16 ランキングの手本は、すき間約1.8%・型は約1%で、内側の辺が直らないまま残っていた)
    const gaps = shifts.slice(0, -1).flatMap((s, i) => (s.bottom !== null && shifts[i + 1].top !== null ? [shifts[i + 1].top! - s.bottom] : []));
    const g = gaps.length > 0 ? middle(gaps) : 0;
    const gapFix = Math.abs(g) > LIMITS.rectPercent && !([l, r, t, b].some((v) => Math.abs(v) > LIMITS.rectPercent));
    if (gapFix) {
      const frame = next.frames!;
      const before = frame.gapPercent;
      frame.gapPercent = round2(Math.max(0, frame.gapPercent + g));
      frame.maxHeightPercent = round2((frame.bottomPercent - frame.topPercent - frame.gapPercent * (count - 1)) / count);
      change(`枠のすき間 ${round1(before)}% → ${round1(frame.gapPercent)}%`);
    }
    if ([l, r, t, b].some((v) => Math.abs(v) > LIMITS.rectPercent)) {
      const frame = next.frames!;
      const before = `横${round1(frame.xPercent)}%・幅${round1(frame.widthPercent)}%・縦${round1(frame.topPercent)}〜${round1(boxes[boxes.length - 1].yPercent + boxes[0].heightPercent / 2)}%`;
      frame.xPercent = round2(frame.xPercent + (l + r) / 2);
      frame.widthPercent = round2(frame.widthPercent + r - l);
      frame.topPercent = round2(frame.topPercent + t);
      frame.bottomPercent = round2(boxes[boxes.length - 1].yPercent + boxes[0].heightPercent / 2 + b);
      frame.maxHeightPercent = round2((frame.bottomPercent - frame.topPercent - frame.gapPercent * (count - 1)) / count);
      change(`枠の並び ${before} → 横${round1(frame.xPercent)}%・幅${round1(frame.widthPercent)}%・縦${round1(frame.topPercent)}〜${round1(frame.bottomPercent)}%`);
    } else if (!gapFix) {
      // 並び全体とすき間は合っていて、枠ごとに上下の辺がずれている時(手本の枠の高さが1つずつ違う。12/20 NG習慣の手本は上から11.0・12.9・14.9・13.4・12.8%):
      // 枠ごとのずれで直す(測る誤差に印を付けた辺は動かさない)
      const frame = next.frames!;
      const edges = boxes.map((_, i) => ({ ...(frame.edges?.[i] ?? {}) }));
      const moved: string[] = [];
      shifts.forEach((shift, i) => {
        for (const [key, what] of [["top", "上の辺"], ["bottom", "下の辺"]] as const) {
          const v = shift[key];
          const row = findings.find((f) => f.part === `枠${i + 1}` && f.what === what);
          if (v === null || Math.abs(v) <= LIMITS.rectPercent || row?.result !== "different") continue;
          edges[i][key] = round2((edges[i][key] ?? 0) + v);
          moved.push(`枠${i + 1}の${what} ${round1(v)}%`);
        }
      });
      if (moved.length > 0) {
        frame.edges = edges;
        change(`枠ごとの辺のずれ ${moved.join("・")}`);
      }
    }
    // 番号の無い手本(NG習慣)は番号を比べない。番号の代わりの枠の言葉(このワード)は、その言葉を比べる
    if (!template.frames.number.hidden) {
    const labels = boxes.map((_, i) => frameNumberText(template.frames!, i));
    // 枠ごとの言葉は、その枠で項目を言う前の場面だけで測る(言った後は手本でも消えている)
    // 冒頭の場面も使う(このワードの枠1は1.8秒で項目を言うので、言う前は0.6秒の場面だけ)
    const wordShots = (i: number) => material.shots.filter((shot) => !shot.frameNames?.[i]).slice(0, 2);
    const measured = template.frames.number.texts?.length
      ? await Promise.all(labels.map(async (label, i) => (await measureLines(wordShots(i), [label], byText))[0] ?? [])).then((lists) => lists.map((items) => ({ items, m: combine(items) })))
      : (await measureLines(bodyShots.slice(0, 2), labels, byText)).map((items) => ({ items, m: combine(items) }));
    // 番号の書体: 順位ごとの見た目は同じ書体にして、まとめて描き比べる
    await swapFont(
      "枠の番号",
      labels.map((_, i) => `枠${i + 1}の番号`),
      middle(measured.map(({ items, m }) => m?.score ?? Math.max(0, ...items.map((x) => x.score)))),
      template.frames.number.looks[0]?.fontFamily,
      async (font) => {
        const list: TextMeasure[] = [];
        for (const [i, label] of labels.entries()) {
          const shot = template.frames!.number.texts?.length ? wordShots(i)[0] : bodyShots[0];
          if (!shot) continue;
          const m = await measureChanged((t) => t.frames!.number.looks.forEach((look) => void (look.fontFamily = font)), shot, label);
          if (m) list.push(m);
        }
        return list.length > 0 ? { ...list[0], score: middle(list.map((m) => m.score)) } : null;
      },
      (font) => next.frames!.number.looks.forEach((look) => void (look.fontFamily = font)),
      measured.every(({ m }) => placedRight(m))
    );
    // 枠の言葉の手本で、比べる場面の始めからもう項目を言った後の枠は、比べられる場面が無い(このワードの枠1は1.8秒で言っている)
    const unseen = (i: number) => Boolean(template.frames!.number.texts?.length) && wordShots(i).length === 0;
    const numberStrays = strayMeasures(measured.map(({ m }) => m));
    measured.forEach(({ items, m }, i) =>
      unseen(i)
        ? undefined
        : m
          ? findings.push(...compareText(`枠${i + 1}の番号`, m).filter((f) => f.result !== "info").map((f) => (numberStrays.has(i) && f.result === "different" ? { ...f, result: "info" as const, note: STRAY_NOTE } : f)))
          : findings.push(noMatch(`枠${i + 1}の番号`, Math.max(0, ...items.map((x) => x.score))))
    );
    for (const i of numberStrays) measured[i] = { ...measured[i], m: null };
    console.info(`[再現テスト] 枠の番号の字の明るさの幅: ${measured.map(({ m }, i) => `${i + 1}位 ${m?.inkSpread ?? "-"}・縦のずれ ${m ? round2(m.dy) : "-"}`).join(" / ")}`);
    // 上下で色の変わる番号(金・銀)は大きさを測り損ねるので、大きさ・位置は1色の番号で直す
    const flat = measured.flatMap(({ m }, i) => (m && (m.inkSpread ?? 0) <= GRADIENT_SPREAD ? [{ m, i }] : []));
    const good = flat.length > 0 ? flat : measured.flatMap(({ m }, i) => (m ? [{ m, i }] : []));
    if (good.length > 0) {
      const s = middle(good.map(({ m }) => sizeOf(m)));
      const number = next.frames!.number;
      if (Math.abs(s - 1) > LIMITS.size) {
        change(`枠の番号の大きさ ${number.fontSizePx}px → ${Math.round(good[0].m.fontPx! * s)}px`);
        number.fontSizePx = Math.round(Math.min(140, good[0].m.fontPx! * s));
        // 測った大きさで描く(枠の高さの4割で頭打ちになり、ランキングの手本で123%のまま直らなかった)
        number.measuredSize = true;
      }
      // 位置: 枠の左下の決まった所からのずれ(順位ごとの真ん中)
      // 順位ごとの大きさ: 真ん中で直した後に残る差を、順位の倍率で直す(上下で色の変わる番号は大きさを測り損ねるので入れない)
      if (good.length >= 2) {
        const scales = labels.map((_, i) => number.scales?.[i] ?? 1);
        let changed = false;
        for (const { m, i } of good) {
          // この回で全体の大きさを直す時は、直した後に残る比。直さない時は、そのままの比(4位の97%が、真ん中との比では許しの内に入り直らなかった)
          const r = Math.abs(s - 1) > LIMITS.size ? sizeOf(m) / s : sizeOf(m);
          if (Math.abs(r - 1) <= LIMITS.size) continue;
          scales[i] = round2(Math.min(1.5, Math.max(0.67, scales[i] * r)));
          changed = true;
        }
        if (changed) {
          change(`枠の番号の順位ごとの大きさ ${(number.scales ?? labels.map(() => 1)).join("・")} → ${scales.join("・")}`);
          number.scales = scales;
        }
      }
      // 位置は全部の順位の真ん中で直す(上下で色の変わる番号も、1色の番号と同じ向きにずれていた。12/16 ランキングの手本で全部の番号が0.3〜0.8%下)
      const all = measured.flatMap(({ m }) => (m ? [m] : []));
      const ndx = middle(all.map((m) => m.dx));
      const ndy = middle(all.map((m) => m.dy));
      if (Math.abs(ndx) > LIMITS.xPercent || Math.abs(ndy) > LIMITS.yPercent) {
        const before = `横${round1(number.dxPercent ?? 0)}%・縦${round1(number.dyPercent ?? 0)}%`;
        number.dxPercent = round2((number.dxPercent ?? 0) + ndx);
        number.dyPercent = round2((number.dyPercent ?? 0) + ndy);
        change(`枠の番号のずれ(枠の左下から) ${before} → 横${round1(number.dxPercent)}%・縦${round1(number.dyPercent)}%`);
      } else {
        // 全体の真ん中は合っていて、一部の順位の縦の位置だけずれている時は、順位ごとのずれで直す(12/20 このワードの手本の枠4の言葉 72% / 72.6%)
        const dys = labels.map((_, i) => number.dys?.[i] ?? 0);
        const moved = measured.flatMap(({ m }, i) => (m && Math.abs(m.dy) > LIMITS.yPercent ? [i] : []));
        for (const i of moved) dys[i] = round2(dys[i] + measured[i].m!.dy);
        if (moved.length > 0) {
          number.dys = dys;
          change(`枠の番号の順位ごとの縦のずれ ${moved.map((i) => `枠${i + 1} ${round1(dys[i])}%`).join("・")}`);
        }
      }
      // 順位ごとの見た目は別々に持つ(足りない順位は最後の見た目を写す。4位と5位が同じ見た目を共有し、4位の直しで5位の縁が揺れていた。12/16)
      while (number.looks.length < labels.length && number.looks.length > 0) number.looks.push(structuredClone(number.looks[number.looks.length - 1]));
      // 見た目(色・塗り・縁)は全部の順位で直す。上下で色の変わる番号は fixLook の中で塗りを上下2色にし、縁は直さない
      // (12/16 1色の番号だけに絞っていたので、金の「1位」の塗りが一度も入らず、色の違いが残っていた)
      measured.forEach(({ m }, i) => {
        if (m && i < number.looks.length) fixLook(`枠${i + 1}の番号`, number.looks[i], m, false);
      });
    }
    }
    // 枠の上・下に出す項目の名前(NG習慣の手本の「A4」〜「BL1」。12/16)
    const frameLabel = template.frames.label;
    // 番号の代わりの枠の言葉の手本(このワード)は、項目を言った後の場面ごとに、枠の上の名前を測る
    const tagged = template.frames.number.texts?.length
      ? labels0(boxes.length).flatMap((i) => {
          const name = bodyShots.map((shot) => shot.frameNames?.[i] ?? "").find(Boolean);
          return name ? [{ name, shots: bodyShots.filter((shot) => shot.frameNames?.[i] === name).slice(0, 2) }] : [];
        })
      : material.cardNames.map((name) => ({ name, shots: bodyShots.slice(0, 2) }));
    if (frameLabel.position && tagged.length >= 2) {
      const names = tagged.map((item) => item.name);
      const measured: { list: TextMeasure[]; m: TextMeasure | null }[] = [];
      for (const item of tagged) {
        const list = (await measureLines(item.shots, [item.name], byText))[0] ?? [];
        measured.push({ list, m: combine(list) });
      }
      await swapFont(
        "枠の名前",
        names.map((_, i) => `枠${i + 1}の名前`),
        Math.min(...measured.map(({ list, m }) => m?.score ?? Math.max(0, ...list.map((x) => x.score)))),
        frameLabel.look.fontFamily,
        async (font) => {
          const list: TextMeasure[] = [];
          for (const item of tagged) {
            const m = await measureChanged((t) => void (t.frames!.label.look.fontFamily = font), item.shots[0], item.name);
            if (m) list.push(m);
          }
          return list.length === names.length ? { ...list[0], score: round2(Math.min(...list.map((m) => m.score))) } : null;
        },
        (font) => void (next.frames!.label.look.fontFamily = font),
        measured.every(({ m }) => placedRight(m)),
        {
          draw: async () => {
            const list: TextMeasure[] = [];
            for (const item of tagged) {
              const m = await measureChanged((t) => void Object.assign(t.frames!.label.look, { fontFamily: "Noto Sans JP", fontWeight: 400 }), item.shots[0], item.name);
              if (m) list.push(m);
            }
            return list.length === names.length ? { ...list[0], score: round2(Math.min(...list.map((m) => m.score))) } : null;
          },
          apply: (on) => {
            if (on) next.frames!.label.look.fontWeight = 400;
            else delete next.frames!.label.look.fontWeight;
          },
        }
      );
      const nameStrays = strayMeasures(measured.map(({ m }) => m));
      measured.forEach(({ list, m }, i) =>
        m
          ? findings.push(
              ...compareText(`枠${i + 1}の名前`, m, { glow: Boolean(frameLabel.look.glowColor) })
                .filter((f) => f.result !== "info")
                .map((f) => (nameStrays.has(i) && f.result === "different" ? { ...f, result: "info" as const, note: STRAY_NOTE } : f))
            )
          : findings.push(noMatch(`枠${i + 1}の名前`, Math.max(0, ...list.map((x) => x.score))))
      );
      for (const i of nameStrays) measured[i] = { ...measured[i], m: null };
      const good = measured.flatMap(({ m }) => (m ? [m] : []));
      if (good.length > 0) {
        const label = next.frames!.label;
        const s = middle(good.map(sizeOf));
        if (Math.abs(s - 1) > LIMITS.size) {
          change(`枠の名前の大きさ ${label.fontSizePx}px → ${Math.round(good[0].fontPx! * s)}px`);
          label.fontSizePx = Math.round(Math.min(140, good[0].fontPx! * s));
          label.measuredSize = true;
        }
        // 枠ごとの大きさ: 真ん中で直した後に残る差を、枠の倍率で直す(12/16 NG習慣の手本の枠4だけ96%で残った)
        if (label.measuredSize && measured.length >= 2 && !template.frames!.number.texts?.length) {
          const scales = measured.map((_, i) => label.scales?.[i] ?? 1);
          let changed = false;
          measured.forEach(({ m }, i) => {
            if (!m) return;
            const r = Math.abs(s - 1) > LIMITS.size ? sizeOf(m) / s : sizeOf(m);
            if (Math.abs(r - 1) <= LIMITS.size) return;
            scales[i] = round2(Math.min(1.5, Math.max(0.67, scales[i] * r)));
            changed = true;
          });
          if (changed) {
            change(`枠の名前の枠ごとの大きさ ${(label.scales ?? scales.map(() => 1)).join("・")} → ${scales.join("・")}`);
            label.scales = scales;
          }
        }
        const dx = middle(good.map((m) => m.dx));
        const dy = middle(good.map((m) => m.dy));
        if (Math.abs(dx) > LIMITS.xPercent || Math.abs(dy) > LIMITS.yPercent) {
          const before = `横${round1(label.dxPercent ?? 0)}%・縦${round1(label.dyPercent ?? 0)}%`;
          label.dxPercent = round2((label.dxPercent ?? 0) + dx);
          label.dyPercent = round2((label.dyPercent ?? 0) + dy);
          change(`枠の名前のずれ ${before} → 横${round1(label.dxPercent)}%・縦${round1(label.dyPercent)}%`);
        } else {
          // 全体の真ん中は合っていて、一部の枠の名前の縦の位置だけずれている時は、枠ごとのずれで直す(12/20 このワードの手本の枠1・2の名前が0.6%上)
          const dys = measured.map((_, i) => label.dys?.[i] ?? 0);
          const moved = measured.flatMap(({ m }, i) => (m && Math.abs(m.dy) > LIMITS.yPercent ? [i] : []));
          for (const i of moved) dys[i] = round2(dys[i] + measured[i].m!.dy);
          if (moved.length > 0) {
            label.dys = dys;
            change(`枠の名前の枠ごとの縦のずれ ${moved.map((i) => `枠${i + 1} ${round1(dys[i])}%`).join("・")}`);
          }
        }
        // 色は、全部の枠の真ん中の明るさの物(細い黒い字は、枠ごとに #303030〜#565656 と測れ方がばらつく。12/16 このワード)
        const bright = (m: TextMeasure) => m.ink[0] + m.ink[1] + m.ink[2];
        fixLook("枠の名前", label.look, [...good].sort((a, b) => bright(a) - bright(b))[Math.floor((good.length - 1) / 2)], false);
      }
    }
  }

  // ----- 最後の一言 -----
  if (template.cta && material.closing && !template.ctaStages?.length) {
    const lines = material.closing.split("\n");
    const at = closingTestTime(template, material.duration)!;
    const shot: Shot = { ...material.shots[0], seconds: at, caption: "", topic: "" };
    const hints = lines.map((_, i) => (material.closingAt ? { xPercent: material.closingAt.xPercent, yPercent: material.closingAt.yPercent + (i - (lines.length - 1) / 2) * 4 } : undefined));
    const measured = (await measureLines([shot], lines, byText, hints)).map((list) => ({ list, m: combine(list) }));
    // 使える書体で一番良い重なり。最後の一言は全部の行で1つの書体しか持てないので、書体ごとに「行の中で一番低い重なり」を出し、
    // その一番良い値を全部の行の上限にする(12/16 ランキングの手本で、1行目だけ0.84・2行目0.53の書体があり、
    // 2行とも0.8に届く書体は無いのに、1行目の書体の違いが残っていた)
    let ctaBest = measured.every(({ m }) => m) ? Math.min(...measured.map(({ m }) => m!.score)) : 0;
    let ctaTried = false;
    await swapFont(
      "最後の一言",
      lines.map((_, i) => `最後の一言${i + 1}行目`),
      measured.reduce((sum, { list, m }) => sum + (m?.score ?? Math.max(0, ...list.map((x) => x.score))), 0) / measured.length,
      template.cta.look.fontFamily,
      async (font) => {
        const list: TextMeasure[] = [];
        for (const [i, line] of lines.entries()) {
          const m = await measureChanged((t) => void (t.cta!.look.fontFamily = font), shot, line, hints[i]);
          ctaTried = true;
          if (m) list.push(m);
        }
        if (list.length === lines.length) ctaBest = Math.max(ctaBest, Math.min(...list.map((m) => m.score)));
        return list.length === lines.length ? { ...list[0], score: round2(list.reduce((sum, m) => sum + m.score, 0) / list.length) } : null;
      },
      (font) => void (next.cta!.look.fontFamily = font),
      measured.every(({ m }, i) => placedRight(m, lines[i]))
    );
    if (ctaTried) lines.forEach((_, i) => params.fontCeiling.set(`最後の一言${i + 1}行目`, round2(ctaBest)));
    measured.forEach(({ list, m }, i) => (m ? findings.push(...compareText(`最後の一言${i + 1}行目`, m, { text: lines[i], glow: Boolean(template.cta!.look.glowColor), plate: Boolean(template.cta!.look.bandColor) }).filter((f) => f.result !== "info")) : findings.push(noMatch(`最後の一言${i + 1}行目`, Math.max(0, ...list.map((x) => x.score))))));
    const good = measured.flatMap(({ m }) => (m ? [m] : []));
    // 字が重ならない時も、置き場所が大きく違えば、手本の画面から読んだ場所に寄せる
    const read = material.closingAt;
    if (good.length === 0 && read && (Math.abs(read.yPercent - template.cta.yPercent) > 3 || Math.abs(read.xPercent - template.cta.xPercent) > 5)) {
      change(`最後の一言の位置 横${round1(template.cta.xPercent)}%・縦${round1(template.cta.yPercent)}% → 横${round1(read.xPercent)}%・縦${round1(read.yPercent)}%(字が重ならないので、手本の場面から読んだ位置)`);
      next.cta!.xPercent = read.xPercent;
      next.cta!.yPercent = read.yPercent;
    }
    if (good.length > 0) {
      const cta = next.cta!;
      const s = middle(good.map(sizeOf));
      const dx = middle(good.map((m) => m.dx));
      const dy = good.reduce((sum, m) => sum + m.dy, 0) / good.length;
      if (Math.abs(s - 1) > LIMITS.size || Math.abs(dx) > LIMITS.xPercent || Math.abs(dy) > LIMITS.yPercent) {
        const before = `${cta.fontSizePx}px・横${round1(cta.xPercent)}%・縦${round1(cta.yPercent)}%`;
        cta.fontSizePx = Math.round(Math.min(160, good[0].fontPx! * s));
        cta.xPercent = round2(cta.xPercent + dx);
        cta.yPercent = round2(cta.yPercent + dy);
        change(`最後の一言 ${before} → ${cta.fontSizePx}px・横${round1(cta.xPercent)}%・縦${round1(cta.yPercent)}%`);
      }
      // 行ごとの大きさ(手本で、行によって大きさが少し違う時)。真ん中で直した後に残る差を、行の倍率で直す
      if (good.length >= 2) {
        const scales = lines.map((_, i) => cta.lineScales?.[i] ?? 1);
        let lineChanged = false;
        measured.forEach(({ m }, i) => {
          if (!m) return;
          // この回で全体の大きさを直す時は、直した後に残る比。直さない時は、そのままの比(4位の97%が、真ん中との比では許しの内に入り直らなかった)
          const r = Math.abs(s - 1) > LIMITS.size ? sizeOf(m) / s : sizeOf(m);
          if (Math.abs(r - 1) > LIMITS.size) {
            scales[i] = round2(Math.min(1.5, Math.max(0.67, scales[i] * r)));
            lineChanged = true;
          }
        });
        if (lineChanged) {
          change(`最後の一言の行ごとの大きさ ${(cta.lineScales ?? lines.map(() => 1)).join("・")} → ${scales.join("・")}`);
          cta.lineScales = scales;
        }
      }
      const edgeGap = (m: TextMeasure) => (m.edge && m.drawn.edge ? colorGapRgb(white(m.edge), white(m.drawn.edge)) : 0);
      // 出る時: 手本で、最後の一言がいつから出ているか
      const lead = measured.findIndex(({ m }) => m === good[0]);
      const { raster, props } = await objectsAt(shot);
      const overlay = byText((props.globalOverlays ?? []).filter((o) => activeAt(o, at)), lines[lead]);
      const glyphs = overlay && glyphsOf(raster, blank, areaOf(overlay), overlay.color);
      if (glyphs) {
        const fixed = { dx: (good[0].dx / 100) * W, dy: (good[0].dy / 100) * H };
        const from = await firstShown(frames, at, (reference) => alignAround(reference, glyphs, fixed, good[0]) >= good[0].score * 0.6);
        const drawnFrom = material.duration - template.cta.seconds;
        const same = Math.abs(from - drawnFrom) <= LIMITS.seconds;
        findings.push({ part: "最後の一言", what: "出る時", reference: `${from}秒から`, drawn: `${round1(drawnFrom)}秒から`, result: same ? "ok" : "different" });
        if (!same) {
          cta.seconds = round1(Math.min(10, Math.max(1, material.duration - from)));
          change(`最後の一言の長さ ${template.cta.seconds}秒 → ${cta.seconds}秒`);
        }
      }
      fixLook("最後の一言", cta.look, good.reduce((a, b) => (edgeGap(b) > edgeGap(a) ? b : a)), Boolean(cta.look.bandColor));
    }
  }

  // ----- 画面の内側の線に寄せる決まりで動く分 -----
  if (bodyShots.length > 0) {
    const own = propsFor(template, material, bodyShots[0], "", "objects");
    const guided = propsFor(template, material, bodyShots[0], "", "objects", true);
    const moved = (own.globalOverlays ?? []).flatMap((overlay, i) => {
      const other = guided.globalOverlays?.[i];
      if (!other) return [];
      const far = Math.max(Math.abs(other.xPercent - overlay.xPercent), Math.abs(other.yPercent - overlay.yPercent));
      return far > LIMITS.yPercent || Math.abs(other.fontSizePx / overlay.fontSizePx - 1) > LIMITS.size ? [`「${overlay.text}」縦${round1(overlay.yPercent)}→${round1(other.yPercent)}%・${overlay.fontSizePx}→${other.fontSizePx}px`] : [];
    });
    if (moved.length > 0) findings.push({ part: "置いた物", what: "画面の端からの余白", reference: "型の位置(手本どおり)", drawn: [...new Set(moved)].slice(0, 4).join(" / "), result: "rule", note: "四方10%の線の内側に寄せる決まり(11/30)" });
  }

  // 見比べる絵: 手本を素材にした再現
  const sheetShots = [...material.shots.slice(0, 1), ...captionShots.slice(0, 2), ...material.shots.filter((shot) => shot.topic).slice(1, 3), ...material.shots.slice(-1)];
  for (const shot of sheetShots.filter((x, i) => sheetShots.findIndex((y) => y.seconds === x.seconds) === i))
    pairs.push({ shot, made: await drawStill(propsFor(template, material, shot, src, "all"), shot.seconds), plain: await drawStill(propsFor(template, material, shot, "", "all"), shot.seconds) });
  // どの書体で描いても字の形が合格の重なりに届かない所は、使える書体で一番近い物で描くしかない。
  // 違いには数えず、決まりの側に分ける(2026-12-16 内藤さん「A」)
  for (const f of findings) {
    const ceiling = params.fontCeiling.get(f.part);
    if (f.result !== "different" || ceiling === undefined) continue;
    if (f.what === "字の形(書体)" && ceiling < SHAPE_PASS)
      Object.assign(f, { result: "rule", note: `使える書体を全部描き比べても重なりの良さが${SHAPE_PASS}に届かない(一番良い書体で${ceiling})。一番近い書体で描く決まり(12/16)` });
    // 手本の画面で見つからない所も、どの書体で描いても同じ字とみなせる所まで重ならない時は、書体が無いのが元なので同じ扱い
    // 幅は「大きさ×書体の字の幅」。大きさが合っていて書体だけが無い行の幅の差は、書体が無いことの結果なので同じ扱い(12/16 境界の精査)
    if (f.what === "幅" && ceiling < SHAPE_PASS && findings.some((g) => g.part === f.part && g.what === "字の大きさ" && g.result === "ok") && findings.some((g) => g.part === f.part && g.what === "字の形(書体)" && g.result !== "ok"))
      Object.assign(f, { result: "rule", note: `字の大きさは合っていて、幅の差は書体の字の幅の差。使える書体で一番良い物(重なりの良さ${ceiling})で描く決まり(12/16)` });
    if (f.what === "重なり" && ceiling < MIN_SCORE)
      Object.assign(f, { result: "rule", note: `使える書体を全部描き比べても重なりの良さが${MIN_SCORE}に届かず、手本の字を見つけられない(一番良い書体で${ceiling})。一番近い書体で描く決まり(12/16)` });
  }
  return { findings, template: next, fixes, pairs };
};

/** 場所を決めたまま(まわり少しだけ動かして)重ねた時の重なりの良さ。 */
const alignAround = (reference: Raster, glyphs: NonNullable<ReturnType<typeof glyphsOf>>, at: { dx: number; dy: number }, m: TextMeasure): number => {
  const moved = { ...glyphs, box: { ...glyphs.box } };
  return alignGlyphs(shiftRaster(reference, Math.round(at.dx), Math.round(at.dy)), moved, { x: 5, y: 5, minScale: sizeOf(m) * 0.99, maxScale: sizeOf(m) * 1.02 }).score;
};
/** 絵を (dx, dy) だけ戻した絵(手本の字が、描いた字と同じ所に来る)。 */
const shiftRaster = (raster: Raster, dx: number, dy: number): Raster => {
  if (dx === 0 && dy === 0) return raster;
  const { width, height, pixels } = raster;
  const out = new Uint8Array(pixels.length);
  for (let y = 0; y < height; y++) {
    const from = y + dy;
    if (from < 0 || from >= height) continue;
    for (let x = 0; x < width; x++) {
      const u = x + dx;
      if (u < 0 || u >= width) continue;
      const a = (y * width + x) * 3;
      const b = (from * width + u) * 3;
      out[a] = pixels[b];
      out[a + 1] = pixels[b + 1];
      out[a + 2] = pixels[b + 2];
    }
  }
  return { pixels: out, width, height };
};

/** 字の点の、行の数(縦に続くかたまりの数)。 */
export const rowsOf = (ink: [number, number][]): number => {
  const counts = new Map<number, number>();
  for (const [, y] of ink) counts.set(y, (counts.get(y) ?? 0) + 1);
  const ys = [...counts.keys()].sort((a, b) => a - b);
  const runs: [number, number][] = [];
  for (const y of ys) {
    const last = runs[runs.length - 1];
    if (last && y - last[1] <= 5) last[1] = y;
    else runs.push([y, y]);
  }
  const tallest = Math.max(0, ...runs.map(([a, b]) => b - a));
  return runs.filter(([a, b]) => b - a >= tallest * 0.5).length;
};

/** 左=手本、中=再現(手本の動画を素材に描いた物)、右=描いた物だけ(無地の上)を並べた絵。 */
const writeSheet = async (file: string, pairs: Pair[], frames: Frames) => {
  const w = 270;
  const h = 480;
  const columns = 3;
  const comps = [];
  const small = (raster: Raster) => sharp(Buffer.from(raster.pixels), { raw: { width: raster.width, height: raster.height, channels: 3 } }).resize(w, h).png().toBuffer();
  for (const [i, { shot, made, plain }] of pairs.entries()) {
    const left = (i % columns) * (w * 3 + 12);
    const top = Math.floor(i / columns) * (h + 12);
    comps.push({ input: await small(await frames.at(shot.seconds)), left, top }, { input: await small(made), left: left + w, top }, { input: await small(plain), left: left + w * 2, top });
  }
  await sharp({ create: { width: columns * (w * 3 + 12), height: Math.ceil(pairs.length / columns) * (h + 12), channels: 3, background: "#ff00ff" } }).composite(comps).png().toFile(file);
};

export const hashOf = (template: ReferenceTemplate): string => createHash("sha1").update(JSON.stringify(template)).digest("hex").slice(0, 12);
export const TESTS_DIR = path.join(REFERENCE_STORE_DIR, "tests");

/**
 * 型のプレビュー画面に出す、手本の場面ごとの文言(再現テストで読んで保存した物だけ。AIは使わない)。無ければ null。
 */
export const previewMaterial = async (template: ReferenceTemplate, file: StyleReferenceFile, referencePath: string): Promise<Material | null> => {
  const textsFile = path.join(TESTS_DIR, `${localTemplatePrefix()}${referenceIdOf(referencePath)}_文言_v${TEXTS_VERSION}.json`);
  const text = await readStoredText(textsFile);
  if (!text) return null;
  const texts = textsParse.parse({ items: JSON.parse(text) }).items;
  const duration = await durationOf(file.absolutePath);
  const closingTime = closingTestTime(template, duration);
  const times = [...testTimes(duration), ...(closingTime !== null ? [closingTime] : [])];
  return materialOf(texts, times, duration, template);
};

/** テストに使う場面の秒(冒頭は細かく、あとは等間隔。終わりのTikTokの画面は避ける)。 */
export const testTimes = (duration: number): number[] => {
  const end = Math.max(1, duration - 1.2);
  const list = [0.6, 1.8, ...Array.from({ length: 12 }, (_, i) => 3 + ((end - 3) * i) / 11)];
  return [...new Set(list.filter((t) => t > 0 && t <= end).map(round1))];
};

/** 最後の一言を確かめる秒(最後の一言の間の真ん中あたり。型に最後の一言が無ければ null)。最後の一言の比べもこの秒で描く。 */
export const closingTestTime = (template: ReferenceTemplate, duration: number): number | null =>
  template.cta && !template.ctaStages?.length ? round2(duration - Math.min(template.cta.seconds * 0.5, template.cta.seconds - 0.4)) : null;

/** 違いを、人が読む1つの文にする。 */
export const describeFinding = (f: Finding): string =>
  f.part === "型に無い物" ? `${f.what}は手本の${f.reference}のに、${f.drawn}` : `${f.part}の${f.what}(手本 ${f.reference} / 再現 ${f.drawn})`;

const differencesOf = (findings: Finding[]) => findings.filter((f) => f.result === "different");

/** 型を作ったばかりの時に、手本を作り直して確かめる。違えば型を直して、合うか上限まで繰り返す。 */
export const runReproductionTest = (params: { template: ReferenceTemplate; file: StyleReferenceFile; referencePath: string }): Promise<ReproResult> =>
  // このテストで頼んだ分だけを数えられるように、使用量の記録に印を付ける(同時に走る型作り・ほかの工程の分を混ぜない)
  withUsageTag(`再現テスト_${referenceIdOf(params.referencePath)}`, () => timed("再現テストを走らせる", () => runTests(params)));

const runTests = async (params: { template: ReferenceTemplate; file: StyleReferenceFile; referencePath: string }): Promise<ReproResult> => {
  const { file, referencePath } = params;
  const referenceId = referenceIdOf(referencePath);
  const started = new Date();
  const duration = await durationOf(file.absolutePath);
  const folder = path.join(TESTS_DIR, `${referenceId}_${hashOf(params.template)}`);
  await mkdir(folder, { recursive: true });
  const cache = new Map<number, Raster>();
  const frames: Frames = {
    at: async (seconds) => {
      const key = round2(seconds);
      const had = cache.get(key);
      if (had) return had;
      const frameStarted = Date.now();
      const buffer = await rgbFrameAt(file, key, W, H);
      reproTimings.frame++;
      reproTimings.frameMs += Date.now() - frameStarted;
      if (buffer.length < W * H * 3) throw new Error(`手本の${key}秒の場面を取り出せませんでした`);
      const raster = { pixels: new Uint8Array(buffer.buffer, buffer.byteOffset, W * H * 3), width: W, height: H };
      if (cache.size > 60) cache.delete(cache.keys().next().value!);
      cache.set(key, raster);
      return raster;
    },
  };
  // 最後の一言が出ている場面も読む(2026-12-15 ランキングの最後の一言は終わりの0.5秒だけで、読む場面に入らず、書体を一度も比べていなかった)
  const closingTime = closingTestTime(params.template, duration);
  const times = [...testTimes(duration), ...(closingTime !== null ? [closingTime] : [])];
  const textsFile = path.join(TESTS_DIR, `${localTemplatePrefix()}${referenceId}_文言_v${TEXTS_VERSION}.json`);
  const savedTexts = await readStoredText(textsFile).then((text) => text ?? Promise.reject(new Error("無し"))).then((text) => textsParse.parse({ items: JSON.parse(text) }).items).catch(() => null);
  let texts = savedTexts ?? (await timed("手本の文言を読む(Gemini)", () => readTexts(file, times)));
  // 前に読んだ文言に最後の場面が無ければ、その1枚だけ読み足す
  if (savedTexts && closingTime !== null && !savedTexts.some((item) => Math.abs(item.seconds - closingTime) < 0.05))
    texts = [...savedTexts, ...(await readTexts(file, [closingTime]))];
  if (texts !== savedTexts) await writeStoredText(textsFile, JSON.stringify(texts, null, 1));
  // 型に入れ物が無い、縦に積んだ箱(看護師の手本の札の付いた2つの箱と問題の番号)は、手本の画素から測って型に足す(2026-12-16 内藤さん「型に足りない場所を足す」)
  let start = params.template;
  // 2027-01-01: 型が比べるカード(横並び)でも、札が縦に積まれて読めた時は、積んだ箱に置き換える(型作りの指示で積んだ箱も compare と答えるようにした)
  const layout = start.kind === "none" || (start.kind === "compare" && !start.compare?.boxes?.length) ? stackedLayoutOf(texts) : null;
  if (layout) {
    const compare = await measureStackedCards(layout, (seconds) => frames.at(seconds)).catch(() => null);
    if (compare) {
      start = { ...structuredClone(start), kind: "compare", compare };
      console.info(`[再現テスト] 型に無かった縦の箱${compare.boxes!.length}つ・札(${layout.names.map((n) => n.label).join("・")})${compare.topic ? `・番号「${compare.topic.format}」` : ""}を、手本の画素から測って足しました`);
    }
  }
  // ランキングの手本で、番号が無い・番号の代わりに枠ごとの言葉がある・項目の名前を枠の上や下に出す時は、手本の文言から型に入れる(12/16 内藤さん「型ちゃんと作って」)
  if (start.kind === "ranking" && start.frames) {
    const found = frameWordsOf(texts, start.frames);
    if (found) {
      const ranked = applyFrameWords(start.frames, found);
      const count = found.words?.length ?? found.label?.names.length;
      if (count && count >= 2) ranked.defaultCount = count;
      // 話している枠の線の色(手本の画素から。このワードの赤い線)
      const shotTimes = [...new Set(texts.map((item) => item.seconds))].sort((a, b) => a - b).slice(0, 12);
      const rasters: Raster[] = [];
      for (const seconds of shotTimes) rasters.push(await frames.at(seconds));
      const active = activeBorderOf(rasters, templateFrameBoxes(ranked, ranked.defaultCount));
      if (active) ranked.activeBorderColor = active;
      // 枠の塗りの色(項目を言う前の一番早い場面。NG習慣の手本の水色を、型を測ったAIは薄茶と答えていた)
      const fill = rasters[0] ? frameFillOf(rasters[0], templateFrameBoxes(ranked, ranked.defaultCount)) : null;
      if (fill && (!ranked.shape.fillColor || colorGapRgb(rgbOf(fill), rgbOf(ranked.shape.fillColor)) > LIMITS.color)) {
        console.info(`[再現テスト] ランキングの枠: 塗りの色 ${ranked.shape.fillColor ?? "なし"} → ${fill}(手本の画素から)`);
        ranked.shape.fillColor = fill;
        ranked.shape.fillOpacity = 1;
      }
      // 項目を言う前の枠に絵が出ている手本(NG習慣の歯のアイコン): 1つ目の枠の、名前の上の所を切り出して型に持たせる
      const firstAt = shotTimes[0];
      const pictured = texts.filter((item) => item.seconds === firstAt && item.part === "other" && Math.abs(item.xPercent - ranked.xPercent) < ranked.widthPercent / 2 + 3).length;
      if (found.label?.fromStart && pictured >= Math.max(2, (found.label.names.length ?? 0) - 1)) {
        const box = templateFrameBoxes(ranked, ranked.defaultCount)[0];
        const holder = { top: 0.08, bottom: 0.68, inset: 0.1 };
        const rgb = await rgbFrameAt(file, firstAt, VIDEO_WIDTH, VIDEO_HEIGHT).catch(() => null);
        if (rgb) {
          const left = Math.round(((box.xPercent - (box.widthPercent / 2) * (1 - holder.inset * 2)) / 100) * VIDEO_WIDTH);
          const top = Math.round(((box.yPercent - box.heightPercent / 2 + box.heightPercent * holder.top) / 100) * VIDEO_HEIGHT);
          const width = Math.round(((box.widthPercent * (1 - holder.inset * 2)) / 100) * VIDEO_WIDTH);
          const height = Math.round(((box.heightPercent * (holder.bottom - holder.top)) / 100) * VIDEO_HEIGHT);
          const png = await sharp(rgb, { raw: { width: VIDEO_WIDTH, height: VIDEO_HEIGHT, channels: 3 } }).extract({ left, top, width, height }).png().toBuffer().catch(() => null);
          if (png) {
            ranked.placeholder = { src: `data:image/png;base64,${png.toString("base64")}`, ...holder };
            console.info(`[再現テスト] ランキングの枠: 項目を言う前の枠の絵を、手本の1つ目の枠から切り出しました(${width}×${height}px)`);
          }
        }
      }
      start = { ...structuredClone(start), frames: ranked };
      // 帯の上の1行のタイトルが2色の時(NG習慣の手本)は、2色の行にする。どの字が2色目かは、タイトルを測る所で手本の画素から読む
      const band = start.title.band;
      const line0 = start.title.lines[0];
      if (band && start.title.lines.length === 1 && line0 && !line0.parts?.length) {
        const two = rasters.slice(0, 4).map((raster) => titleTwoColorsOf(raster, band)).find(Boolean);
        if (two) {
          line0.color = two.base;
          line0.parts = [{ role: "強調の言葉", color: two.part, ...(line0.strokeColor ? { strokeColor: line0.strokeColor } : {}) }];
          console.info(`[再現テスト] タイトル: 帯の上の字が2色(${two.base}・${two.part})なので、2色の行にしました(手本の画素から)`);
        }
      }
      if (active) console.info(`[再現テスト] ランキングの枠: 話している枠の線の色 ${active}`);
      console.info(
        `[再現テスト] ランキングの枠: 手本に番号が無い${found.words ? `・枠ごとの言葉(${found.words.join("・")})を真ん中に出し、項目を言ったら消す` : ""}${found.label ? `・項目の名前を枠の${found.label.position === "top" ? "上" : "下"}に出す${found.label.fromStart ? "(始めから)" : ""}` : ""}`
      );
    }
  }
  // 型に入れ物が無い写真(有名人の手本の芸能人の写真など)は、写真を出す入れ物を足す。用意した写真が無い時は何も出さない(12/16 内藤さん)
  if (!start.photo) {
    const photos = texts.filter((item) => item.part === "other" && /写真|画像/.test(item.text));
    const shots = new Set(photos.map((item) => item.seconds)).size;
    if (shots >= 3) {
      const xPercent = round1(middle(photos.map((item) => item.xPercent)));
      const yPercent = round1(middle(photos.map((item) => item.yPercent)));
      // 大きさは、手本の読み取りが中心しか返さないので決まった値(幅36%・高さ20%)
      start = { ...structuredClone(start), photo: { xPercent, yPercent, widthPercent: 36, heightPercent: 20 } };
      console.info(`[再現テスト] 型に無かった写真の入れ物(横${xPercent}%・縦${yPercent}%)を足しました。用意した写真が無い時は何も出しません`);
    }
  }
  const material = materialOf(texts, times, duration, start);
  const server = await serveFile(file);
  const rounds: ReproRound[] = [];
  let template = start;
  const fontsTried = new Set<string>();
  const fontSwaps = new Map<string, { font: CaptionFontFamily; score: number }>();
  const fontCeiling = new Map<string, number>();
  let best = { template, different: Infinity, round: 0 };
  // 2026-12-23 MASAKIさん・ピースさんと決めた: 同じ項目の同じ違い(値まで同じ)が、前の回の直しの後にまた出たら、直し方が効いていないので
  // その項目は直すのをやめて記録する(12/22 NG習慣で、枠3の下の辺 61.8/64.6 が2回目と5回目に戻り、6回を使い切った)。合格の幅は変えない
  const seenDifferences = new Set<string>();
  const repeated = new Set<string>();
  try {
    for (let test = 1; test <= MAX_TESTS; test++) {
      setTemplateDetail(referenceId, `${test}回目(最大${MAX_TESTS}回。違いが無くなればそこで終わり)`);
      const result = await timed(`${test}回目 > 描いて比べる`, () => testOnce({ template, material, texts, frames, src: server.url, fontsTried, fontCeiling, fontSwaps }));
      const sheet = path.join(folder, `${test}回目_左が手本・中が再現・右が描いた物だけ.png`);
      await timed(`${test}回目 > 見比べる絵を書く`, () => writeSheet(sheet, result.pairs, frames)).catch((error: unknown) => console.warn("[再現テスト] 見比べる絵を残せませんでした", error));
      const different = differencesOf(result.findings);
      rounds.push({ test, findings: result.findings, fixes: [], sheet });
      console.info(`[再現テスト] 内訳: 描いた絵${reproTimings.draw}枚・${Math.round(reproTimings.drawMs / 1000)}秒、手本のコマ${reproTimings.frame}枚・${Math.round(reproTimings.frameMs / 1000)}秒`);
      console.info(`[再現テスト] ${referenceId} ${test}回目: 比べた所${result.findings.filter((f) => f.result !== "info").length}・違う所${different.length}${different.length > 0 ? ` → ${different.map(describeFinding).join("・")}` : ""}`);
      // 数が同じなら、直した後の型を使う
      if (different.length <= best.different) best = { template, different: different.length, round: different.length < best.different ? test : best.round };
      const allParts = different.map(describeFinding);
      const again = allParts.filter((text) => seenDifferences.has(text));
      for (const text of allParts) seenDifferences.add(text);
      for (const text of again) repeated.add(text);
      if (again.length > 0) console.info(`[再現テスト] 前の回の直しの後にも同じ値で残った違い(この項目は直すのをやめる): ${again.join("・")}`);
      const parts = allParts.filter((text) => !repeated.has(text));
      // 合った・直せる所がもう無い・上限・2回続けて良くならない・残った違いが全部、直しても同じ値に戻る時は終わり
      if (different.length === 0 || result.fixes.length === 0 || test === MAX_TESTS || test - best.round >= 2 || parts.length === 0) break;
      rounds[rounds.length - 1].fixes = result.fixes;
      console.info(`[再現テスト] 直した所: ${result.fixes.join("・")}`);
      // 2026-12-21 型を育てる形: この回で違いのあった項目の直しだけを採る(合っていた項目は前の回の型のまま。違いがどの項目か分からない時は全部採る)
      // 2026-12-23: 直すのをやめた違いは数えない(その項目だけの違いなら、その項目は前の回のまま)
      const keys = templateKeysOfDifferences(parts);
      const mapped = parts.every((text) => templateKeyOfPart(text) !== null);
      if (mapped) {
        const kept = (Object.keys(result.template) as (keyof ReferenceTemplate)[]).filter((key) => !keys.includes(key) && JSON.stringify(result.template[key]) !== JSON.stringify(template[key]));
        if (kept.length > 0) console.info(`[再現テスト] 違いの無かった項目(${kept.join("・")})の直しは採らず、前の回のままにしました`);
        template = mergeMeasured(template, result.template, keys);
      } else template = result.template;
    }
  } finally {
    server.close();
  }
  const supported = supportedBy(best.template);
  const others = texts.filter((item) => item.part === "other" && item.text && !supported(item));
  const notInTemplate = others
    .filter((item, i) => others.findIndex((other) => other.text === item.text) === i)
    .map((item) => `${item.text.replace(/\n/g, " ")}(${item.seconds}秒・横${Math.round(item.xPercent)}%・縦${Math.round(item.yPercent)}%)`);
  const ended = new Date();
  const result: ReproResult = {
    version: REPRO_VERSION,
    referenceId,
    at: started.toISOString(),
    seconds: Math.round((ended.getTime() - started.getTime()) / 1000),
    status: best.different === 0 ? "match" : "different",
    rounds,
    notInTemplate,
    usage: await usageBetween(started, ended, { tag: `再現テスト_${referenceId}` }),
    template: best.template,
    ...(repeated.size > 0 ? { repeated: [...repeated] } : {}),
  };
  await writeStoredText(path.join(folder, "結果.json"), JSON.stringify(result, null, 1));
  return result;
};
