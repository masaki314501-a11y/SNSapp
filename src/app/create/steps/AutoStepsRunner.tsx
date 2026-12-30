"use client";

import { TemplateProgressLine } from "@/components/TemplateProgressLine";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveProject, type VideoProject } from "@/lib/videoProject";
import { ReproStopError, StepStopError, TEMPLATE_PREP_TITLE, acceptReproMismatch, nextAutoStepOf, prepareTemplate, retryReproFix, runEditStep } from "@/lib/editSteps/client";
import { AUTO_STEPS, EDIT_STEPS, FIRST_SHOWN_STEP } from "@/lib/editSteps/steps";
import { toFriendlyErrorMessage } from "@/lib/friendlyError";
import { useWakeLock } from "../useWakeLock";

const FIRST_AUTO = AUTO_STEPS[0];
const LAST_AUTO = AUTO_STEPS[AUTO_STEPS.length - 1];

/**
 * 設定も選ぶ物も確かめる物も無い工程(工程1〜7)を、画面を出さずに続けて実行する(2026-12-15 内藤さん)。
 * まだ結果の無い一番前の自動の工程から順に実行し、全部済んだら画面を出す最初の工程(工程8)へ進む。
 * 止まった時(誤り・手本の再現テストの違い)だけ、ここで理由を出して止める。
 * 2026-12-15 内藤さん: 工程を始める前に、手本の型の用意(保存の確認・読み直し・測り直し・新しく測る・再現テスト)を済ませる(running が 0 の間)。
 */
