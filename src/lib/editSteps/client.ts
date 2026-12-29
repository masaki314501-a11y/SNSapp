/**
 * 工程ごとの編集を、画面(ブラウザ)から動かすための処理。
 * 「工程ごとに編集」画面(1工程ずつ)で使う。2026-12-15 に「AIで自動編集する」(工程をまとめて自動で流す)はやめた。
 */
import type { VideoProject } from "@/lib/videoProject";
import type { CheckItem } from "./checklist";
import type { EditStepsRecord, StepState } from "./logic";
import { AUTO_STEPS, EDIT_STEPS, stepOfKind } from "./steps";
import { explainHttpFailure, stepStopMessage, type StepErrorInfo } from "./stepErrors";

/** チェック項目を確かめる工程。 */
export const CHECK_STEP = stepOfKind(14);

export const EMPTY_STATE: StepState = { segments: [], framing: null, captionYPercent: null, globalShapes: [], globalOverlays: [] };

/** 工程の状態をプロジェクトに書き込む(プレビュー・この後の画面で使う)。 */
export const withState = (project: VideoProject, state: StepState): VideoProject => ({
  ...project,
  segments: state.segments,
  framing: state.framing ?? undefined,
  captionYPercent: state.captionYPercent ?? undefined,
  // 字幕の大きさは、工程7で見た目の手本に合わせた時だけ変える
  ...(state.captionFontSize ? { fontSize: state.captionFontSize } : {}),
  // 字幕の横の位置・幅・文字の色は、工程7で見た目の手本の型に合わせた時だけ(それ以外は真ん中・白い文字)
  captionLayout: state.captionLayout ?? undefined,
  videoAdjust: state.videoAdjust ?? undefined,
  // 基本テロップの見た目は工程10で決める(それより前は、プロジェクトの設定のまま)
  ...(state.captionLook
    ? { fontFamily: state.captionLook.fontFamily, captionStyle: state.captionLook.captionStyle, primaryColor: state.captionLook.primaryColor }
    : {}),
  // BGMは工程13で入れる(それより前の工程では、前から入っていた物をそのままにする)
  bgm: state.bgm === undefined ? project.bgm : state.bgm,
  // 型どおりに置いた丸(選ばれた方の印)も足す
  globalShapes: [...state.globalShapes, ...(state.templateShapes ?? [])],
  // AIが描いた図は、線・塗りを画像、文字を画面に出す文字として足す
  globalOverlays: [...state.globalOverlays, ...(state.figureTexts ?? [])],
  // 工程ごとの編集では、冒頭の見出し・締めの一言は付けない。画像はAIが描いた図だけ。効果音は強調テロップの物だけ(クリップに付いている)
  hook: null,
  cta: null,
  globalImages: [...(state.figureImages ?? []), ...(state.templateImages ?? [])],
  sfx: [],
});

/** カット画面で残した範囲(工程1はいつもここから並べ直す)。 */
export const keepRangesOf = (project: VideoProject) =>
  (project.cutKeepRanges ?? project.segments).map((segment) => ({
    startFromSeconds: segment.startFromSeconds,
    durationInSeconds: segment.durationInSeconds,
  }));

/** 手本の再現テストが合わずに止まった時の誤り(画面に「違いを承知で進む」を出す)。 */
export class ReproStopError extends Error {
  constructor(message: string, readonly referencePath: string) {
    super(message);
  }
}

/**
 * 工程が止まった時の誤り。どの工程で・何が原因で・どうすればよいかを持つ(2026-12-15 内藤さん。画面で何が起きたか分かるように)。
 * message は、そのまま画面に出せる1つの文。
 */
export class StepStopError extends Error {
  constructor(
    readonly step: number,
    readonly title: string | undefined,
    readonly info: StepErrorInfo
  ) {
    super(stepStopMessage(step, title, info));
  }
}

