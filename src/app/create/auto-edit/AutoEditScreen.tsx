"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { loadProject, saveProject, type VideoProject } from "@/lib/videoProject";
import { ChevronRightIcon } from "@/components/icons";
import { AUTO_STEPS, EDIT_STEPS, FIRST_SHOWN_STEP } from "@/lib/editSteps/steps";
import { resumeStepOf } from "@/lib/editSteps/client";
import { hasReferenceVideo } from "@/lib/referenceVideo";
import { ReferenceVideoRequired } from "@/components/ReferenceVideoRequired";

const EmptyState: React.FC = () => (
  <main className="flow-main">
    <div className="notice-block">
      <span className="notice-block-title">対象の動画がありません</span>
      <p>まずは動画を選び、使う範囲を決めてください。</p>
      <a href="/create" className="btn-primary self-start px-5">
        動画を選ぶ
      </a>
    </div>
  </main>
);

/** タイトルの長さの上限。サーバー(api/edit-step)と合わせる。 */
const MAX_TITLE_LENGTH = 40;

/**
 * 工程を始める前の設定の画面(/create/auto-edit。URLは前のまま)。
 * 2026-12-15 内藤さん: 工程を続けて自動で流す「AIで自動編集」はやめた(一括で走らせると途中のズレに気づけないため)。
 * ここでは、タイトル・長さの上限・出す場所だけを決め、工程1(または続きの工程)のページへ進む。
 * 同じ日の内藤さんの決めで、設定も選ぶ物も無い工程(工程1〜7)は画面を出さずに続けて自動で実行し、工程8〜10は1つずつ画面で進める。
 */
export const AutoEditScreen: React.FC = () => {
  const router = useRouter();
  const [project, setProject] = useState<VideoProject | null>(null);
  const [hasCheckedProject, setHasCheckedProject] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorageからの一度きりの初期ハイドレーション
    setProject(loadProject());
    setHasCheckedProject(true);
  }, []);

  if (!hasCheckedProject) return null;
  const keepCount = project ? (project.cutKeepRanges ?? project.segments).length : 0;
  if (!project || keepCount === 0) return <EmptyState />;

  const videoReady = hasReferenceVideo(project.styleReferences);
  const update = (patch: Partial<VideoProject>) => {
    const next = { ...project, ...patch };
    setProject(next);
    saveProject(next);
  };

  // 前に途中まで進めた時は、続きの工程のページから始められる
  const resumeFrom = resumeStepOf(project);

  const startOver = () => {
    if (project.editSteps?.results[1] && !window.confirm("今までの工程の結果を消して、工程1からやり直しますか?")) return;
    update({ editSteps: { results: {}, snapshots: {}, reviewed: {} } });
    router.push("/create/steps/1");
  };

  return (
    <>
      <main className="flow-main">
        <div className="step-heading">
          <span className="step-heading-no">始める前に</span>
          <span className="step-heading-title">工程の進め方</span>
        </div>
        <p className="flow-lead">
          工程は全部で{EDIT_STEPS.length}つです。設定も選ぶ物も無い工程{AUTO_STEPS[0]}〜{AUTO_STEPS[AUTO_STEPS.length - 1]}は、画面を出さずに続けて自動で進めます。
          工程{FIRST_SHOWN_STEP}〜{EDIT_STEPS.length}(長さ・BGM・チェック)は1つずつ画面で決めて、プレビューで確かめながら進みます。
        </p>

        {videoReady ? null : <ReferenceVideoRequired />}

        {videoReady ? (
          <>
            <label className="flex flex-col gap-2">
              <span className="field-label">
                左上のタイトル<span className="ml-2 text-xs font-normal" style={{ color: "var(--muted)" }}>空ならAIが決めます</span>
              </span>
              <input
                type="text"
                value={project.autoEditTitle ?? ""}
                onChange={(e) => update({ autoEditTitle: e.target.value })}
                maxLength={MAX_TITLE_LENGTH}
                placeholder="例: 知っておきたい〇〇5選"
                className="field-input"
              />
            </label>

            <label className="flex flex-col gap-2">
              <span className="field-label">
                長さの上限(秒)<span className="ml-2 text-xs font-normal" style={{ color: "var(--muted)" }}>短くしたい時だけ</span>
              </span>
              <input
                type="number"
                min={5}
                max={180}
                value={project.targetDurationSeconds ?? ""}
                placeholder="例: 30"
                onChange={(e) => update({ targetDurationSeconds: Number(e.target.value) || null })}
                className="field-input"
                style={{ width: 140 }}
              />
            </label>

            <label className="flex flex-col gap-2">
              <span className="field-label">どこに出す動画か</span>
              <select
                value={project.publishZone ?? "tiktok"}
                onChange={(e) => update({ publishZone: e.target.value as "tiktok" | "ad" })}
                className="field-input"
              >
                <option value="tiktok">TikTok投稿</option>
                <option value="ad">広告(文字が隠れない範囲が狭くなります)</option>
              </select>
            </label>

            <a href="/edit" className="self-start text-sm underline" style={{ color: "var(--muted)", minHeight: 44, display: "inline-flex", alignItems: "center" }}>
              AIを使わず、自分で編集する
            </a>
          </>
        ) : null}
      </main>

      {videoReady ? (
        <div className="bottom-action-bar">
          {resumeFrom ? (
            <>
              <button type="button" onClick={() => router.push(`/create/steps/${resumeFrom}`)} className="btn-primary">
                続きの工程へ(工程{resumeFrom})
                <ChevronRightIcon size={18} />
              </button>
              <button type="button" onClick={startOver} className="btn-outline">
                工程1からやり直す
              </button>
            </>
          ) : (
            <>
              {project.editSteps?.results[1] ? (
                <button type="button" onClick={() => router.push("/create/steps")} className="btn-primary">
                  工程の画面へ(全部の工程が終わっています)
                  <ChevronRightIcon size={18} />
                </button>
              ) : null}
              <button type="button" onClick={startOver} className={project.editSteps?.results[1] ? "btn-outline" : "btn-primary"}>
                {project.editSteps?.results[1] ? "工程1からやり直す" : "工程1から始める"}
                {project.editSteps?.results[1] ? null : <ChevronRightIcon size={18} />}
              </button>
            </>
          )}
        </div>
      ) : null}
    </>
  );
};
