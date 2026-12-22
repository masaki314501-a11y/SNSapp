/**
 * 型づくりの進み具合(2026-12-22 内藤さん「型作り直しで型として保存が、後どんくらいかわかりにくい」)。
 * 型づくり(templateStore.ts の findReferenceTemplate)が、今どの段階かを手本ごとに覚え、画面が2秒ごとに聞く
 * (/api/template-progress)。あとどれくらいかは、前に同じ種類の型づくりにかかった時間の中央値から、経った時間を引いて出す。
 * 記録は data/reference-templates/template-timings.json(リポジトリに入れない所)。
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/** new = 手本を新しく測る、test = 保存した型で再現テストをする、quick = 保存した型と結果を読むだけ。 */
export type TemplateRunKind = "new" | "test" | "quick";
export type TemplateProgress = {
  kind: TemplateRunKind;
  stage: string;
  detail?: string;
  /** 何段目か(1から)と、全部で何段か。 */
  step: number;
  steps: number;
  startedAt: number;
};

/** 開発中はルートごとに別の読み込みになることがあるので、プロセスで1つの入れ物に置く。 */
const holder = globalThis as { __templateProgress?: Map<string, TemplateProgress> };
const store: Map<string, TemplateProgress> = (holder.__templateProgress ??= new Map<string, TemplateProgress>());

const TIMINGS_PATH = path.join(process.cwd(), "data", "reference-templates", "template-timings.json");
const MAX_TIMINGS = 10;

export const STAGES = {
  check: { step: 1, stage: "保存した型を確かめています" },
  measure: { step: 2, stage: "手本を測っています(音声の把握・画面の文字や枠の測り)" },
  test: { step: 3, stage: "手本の再現テストをしています(型で描いて手本と比べ、違う所を直す)" },
  retest: { step: 4, stage: "直した型で、もう一度確かめています" },
} as const;
const STEPS = 4;

export const startTemplateProgress = (id: string) => {
  store.set(id, { kind: "quick", ...STAGES.check, steps: STEPS, startedAt: Date.now() });
};

export const setTemplateStage = (id: string, stage: keyof typeof STAGES, detail?: string) => {
  const current = store.get(id);
  if (!current) return;
  // 測る・再現テストに入ったら、時間のかかる型づくり(種類は、一番重い物に上げる)
  const kind: TemplateRunKind = stage === "measure" ? "new" : stage === "test" && current.kind === "quick" ? "test" : current.kind;
  store.set(id, { ...current, ...STAGES[stage], kind, detail });
};

/** 段階はそのままで、細かい所(再現テストの何回目か)だけ変える。 */
export const setTemplateDetail = (id: string, detail: string) => {
  const current = store.get(id);
  if (current) store.set(id, { ...current, detail: current.detail && !/回目/.test(current.detail) ? `${current.detail}・${detail}` : detail });
};

export const getTemplateProgress = (id: string): TemplateProgress | null => store.get(id) ?? null;

type Timings = Partial<Record<TemplateRunKind, number[]>>;
const readTimings = async (): Promise<Timings> => {
  try {
    return JSON.parse(await readFile(TIMINGS_PATH, "utf8")) as Timings;
  } catch {
    return {};
  }
};

/** 終わった時。失敗でなければ、かかった時間を種類ごとに記録する(読むだけの時は記録しない)。 */
export const finishTemplateProgress = async (id: string, ok: boolean) => {
  const current = store.get(id);
  store.delete(id);
  if (!current || !ok || current.kind === "quick") return;
  const seconds = Math.round((Date.now() - current.startedAt) / 1000);
  try {
    const timings = await readTimings();
    timings[current.kind] = [...(timings[current.kind] ?? []), seconds].slice(-MAX_TIMINGS);
    await mkdir(path.dirname(TIMINGS_PATH), { recursive: true });
    await writeFile(TIMINGS_PATH, JSON.stringify(timings));
  } catch (error) {
    console.warn("[型づくりの進み具合] かかった時間を記録できませんでした", error);
  }
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
};

/** 記録が無い時の目安(秒)。12/22 の手元の型づくり(新しく測る: 数分・再現テストだけ: 2〜4分)から決めた、やや長めの値。 */
const DEFAULT_SECONDS: Record<Exclude<TemplateRunKind, "quick">, number> = { new: 420, test: 210 };

/** 画面に返す形。あとどれくらいは、目安から経った時間を引いた秒(過ぎていれば 0。読むだけの間は null)。 */
export const describeTemplateProgress = async (id: string) => {
  const current = store.get(id);
  if (!current) return { running: false as const };
  const elapsedSeconds = Math.round((Date.now() - current.startedAt) / 1000);
  let estimateSeconds: number | null = null;
  let estimateFrom: "history" | "default" | null = null;
  if (current.kind !== "quick") {
    const past = (await readTimings())[current.kind];
    estimateSeconds = past && past.length > 0 ? Math.round(median(past)) : DEFAULT_SECONDS[current.kind];
    estimateFrom = past && past.length > 0 ? "history" : "default";
  }
  return {
    running: true as const,
    kind: current.kind,
    stage: current.stage,
    detail: current.detail ?? null,
    step: current.step,
    steps: current.steps,
    elapsedSeconds,
    estimateSeconds,
    estimateFrom,
    remainingSeconds: estimateSeconds === null ? null : Math.max(0, estimateSeconds - elapsedSeconds),
  };
};
export type TemplateProgressView = Awaited<ReturnType<typeof describeTemplateProgress>>;
