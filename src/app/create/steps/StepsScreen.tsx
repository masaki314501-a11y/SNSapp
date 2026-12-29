"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Player } from "@remotion/player";
import { StandardVideo } from "@video/templates/standard/StandardVideo";
import { getStandardVideoDurationInFrames } from "@video/templates/standard/duration";
import { VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from "@video/shared/constants";
import { buildStandardVideoProps, loadProject, saveProject, type VideoProject } from "@/lib/videoProject";
import type { EditStepsRecord } from "@/lib/editSteps/logic";
import {
  CHECK_STEP,
  RETRY_STEP_BY_CHECK,
  ReproStopError,
  acceptReproMismatch,
  retryReproFix,
  dropResultsFrom,
  nextAutoStepOf,
  rewordAndRecheck,
  runEditStep,
  runSelfReview,
  stepToRetry,
} from "@/lib/editSteps/client";
import type { AdRiskFinding } from "@/lib/editSteps/checklist";
import { toFriendlyErrorMessage } from "@/lib/friendlyError";
import { ChevronRightIcon } from "@/components/icons";
import { uploadAudioFile } from "@/components/editor/uploadAudioFile";
import { AUTO_STEPS, EDIT_STEPS, FIRST_SHOWN_STEP, isAutoStep, stepOfKind } from "@/lib/editSteps/steps";
import { useWakeLock } from "../useWakeLock";
import { hasReferenceVideo } from "@/lib/referenceVideo";
import { ReferenceVideoRequired } from "@/components/ReferenceVideoRequired";
import { AutoStepsRunner } from "./AutoStepsRunner";

/** 広告で使えないことがある言葉を、その場で言い換える欄。 */
const RewordField: React.FC<{ finding: AdRiskFinding; disabled: boolean; onApply: (to: string) => void }> = ({
  finding,
  disabled,
  onApply,
}) => {
  const [value, setValue] = useState(finding.text);
  const at = finding.text.indexOf(finding.word);
  const next = value.trim();
  return (
    <div className="flex flex-col gap-1 rounded-md p-2" style={{ border: "1px solid var(--border)" }}>
      <span className="font-semibold">
        「{finding.text.slice(0, at)}
        <span style={{ color: "var(--danger-text, crimson)", textDecoration: "underline" }}>{finding.word}</span>
        {finding.text.slice(at + finding.word.length)}」({finding.law})
      </span>
      <span style={{ color: "var(--muted)" }}>{finding.why}</span>
      <span className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          className="field-input text-xs"
          style={{ flex: 1, minWidth: 160 }}
          value={value}
          aria-label={`「${finding.text}」の言い換え`}
          onChange={(e) => setValue(e.target.value)}
        />
        <button
          type="button"
          className="btn-outline px-2 py-0.5 text-xs"
          disabled={disabled || !next || next === finding.text}
          onClick={() => onApply(next)}
        >
          この言葉に直す
        </button>
      </span>
    </div>
  );
};

/**
 * 「工程ごとに編集」画面。編集マニュアルの工程を、1工程=1ページで1つずつ進める(/create/steps/<工程の番号>)。
 * まとめてAIに任せると工程ごとの誤差が大きかったため、工程ごとに結果(何をしたか・その時点の動画)を見て確かめてから次へ進む。
 * 気に入らない工程は、その工程からやり直せる(後ろの工程の結果は消える)。
 * stepが無い時(/create/steps)は、まだ終わっていない最初の工程のページへ移る。
 * 設定も選ぶ物も無い工程(工程1〜7)は画面を出さず、AutoStepsRunner が続けて実行する(2026-12-15 内藤さん)。
 */
export const StepsScreen: React.FC<{ step?: number }> = ({ step: pageStep }) => {
  const router = useRouter();
  const [project, setProject] = useState<VideoProject | null>(null);
  const [hasChecked, setHasChecked] = useState(false);
  const [running, setRunning] = useState<number | null>(null);
  const [error, setError] = useState<{ step: number; message: string; reproReference?: string } | null>(null);
  const [bgmUploading, setBgmUploading] = useState(false);
  // 工程を実行している間は、スマホの画面を消さない
  useWakeLock(running !== null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorageからの一度きりの初期ハイドレーション
    setProject(loadProject());
    setHasChecked(true);
  }, []);

  const record: EditStepsRecord = project?.editSteps ?? { results: {}, snapshots: {} };
  const doneCount = EDIT_STEPS.filter(({ step }) => record.results[step]).length;
  const nextStep = EDIT_STEPS.find(({ step }) => !record.results[step])?.step ?? CHECK_STEP;

  // 工程の番号が無い・まだ前の工程が終わっていない工程を開いた時は、進められる工程のページへ移る
  const reachable = (step: number) => step === 1 || Boolean(record.snapshots[step - 1]);
  // 自動の工程のページは、自動の工程が全部済んでいれば、次の工程のページへ移る
  const autoDone = project ? nextAutoStepOf(project) === null : false;
  const redirectTo =
    hasChecked && project && running === null && (pageStep === undefined || !reachable(pageStep) || (isAutoStep(pageStep) && autoDone))
      ? nextStep
      : null;
  useEffect(() => {
    if (redirectTo !== null) router.replace(`/create/steps/${redirectTo}`);
  }, [redirectTo, router]);

  const props = useMemo(
    () =>
      project && project.segments.length > 0
        ? buildStandardVideoProps({
            videoPath: project.videoPath,
            segments: project.segments,
            primaryColor: project.primaryColor,
            captionStyle: project.captionStyle,
            fontFamily: project.fontFamily,
            captionPosition: project.captionPosition,
            fontSize: project.fontSize,
            fadeInOut: project.fadeInOut,
            sfxClips: project.sfx,
            bgm: project.bgm,
            globalOverlays: project.globalOverlays,
            globalShapes: project.globalShapes,
            framing: project.framing,
            captionTextStyleId: project.captionTextStyleId,
            captionYPercent: project.captionYPercent,
            captionLayout: project.captionLayout,
            videoAdjust: project.videoAdjust,
          })
        : null,
    [project]
  );

  if (!hasChecked) return null;
  if (!project) {
    return (
      <main className="flow-main">
        <div className="panel flex flex-col items-center gap-3 p-10 text-center">
          <p className="text-sm font-medium">対象の動画がありません</p>
          <Link href="/" className="btn-primary px-4 py-1.5 text-sm">
            動画を入れる
          </Link>
        </div>
      </main>
    );
  }
  // 手本動画が無い時は、作りかけのプロジェクトでも工程を進めない(2026-12-15 内藤さん)
  if (!hasReferenceVideo(project.styleReferences)) {
    return (
      <main className="flow-main">
        <ReferenceVideoRequired />
      </main>
    );
  }
  if (redirectTo !== null || pageStep === undefined) return null;
  if (isAutoStep(pageStep)) return <AutoStepsRunner project={project} onProject={setProject} />;

  const current = EDIT_STEPS.find((item) => item.step === pageStep) ?? EDIT_STEPS[0];
  const step = current.step;
  const result = record.results[step];
  /** 工程を実行する。できたら true(「次の工程へ」から呼んだ時に、そのまま次へ進むため)。 */
  const runStep = async (): Promise<boolean> => {
    if (step > 1 && !record.snapshots[step - 1]) return false;
    setRunning(step);
    setError(null);
    try {
      const ran = await runEditStep(project, step);
      // 新しい型での初回は、工程10の確かめで作り直す所が出たら、その工程から1回だけ作り直す(「実行中…」のまま。2026-12-23)
      const next = step === CHECK_STEP && ran.editSteps?.results[CHECK_STEP]?.selfReview ? await runSelfReview(ran) : ran;
      setProject(next);
      saveProject(next);
      return true;
    } catch (caught) {
      setError(
        caught instanceof ReproStopError
          ? { step, message: caught.message, reproReference: caught.referencePath }
          : { step, message: toFriendlyErrorMessage(caught, "工程を実行できませんでした") }
      );
      return false;
    } finally {
      setRunning(null);
    }
  };
  /**
   * 次の工程へ進む。まだ実行していない時は、今の設定(何も設定していなければそのまま)で実行してから進む
   * (2026-12-22 内藤さん「なんも設定しない時は実行押すことなく次へ行けるようにしたい」)。
   */
  const runAndNext = async () => {
    if (result || (await runStep())) router.push(`/create/steps/${step + 1}`);
  };

  /** 手本の再現テストで残った違いを見たうえで、この型のまま進む。 */
  const acceptAndRun = async (referencePath: string, retryFix = false) => {
    try {
      await (retryFix ? retryReproFix(referencePath) : acceptReproMismatch(referencePath));
    } catch (caught) {
      setError({ step, message: toFriendlyErrorMessage(caught, "進められませんでした") });
      return;
    }
    await runStep();
  };

  /** 引っかかった言葉を言い換えて、工程14をやり直す(チェックし直す)。 */
  const reword = async (from: string, to: string) => {
    setRunning(CHECK_STEP);
    setError(null);
    try {
      const next = await rewordAndRecheck(project, from, to);
      setProject(next);
      saveProject(next);
    } catch (caught) {
      setError({ step: CHECK_STEP, message: toFriendlyErrorMessage(caught, "直せませんでした") });
    } finally {
      setRunning(null);
    }
  };

  const checks = record.results[CHECK_STEP]?.checks ?? [];
  const reviewed = record.reviewed ?? {};
  // 要修正の項目も、目で見て問題なければ「このままでよい」にチェックすれば進める
  const ngCount = checks.filter((item) => item.status === "ng" && !reviewed[item.id]).length;
  const fixFrom = stepToRetry(checks.filter((item) => !reviewed[item.id]));
  const toConfirm = checks.filter((item) => item.status !== "ok");
  const unreviewed = checks.filter((item) => item.status === "review" && !reviewed[item.id]).length;
  const canFinish = Boolean(record.results[CHECK_STEP]) && ngCount === 0 && unreviewed === 0 && running === null;
  const finishHint = !record.results[CHECK_STEP]
    ? "「実行」を押して、チェック項目を確かめてください"
    : ngCount > 0
      ? `直す必要がある項目が${ngCount}つあります。直す工程へ戻ってやり直すか、問題なければ「このままでよい」にチェックしてください`
      : unreviewed > 0
        ? `目で確かめる項目があと${unreviewed}つあります`
        : "すべてのチェック項目を満たしました";
  /** 工程の前に決めておく設定(長さの上限・どこに出す動画か・BGMの曲)を変える。 */
  const updateSettings = (patch: Partial<VideoProject>) => {
    const next: VideoProject = { ...project, ...patch };
    setProject(next);
    saveProject(next);
  };
  const chooseBgm = async (file: File | undefined) => {
    if (!file) return;
    setBgmUploading(true);
    try {
      const uploaded = await uploadAudioFile(file);
      updateSettings({ stepBgmChoice: { src: uploaded.path, label: uploaded.fileName } });
    } catch (caught) {
      setError({ step: 13, message: toFriendlyErrorMessage(caught, "曲を読み込めませんでした") });
    } finally {
      setBgmUploading(false);
    }
  };
  /** 確かめてほしいことに、まとめてチェックを付ける・外す(2026-12-22 内藤さん「一括チェックつけるがない」)。 */
  const allReviewed = toConfirm.length > 0 && toConfirm.every((item) => reviewed[item.id]);
  const reviewAll = (value: boolean) => {
    const next: VideoProject = {
      ...project,
      editSteps: { ...record, reviewed: { ...reviewed, ...Object.fromEntries(toConfirm.map((item) => [item.id, value])) } },
    };
    setProject(next);
    saveProject(next);
  };
  const toggleReviewed = (id: string) => {
    const next: VideoProject = { ...project, editSteps: { ...record, reviewed: { ...reviewed, [id]: !reviewed[id] } } };
    setProject(next);
    saveProject(next);
  };
  const goTo = (target: number) => router.push(`/create/steps/${target}`);
  /** 直す工程からやり直す。自動の工程は画面が無いので、そこから後ろの結果を消して、自動で流し直す。 */
  const redoFrom = (target: number) => {
    if (!isAutoStep(target)) return goTo(target);
    if (!window.confirm(`工程${target}から自動でやり直します。工程${target}から後ろの結果は消えます。よろしいですか?`)) return;
    const next = dropResultsFrom(project, target);
    setProject(next);
    saveProject(next);
    goTo(target);
  };
  const redoLabel = (target: number) => (isAutoStep(target) ? `工程${target}から自動でやり直す` : `工程${target}へ戻ってやり直す`);
  const shownSteps = EDIT_STEPS.filter((item) => !item.auto);

  return (
    <main className="flow-main flex flex-col gap-4">
      {/* 工程の進み具合。終わった工程と今の工程だけ押せる。先の工程は押せない(工程は1つずつ順に進める) */}
      <div className="flex flex-col gap-2">
        <span className="text-xs" style={{ color: "var(--muted)" }}>
          工程 {step} / {EDIT_STEPS.length}(終わった工程 {doneCount}。工程{AUTO_STEPS[0]}〜{AUTO_STEPS[AUTO_STEPS.length - 1]}は自動で済ませました)
        </span>
        <div className="step-rail" role="list" aria-label="工程の進み具合">
          {shownSteps.map((item) => {
            const done = Boolean(record.results[item.step]);
            const open = reachable(item.step);
            return (
              <button
                key={item.step}
                type="button"
                role="listitem"
                aria-label={`工程${item.step} ${item.title}${done ? "(完了)" : open ? "" : "(まだ進めません)"}`}
                aria-current={item.step === step ? "step" : undefined}
                disabled={!open}
                onClick={() => goTo(item.step)}
                className={`step-rail-dot${item.step === step ? " now" : done ? " done" : ""}`}
              />
            );
          })}
        </div>
      </div>

      {/* 縦動画のプレビューを主役にする(2026-12-15 見た目の作り直し) */}
      {props ? (
        <div>
          <div className="step-stage">
            <Player
              component={StandardVideo}
              inputProps={props}
              durationInFrames={Math.max(getStandardVideoDurationInFrames(props), 1)}
              fps={VIDEO_FPS}
              compositionWidth={VIDEO_WIDTH}
              compositionHeight={VIDEO_HEIGHT}
              style={{ width: "100%", height: "100%" }}
              controls
              clickToPlay
            />
          </div>
        </div>
      ) : null}

      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-2">
          <div className="step-heading">
            <span className="step-heading-no">工程 {String(step).padStart(2, "0")}</span>
            <span className="step-heading-title">{current.title}</span>
            {current.usesAi ? (
              <span className="badge-pill ml-auto" style={{ fontSize: 12, minHeight: 22 }}>
                AI
              </span>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-sm" style={{ color: "var(--muted)" }}>
              {current.detail}
              {current.usesAi ? "。AIの料金と数十秒の待ち時間がかかります" : ""}
            </span>
          </div>
        </div>

        {step === stepOfKind(12) ? (
          <label className="editor-field">
            <span>長さの上限(秒)。短くしたい時だけ入れます。空なら動画の長さのまま</span>
            <input
              type="number"
              min={5}
              max={180}
              value={project.targetDurationSeconds ?? ""}
              placeholder="例: 30"
              onChange={(e) => updateSettings({ targetDurationSeconds: Number(e.target.value) || null })}
              style={{ width: 90 }}
            />
          </label>
        ) : null}
        {step === stepOfKind(13) ? (
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <span>曲:</span>
            <span className="font-semibold">{project.stepBgmChoice?.label ?? "選んでいません"}</span>
            <span className="btn-outline px-3 py-1 text-sm" style={{ cursor: "pointer" }}>
              {bgmUploading ? "読み込み中…" : "曲を選ぶ"}
              <input type="file" accept="audio/*" className="sr-only" onChange={(e) => void chooseBgm(e.target.files?.[0])} />
            </span>
            {project.stepBgmChoice ? (
              <button type="button" className="btn-outline px-3 py-1 text-sm" onClick={() => updateSettings({ stepBgmChoice: null })}>
                外す
              </button>
            ) : null}
            <span className="text-xs" style={{ color: "var(--muted)" }}>
              商用で使ってよい曲を選んでください。入れない時は、曲を選ばずに下の「実行して次へ」を押します
            </span>
          </label>
        ) : null}
        {step === CHECK_STEP ? (
          <label className="editor-field">
            <span>どこに出す動画か(文字が隠れない範囲が変わります)</span>
            <select
              value={project.publishZone ?? "tiktok"}
              onChange={(e) => updateSettings({ publishZone: e.target.value as "tiktok" | "ad" })}
            >
              <option value="tiktok">TikTok投稿</option>
              <option value="ad">広告</option>
            </select>
          </label>
        ) : null}

        <button
          type="button"
          className={result ? "btn-outline self-start px-4 py-2 text-sm" : "btn-primary self-start px-4 py-2 text-sm"}
          disabled={running !== null}
          onClick={() => void runStep()}
        >
          {running === step ? "実行中…" : result ? "やり直す" : "実行"}
        </button>
        {result ? (
          <div className="flex flex-col gap-1 p-3 text-sm" style={{ background: "var(--background-elevated-2)", borderLeft: "2px solid var(--foreground)" }}>
            <span className="font-semibold">✓ {result.note}</span>
            {result.details?.map((line, index) => (
              <span key={index} className="text-xs" style={{ color: "var(--muted)" }}>
                ・{line}
              </span>
            ))}
          </div>
        ) : null}
        {/* 自動で進めた工程(工程1〜7)には画面が無いので、何をしたかは、画面を出す最初の工程のページでまとめて見られるようにする */}
        {step === FIRST_SHOWN_STEP && AUTO_STEPS.some((item) => record.results[item]) ? (
          <details className="auto-results text-sm">
            <summary>
              工程{AUTO_STEPS[0]}〜{AUTO_STEPS[AUTO_STEPS.length - 1]}で何をしたか(自動で進めた工程)
            </summary>
            <ul className="flex flex-col gap-2">
              {EDIT_STEPS.filter((item) => item.auto && record.results[item.step]).map((item) => (
                <li key={item.step} className="flex flex-col gap-1">
                  <span className="font-semibold">
                    工程{item.step} {item.title}: {record.results[item.step].note}
                  </span>
                  {record.results[item.step].details?.map((line, index) => (
                    <span key={index} className="text-xs" style={{ color: "var(--muted)" }}>
                      ・{line}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {/* 自動で満たしている項目(○)は出さず、確かめてほしい物(目で確かめる項目と、直す必要がある項目)だけを出す */}
        {/* 2026-12-15: 後ろの工程を続けて自動で流すボタンは外した。直す工程のページへ戻り、そこから1つずつ進める */}
        {step === CHECK_STEP && fixFrom !== null && running === null ? (
          <button type="button" className="btn-primary self-start px-4 py-2 text-sm" onClick={() => redoFrom(fixFrom)}>
            {redoLabel(fixFrom)}
          </button>
        ) : null}
        {step === CHECK_STEP && toConfirm.length > 0 ? (
          <ul className="flex flex-col gap-2 text-xs">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">確かめてほしいこと</span>
              <button
                type="button"
                className="btn-outline px-2 py-0.5 text-xs"
                disabled={running !== null}
                onClick={() => reviewAll(!allReviewed)}
              >
                {allReviewed ? "チェックを全部外す" : "全部にチェックを付ける"}
              </button>
            </span>
            {toConfirm.map((item) => {
              const retryStep = RETRY_STEP_BY_CHECK[item.id];
              return (
                <li key={item.id} className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    aria-label={item.status === "ng" ? `${item.label}はこのままでよい` : `${item.label}を確かめた`}
                    checked={Boolean(reviewed[item.id])}
                    onChange={() => toggleReviewed(item.id)}
                    disabled={running !== null}
                    style={{ marginTop: 2 }}
                  />
                  <span className="flex flex-col gap-1">
                    <span className="font-semibold">
                      {item.status === "ng" ? (
                        <span className="mr-1" style={{ color: "var(--danger-text, crimson)" }}>
                          要修正
                        </span>
                      ) : null}
                      {item.label}
                    </span>
                    <span style={{ color: "var(--muted)" }}>{item.detail}</span>
                    {item.findings?.map((finding) => (
                      <RewordField
                        key={`${finding.text}|${finding.word}`}
                        finding={finding}
                        disabled={running !== null}
                        onApply={(to) => void reword(finding.text, to)}
                      />
                    ))}
                    {item.status === "ng" ? (
                      <span className="flex flex-wrap items-center gap-2">
                        {retryStep ? (
                          <button
                            type="button"
                            className="btn-outline px-2 py-0.5 text-xs"
                            disabled={running !== null}
                            onClick={() => redoFrom(retryStep)}
                          >
                            {redoLabel(retryStep)}
                          </button>
                        ) : null}
                        <span style={{ color: "var(--muted)" }}>見て問題なければ、左にチェック(このままでよい)</span>
                      </span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
        {error?.step === step ? <p className="badge-pill danger w-fit">{error.message}</p> : null}
        {error?.step === step && error.reproReference ? (
          <button type="button" className="btn-outline w-fit" disabled={running !== null} onClick={() => void acceptAndRun(error.reproReference!)}>
            違いを承知で進む
          </button>
        ) : null}
        {error?.step === step && error.reproReference ? (
          <button type="button" className="btn-outline w-fit" disabled={running !== null} onClick={() => void acceptAndRun(error.reproReference!, true)}>
            もう一度直す
          </button>
        ) : null}
      </section>

      <div className="bottom-action-bar">
        {step === CHECK_STEP ? (
          <>
            <span className="text-xs text-center" style={{ color: "var(--muted)" }}>
              {finishHint}
            </span>
            <button type="button" className="btn-primary" disabled={!canFinish} onClick={() => router.push("/edit")}>
              生成完了(編集画面へ)
              <ChevronRightIcon size={18} />
            </button>
          </>
        ) : (
          <button type="button" className="btn-primary" disabled={running !== null} onClick={() => void runAndNext()}>
            {running === step ? "実行中…" : result ? `次の工程へ(工程${step + 1})` : `実行して次へ(工程${step + 1})`}
            <ChevronRightIcon size={18} />
          </button>
        )}
        {step > 1 && !isAutoStep(step - 1) ? (
          <button type="button" className="btn-outline" disabled={running !== null} onClick={() => goTo(step - 1)}>
            前の工程へ(工程{step - 1})
          </button>
        ) : null}
      </div>
    </main>
  );
};