export const AutoStepsRunner: React.FC<{ project: VideoProject; onProject: (project: VideoProject) => void }> = ({
  project,
  onProject,
}) => {
  const router = useRouter();
  const [running, setRunning] = useState<number | null>(null);
  const [error, setError] = useState<{ message: string; reproReference?: string; stop?: StepStopError } | null>(null);
  const started = useRef(false);
  const [prepared, setPrepared] = useState(false);
  const preparedRef = useRef(false);
  useWakeLock(running !== null);
  // 型を用意している間の経った時間(2026-12-22 内藤さん「型を作ってるタイミングもわかりにくい」)
  const [prepStartedAt, setPrepStartedAt] = useState<number | null>(null);
  const [prepReference, setPrepReference] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (running !== 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  const prepSeconds = prepStartedAt !== null ? Math.max(0, Math.round((now - prepStartedAt) / 1000)) : 0;

  const run = async (start: VideoProject) => {
    let current = start;
    // 工程を始める前に、手本の型を用意する(まだ実行する工程がある時だけ)
    if (nextAutoStepOf(current) !== null && !preparedRef.current) {
      setRunning(0);
      setPrepStartedAt(Date.now());
      setPrepReference(current.styleReferences?.[0]?.path ?? null);
      try {
        await prepareTemplate(current);
      } catch (caught) {
        setRunning(null);
        setError(
          caught instanceof ReproStopError
            ? { message: caught.message, reproReference: caught.referencePath }
            : caught instanceof StepStopError
              ? { message: caught.message, stop: caught }
              : { message: toFriendlyErrorMessage(caught, "手本から型を用意できませんでした") }
        );
        return;
      }
      preparedRef.current = true;
      setPrepared(true);
    }
    for (let step = nextAutoStepOf(current); step !== null; step = nextAutoStepOf(current)) {
      setRunning(step);
      try {
        current = await runEditStep(current, step);
      } catch (caught) {
        setRunning(null);
        setError(
          caught instanceof ReproStopError
            ? { message: caught.message, reproReference: caught.referencePath }
            : caught instanceof StepStopError
              ? { message: caught.message, stop: caught }
              : { message: toFriendlyErrorMessage(caught, `工程${step}を実行できませんでした`) }
        );
        return;
      }
      saveProject(current);
      onProject(current);
    }
    setRunning(null);
    router.replace(`/create/steps/${FIRST_SHOWN_STEP}`);
  };

  // 開いたら、すぐに続きの自動の工程から実行する(開発中の二重の呼び出しでも1回だけ)
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void Promise.resolve().then(() => run(project));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 開いた時に1回だけ始める
  }, []);

  const retry = () => {
    setError(null);
    void run(project);
  };
  /** 手本の再現テストで残った違いを見たうえで、この型のまま進む。 */
  const acceptAndRetry = async (referencePath: string, retryFix = false) => {
    try {
      await (retryFix ? retryReproFix(referencePath) : acceptReproMismatch(referencePath));
    } catch (caught) {
      setError({ message: toFriendlyErrorMessage(caught, "進められませんでした") });
      return;
    }
    retry();
  };

  const results = project.editSteps?.results ?? {};
  return (
    <main className="flow-main flex flex-col gap-4">
      <div className="step-heading">
        <span className="step-heading-no">
          工程 {String(FIRST_AUTO).padStart(2, "0")}〜{String(LAST_AUTO).padStart(2, "0")}
        </span>
        <span className="step-heading-title">自動で進めています</span>
      </div>
      <p className="text-sm" style={{ color: "var(--muted)" }}>
        設定も選ぶ物も無い工程は、画面を出さずに続けて実行します。終わると工程{FIRST_SHOWN_STEP}の画面へ進みます。
        AIの料金と、数分から数十分の待ち時間がかかります。この画面は開いたままにしてください。
      </p>
      <ol className="auto-steps" aria-label="自動で進める工程">
        <li className={`auto-step ${prepared ? "done" : running === 0 ? "now" : "wait"}`} aria-current={running === 0 ? "step" : undefined}>
          <span className="auto-step-no">00</span>
          <span className="auto-step-title">
            {TEMPLATE_PREP_TITLE}
            {running === 0 ? (
              <span className="block text-xs" style={{ color: "var(--muted)" }}>
                型を作っています。保存してある型があればすぐ済みます。初めての手本は、測って確かめるので数分かかります
                <TemplateProgressLine referencePath={prepReference} />
              </span>
            ) : null}
          </span>
          <span className="auto-step-state">
            {prepared ? "済み" : running === 0 ? `作成中… ${Math.floor(prepSeconds / 60)}:${String(prepSeconds % 60).padStart(2, "0")}` : ""}
          </span>
        </li>
        {EDIT_STEPS.filter((item) => item.auto).map((item) => {
          const state = results[item.step] ? "done" : running === item.step ? "now" : "wait";
          return (
            <li key={item.step} className={`auto-step ${state}`} aria-current={state === "now" ? "step" : undefined}>
              <span className="auto-step-no">{String(item.step).padStart(2, "0")}</span>
              <span className="auto-step-title">{item.title}</span>
              <span className="auto-step-state">{state === "done" ? "済み" : state === "now" ? "実行中…" : ""}</span>
            </li>
          );
        })}
      </ol>
      {error ? (
        <div className="flex flex-col gap-2">
          {error.stop ? (
            // 2026-12-15 内藤さん: どの工程で・何が原因で止まったか・どうすればよいかを分けて出す
            <div className="panel flex flex-col gap-2" role="alert" style={{ borderRadius: 12, padding: 16, borderLeft: "4px solid var(--accent)" }}>
              <p style={{ fontWeight: 700, margin: 0 }}>
                {error.stop.step > 0 ? `工程${error.stop.step}` : ""}
                {error.stop.title ? `「${error.stop.title}」` : ""}で止まりました
              </p>
              <p style={{ margin: 0 }}>
                <span style={{ color: "var(--muted)" }}>原因: </span>
                {error.stop.info.cause}
              </p>
              {error.stop.info.advice ? (
                <p style={{ margin: 0 }}>
                  <span style={{ color: "var(--muted)" }}>どうすればよいか: </span>
                  {error.stop.info.advice}
                </p>
              ) : null}
              <p className="text-sm" style={{ margin: 0, color: "var(--muted)" }}>
                {error.stop.step > 0
                  ? `工程${error.stop.step}より前の工程の結果は残っています。もう一度押すと、工程${error.stop.step}から続けます。`
                  : "工程はまだ始まっていません。もう一度押すと、型の用意からやり直します。"}
              </p>
              {error.stop.info.detail ? (
                <details className="text-sm" style={{ color: "var(--muted)" }}>
                  <summary style={{ minHeight: 44, display: "flex", alignItems: "center", cursor: "pointer" }}>調べる人向けの記録</summary>
                  <p style={{ margin: 0, wordBreak: "break-word" }}>{error.stop.info.detail}</p>
                </details>
              ) : null}
            </div>
          ) : (
            <p className="badge-pill danger w-fit">{error.message}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {error.reproReference ? (
              <>
                <button type="button" className="btn-primary" onClick={() => void acceptAndRetry(error.reproReference!)}>
                  違いを承知で進む
                </button>
                <button type="button" className="btn-outline" onClick={() => void acceptAndRetry(error.reproReference!, true)}>
                  もう一度直す
                </button>
              </>
            ) : (
              <button type="button" className="btn-primary" onClick={retry}>
                止まった工程からもう一度
              </button>
            )}
            <Link href="/" className="btn-outline">
              最初の画面へ戻る
            </Link>
          </div>
        </div>
      ) : null}
    </main>
  );
};