/** 工程の前に型を用意する所の名前(止まった時の画面に出す)。 */
export const TEMPLATE_PREP_TITLE = "手本から型を用意する";

/**
 * 工程1〜7を始める前に、見た目の手本の型を用意する(2026-12-15 内藤さん)。
 * 保存があれば読み直し、作り方が変わっていたら測り直し、無ければ新しく測って、再現テストまで済ませる。
 * 合わない時は ReproStopError(画面に「違いを承知で進む」を出す)、ほかの誤りは StepStopError(工程の番号は0)。
 */
export const prepareTemplate = async (project: VideoProject, signal?: AbortSignal): Promise<string> => {
  const response = await fetch("/api/prepare-template", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({ styleReferences: (project.styleReferences ?? []).map((reference) => reference.path) }),
  }).catch((error: unknown) => {
    if (signal?.aborted) throw error;
    throw new StepStopError(0, TEMPLATE_PREP_TITLE, explainHttpFailure(0));
  });
  const json = (await response.json().catch(() => null)) as ({ ok?: boolean; note?: string; error?: string; code?: string; referencePath?: string } & Partial<StepErrorInfo>) | null;
  if (json?.code === "repro-mismatch" && json.referencePath) throw new ReproStopError(json.error ?? "手本の再現テストが合いませんでした", json.referencePath);
  if (!response.ok || !json?.ok) {
    const info: StepErrorInfo = json?.cause
      ? { cause: json.cause, advice: json.advice ?? "", detail: json.detail }
      : json?.error
        ? { cause: json.error.replace(/[。\s]+$/, ""), advice: "", detail: `返事の番号 ${response.status}` }
        : explainHttpFailure(response.status);
    throw new StepStopError(0, TEMPLATE_PREP_TITLE, info);
  }
  return json.note ?? "";
};

/** 再現テストで残った違いを承知で進む印を付ける。 */
export const acceptReproMismatch = async (referencePath: string): Promise<void> => {
  const response = await fetch("/api/reference-test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ referencePath }) });
  const json = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) throw new Error(json?.error ?? "進める印を付けられませんでした");
};

/** 再現テストで止まった型を、もう一度直す印を付ける(次に型を用意する時に、直す流れをもう一度回す)。 */
export const retryReproFix = async (referencePath: string): Promise<void> => {
  const response = await fetch("/api/reference-test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ referencePath, action: "retry" }) });
  const json = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) throw new Error(json?.error ?? "もう一度直せませんでした");
};

type StepResponse = { state: StepState; note: string; details?: string[]; checks?: CheckItem[]; selfReview?: { fromStep: number; reasons: string[] } };

