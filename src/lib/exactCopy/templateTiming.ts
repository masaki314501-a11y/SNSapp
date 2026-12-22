/**
 * 型づくりの時間の内訳(2026-12-22 MASAKIさん「型を作るのに時間がかかりすぎるので速くして。まずどこに何分かかるかを測って記録する」)。
 * 型づくり1回ごとに、段階(timed で囲んだ所)ごとの時間と回数・Geminiの呼び出し(どの段階で・何秒)・ffmpeg の呼び出し(回数と秒)・
 * 再現テストで描いた絵(回数と秒)を数え、終わったら data/reference-templates/template-timing/<手本>_<時刻>.json に書く。
 * 作る物は変えない(数えるだけ)。段階の名前は「親 > 子」の形で、同時に走った物は子の合計が親より長くなる。
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { REFERENCE_STORE_DIR } from "@/lib/referenceStore";

type Counter = { count: number; ms: number };
type Trace = {
  referenceId: string;
  startedAt: number;
  spans: Map<string, Counter>;
  gemini: { stage: string; seconds: number; model: string; hint: string }[];
  ff: Map<string, Counter>;
  draw: Map<string, Counter>;
};
type Context = { trace: Trace; stage: string };

const contexts = new AsyncLocalStorage<Context>();

export const TIMING_DIR = path.join(REFERENCE_STORE_DIR, "template-timing");

const add = (map: Map<string, Counter>, key: string, ms: number) => {
  const had = map.get(key) ?? { count: 0, ms: 0 };
  map.set(key, { count: had.count + 1, ms: had.ms + ms });
};

/** 型づくり1回を数える。終わったら記録を書いて、そのファイルの場所を console に出す。 */
export const traceTemplateTiming = async <T>(referenceId: string, work: () => Promise<T>): Promise<T> => {
  // 型づくりの中で、もう一度呼ばれた時(同じ型づくりの中)は、外側の記録にまとめる
  if (contexts.getStore()) return work();
  const trace: Trace = { referenceId, startedAt: Date.now(), spans: new Map(), gemini: [], ff: new Map(), draw: new Map() };
  try {
    return await contexts.run({ trace, stage: "" }, work);
  } finally {
    await writeTiming(trace).catch((error: unknown) => console.warn("[型づくりの時間] 記録を書けませんでした", error));
  }
};

/** 段階を1つ数える(型づくりの外で呼ばれた時は、数えずにそのまま動かす)。 */
export const timed = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
  const context = contexts.getStore();
  if (!context) return work();
  const stage = context.stage ? `${context.stage} > ${name}` : name;
  const started = Date.now();
  try {
    return await contexts.run({ trace: context.trace, stage }, work);
  } finally {
    add(context.trace.spans, stage, Date.now() - started);
  }
};

const stageNow = () => contexts.getStore()?.stage || "(段階の外)";

/** Geminiの呼び出し1回(usageLog.ts から)。 */
export const noteGeminiCall = (seconds: number, model: string, hint: string) => {
  const context = contexts.getStore();
  if (context) context.trace.gemini.push({ stage: stageNow(), seconds, model, hint: hint.slice(0, 40) });
};

/** ffmpeg・ffprobe の呼び出し1回(extract.ts の callFf から)。 */
export const noteFfCall = (tool: string, ms: number) => {
  const context = contexts.getStore();
  if (context) add(context.trace.ff, `${stageNow()} | ${tool}`, ms);
};

/** 再現テストで型を描いた1枚(reproTest.ts の drawStill から)。 */
export const noteDraw = (ms: number) => {
  const context = contexts.getStore();
  if (context) add(context.trace.draw, stageNow(), ms);
};

const sec = (ms: number) => Math.round(ms / 100) / 10;

const writeTiming = async (trace: Trace) => {
  const totalMs = Date.now() - trace.startedAt;
  // Geminiは段階ごとにまとめる(回数・合計秒・一番長い1回)
  const geminiByStage = new Map<string, { count: number; seconds: number; longest: number }>();
  for (const call of trace.gemini) {
    const had = geminiByStage.get(call.stage) ?? { count: 0, seconds: 0, longest: 0 };
    geminiByStage.set(call.stage, { count: had.count + 1, seconds: had.seconds + call.seconds, longest: Math.max(had.longest, call.seconds) });
  }
  const report = {
    referenceId: trace.referenceId,
    at: new Date(trace.startedAt).toISOString(),
    totalSeconds: sec(totalMs),
    stages: [...trace.spans].map(([stage, c]) => ({ stage, count: c.count, seconds: sec(c.ms) })).sort((a, b) => a.stage.localeCompare(b.stage)),
    gemini: {
      count: trace.gemini.length,
      seconds: Math.round(trace.gemini.reduce((sum, call) => sum + call.seconds, 0) * 10) / 10,
      byStage: [...geminiByStage].map(([stage, g]) => ({ stage, ...g, seconds: Math.round(g.seconds * 10) / 10 })),
      calls: trace.gemini,
    },
    ffmpeg: [...trace.ff].map(([key, c]) => ({ key, count: c.count, seconds: sec(c.ms) })).sort((a, b) => b.seconds - a.seconds),
    draw: [...trace.draw].map(([stage, c]) => ({ stage, count: c.count, seconds: sec(c.ms) })).sort((a, b) => b.seconds - a.seconds),
  };
  // 保存した型を読んだだけ(1秒未満・Gemini も ffmpeg も無し)の時は書かない(工程のたびに中身0の記録ができていた。2026-12-23)
  if (totalMs < 1000 && trace.gemini.length === 0 && trace.ff.size === 0) return;
  await mkdir(TIMING_DIR, { recursive: true });
  const file = path.join(TIMING_DIR, `${trace.referenceId}_${report.at.replace(/[:.]/g, "-")}.json`);
  await writeFile(file, JSON.stringify(report, null, 1));
  console.info(
    `[型づくりの時間] 合わせて${report.totalSeconds}秒・Gemini ${report.gemini.count}回(${report.gemini.seconds}秒ぶん)・ffmpeg ${report.ffmpeg.reduce((s, f) => s + f.count, 0)}回(${sec(report.ffmpeg.reduce((s, f) => s + f.seconds * 1000, 0))}秒)・描いた絵 ${report.draw.reduce((s, d) => s + d.count, 0)}枚(${sec(report.draw.reduce((s, d) => s + d.seconds * 1000, 0))}秒) → ${file}`
  );
};