/** 工程を1つ実行し、その工程を済ませたプロジェクトを返す(この工程より後ろの結果は消す)。 */
export const runEditStep = async (project: VideoProject, step: number, signal?: AbortSignal, options?: { selfReviewPass?: boolean }): Promise<VideoProject> => {
  const record: EditStepsRecord = project.editSteps ?? { results: {}, snapshots: {} };
  const base = step === 1 ? EMPTY_STATE : record.snapshots[step - 1];
  if (!base) throw new Error(`工程${step - 1}がまだ終わっていません`);
  const keepRanges = keepRangesOf(project);
  const title = EDIT_STEPS.find((item) => item.step === step)?.title;
  const response = await fetch("/api/edit-step", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      step,
      videoPath: project.videoPath,
      videoDurationInSeconds: project.videoDurationInSeconds,
      keepRanges,
      state: base,
      // 長さの上限は、短くしたい時だけ(指定が無ければ、動画の長さのまま)
      targetSeconds: project.targetDurationSeconds ?? undefined,
      ...(options?.selfReviewPass ? { selfReviewPass: true } : {}),
      bgm: project.stepBgmChoice ?? null,
      zone: project.publishZone ?? "tiktok",
      title: project.autoEditTitle?.trim() || undefined,
      globalImages: project.globalImages ?? [],
      styleReferences: (project.styleReferences ?? []).map((reference) => reference.path),
      look: {
        captionStyle: project.captionStyle,
        fontSize: project.fontSize,
        primaryColor: project.primaryColor,
        fontFamily: project.fontFamily,
        captionTextStyleId: project.captionTextStyleId,
        hasBgm: Boolean(project.bgm),
      },
    }),
  }).catch((error: unknown) => {
    // 止めるボタンで止めた時は、そのまま伝える
    if (signal?.aborted) throw error;
    throw new StepStopError(step, title, explainHttpFailure(0));
  });
  const json = (await response.json().catch(() => null)) as (StepResponse & { error?: string; code?: string; referencePath?: string } & Partial<StepErrorInfo>) | null;
  if (json?.code === "repro-mismatch" && json.referencePath) throw new ReproStopError(json.error ?? "手本の再現テストが合いませんでした", json.referencePath);
  if (!response.ok || !json?.state) {
    // サーバーが原因を返した時はそれを、決まった形の返事が無い時(サーバーが途中で止まった等)は返事の番号から原因を出す
    const info: StepErrorInfo = json?.cause
      ? { cause: json.cause, advice: json.advice ?? "", detail: json.detail }
      : json?.error
        ? { cause: json.error.replace(/[。\s]+$/, ""), advice: "", detail: `返事の番号 ${response.status}` }
        : explainHttpFailure(response.status);
    throw new StepStopError(step, title, info);
  }
  const results = Object.fromEntries(Object.entries(record.results).filter(([key]) => Number(key) < step));
  const snapshots = Object.fromEntries(Object.entries(record.snapshots).filter(([key]) => Number(key) < step));
  return {
    ...withState(project, json.state),
    // 工程1を始めた時点で、カット画面で残した範囲を覚えておく(工程1はいつもここから並べ直す)
    cutKeepRanges: keepRanges,
    editSteps: {
      results: { ...results, [step]: { note: json.note, details: json.details, checks: json.checks, at: new Date().toISOString(), ...(json.selfReview ? { selfReview: json.selfReview } : {}) } },
      snapshots: { ...snapshots, [step]: json.state },
      // 中身が変わったので、目で確かめたチェックは付け直してもらう
      reviewed: {},
    },
  };
};

/**
 * チェック項目が「要修正」の時に、やり直すと直る見込みがある工程(AIの答えのぶれで起きる物だけ)。
 * 決まった計算で決まる項目(冒頭5秒のカット数など)は、やり直しても同じなので入れない。
 */
export const RETRY_STEP_BY_CHECK: Record<string, number> = {
  sync: stepOfKind(9),
  "caption-time": stepOfKind(9),
  typo: stepOfKind(9),
  colors: stepOfKind(8),
  fonts: stepOfKind(8),
  "safe-zone": stepOfKind(8),
  sfx: stepOfKind(10),
  length: stepOfKind(12),
};

/** 工程14の結果から、やり直す工程(一番前の物)を選ぶ。やり直しても直らない項目しか無ければ null。 */
export const stepToRetry = (checks: CheckItem[]): number | null => {
  const steps = checks.filter((item) => item.status === "ng").map((item) => RETRY_STEP_BY_CHECK[item.id]).filter((step) => step !== undefined);
  return steps.length > 0 ? Math.min(...steps) : null;
};

// 2026-12-15 内藤さん: 工程を全部まとめて自動で流す仕組み(runStepsFrom・runAllSteps)は外した。
// 同じ日に「実行ボタンを押すだけの工程は飛ばしてよい・画面も消してよい」と決まり、設定も選ぶ物も無い工程(AUTO_STEPS)だけは
// 画面を出さずに続けて実行する(AutoStepsRunner)。決める物・確かめる物がある工程は、今までどおり1つずつ画面で進める。

/**
 * 新しい型での初回の自己見直し(2026-12-23 MASAKIさん)。工程10の結果に作り直す工程があれば、その工程から工程10までを1回だけ作り直す。
 * 作り直した後の工程10はもう初回ではないので、続けて作り直すことはない。作り直した事は工程10の説明の先頭に残す。
 */
export const runSelfReview = async (project: VideoProject, signal?: AbortSignal): Promise<VideoProject> => {
  const review = project.editSteps?.results[CHECK_STEP]?.selfReview;
  if (!review) return project;
  let next = dropResultsFrom(project, review.fromStep);
  for (let step = review.fromStep; step <= CHECK_STEP; step++) next = await runEditStep(next, step, signal, { selfReviewPass: true });
  const record = next.editSteps!;
  const result = record.results[CHECK_STEP];
  const line = `初回の見直しで、工程${review.fromStep}から作り直しました(理由: ${review.reasons.join("・")})`;
  return { ...next, editSteps: { ...record, results: { ...record.results, [CHECK_STEP]: { ...result, details: [line, ...(result.details ?? [])] } } } };
};

/** 自動の工程のうち、次に実行する物(まだ結果が無い一番前の物)。全部済んでいれば null。 */
export const nextAutoStepOf = (project: VideoProject): number | null => {
  const results = project.editSteps?.results ?? {};
  return AUTO_STEPS.find((step) => !results[step]) ?? null;
};

/** 工程 step から後ろの結果を消す(自動の工程をそこからやり直す時。画面の状態は、1つ前の工程の結果に戻す)。 */
export const dropResultsFrom = (project: VideoProject, step: number): VideoProject => {
  const record: EditStepsRecord = project.editSteps ?? { results: {}, snapshots: {} };
  const keep = <T,>(values: Record<number, T>) => Object.fromEntries(Object.entries(values).filter(([key]) => Number(key) < step));
  const before = record.snapshots[step - 1];
  return {
    ...(before ? withState(project, before) : project),
    editSteps: { results: keep(record.results), snapshots: keep(record.snapshots), reviewed: {} },
  };
};

/** 画面に出す文字(字幕・ずっと出す文字・場面ごとの文字)のうち、from と同じ物を to に書き換える(改行は無視して比べる)。 */
export const replaceShownText = (state: StepState, from: string, to: string): StepState => {
  const same = (text: string) => text.replace(/\n/g, "") === from;
  return {
    ...state,
    segments: state.segments.map((segment) => ({
      ...segment,
      caption: same(segment.caption) ? to : segment.caption,
      ...(segment.overlays
        ? { overlays: segment.overlays.map((overlay) => (same(overlay.text) ? { ...overlay, text: to } : overlay)) }
        : {}),
    })),
    globalOverlays: state.globalOverlays.map((overlay) => (same(overlay.text) ? { ...overlay, text: to } : overlay)),
  };
};

/**
 * 工程14で引っかかった言葉(広告で使えないことがある言葉など)を言い換えて、工程14をやり直す。
 * 工程14は工程13の結果から作り直すので、工程13の結果の方を書き換える。
 */
export const rewordAndRecheck = async (project: VideoProject, from: string, to: string, signal?: AbortSignal): Promise<VideoProject> => {
  const record = project.editSteps;
  const base = record?.snapshots[CHECK_STEP - 1];
  if (!record || !base) throw new Error(`工程${CHECK_STEP - 1}がまだ終わっていません`);
  const next: VideoProject = {
    ...project,
    editSteps: { ...record, snapshots: { ...record.snapshots, [CHECK_STEP - 1]: replaceShownText(base, from, to) } },
  };
  return runEditStep(next, CHECK_STEP, signal);
};

/** 途中まで終わっている時の、次に進める工程(まだ何もしていない・全部終わっている時は null)。 */
export const resumeStepOf = (project: VideoProject): number | null => {
  const results = project.editSteps?.results ?? {};
  if (!results[1]) return null;
  return EDIT_STEPS.find(({ step }) => !results[step])?.step ?? null;
};
