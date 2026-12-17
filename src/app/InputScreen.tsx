"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DEFAULT_CAPTION_ANIMATION,
  DEFAULT_CAPTION_FONT_FAMILY,
  DEFAULT_CAPTION_FONT_SIZE,
  DEFAULT_CAPTION_POSITION,
  DEFAULT_CAPTION_STYLE,
  DEFAULT_CLIP_VOLUME,
  DEFAULT_FADE_IN_OUT,
  DEFAULT_PRIMARY_COLOR,
  loadProject,
  saveProject,
} from "@/lib/videoProject";
import { prepareVideoFile } from "./create/prepareVideoFile";
import { uploadVideoFile } from "./create/uploadVideoFile";
import { useExtractStyleJob, type ExtractedStyle } from "./create/useExtractStyleJob";
import { WaitTime } from "@/components/WaitTime";
import { toFriendlyErrorMessage } from "@/lib/friendlyError";
import { resumeStepOf } from "@/lib/editSteps/client";
import styles from "./input.module.css";
import { TemplateIssuesPanel } from "./create/template/TemplateIssuesPanel";

/**
 * 使い方マニュアル(public/docs/manual)。Claudeを持っていない人も、アプリと同じID・パスワードで開けるよう、アプリの中に置く。
 * 別の場所にした時は .env の NEXT_PUBLIC_MANUAL_URL で差し替えられる。
 */
const MANUAL_URL = process.env.NEXT_PUBLIC_MANUAL_URL || "/docs/manual/index.html";

/** 動画の長さ(秒)を読む。Safari は一部の mov/mp4 で長さが最初 Infinity のままなので、末尾へ送って確かめる。 */
const readVideoDurationInSeconds = (file: File): Promise<number> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const videoEl = document.createElement("video");
    videoEl.preload = "metadata";
    const finish = (duration: number) => {
      URL.revokeObjectURL(url);
      if (!Number.isFinite(duration) || duration <= 0) reject(new Error("動画の長さを取得できませんでした"));
      else resolve(duration);
    };
    videoEl.onloadedmetadata = () => {
      if (!Number.isFinite(videoEl.duration)) {
        videoEl.ontimeupdate = () => {
          videoEl.ontimeupdate = null;
          finish(videoEl.duration);
        };
        videoEl.currentTime = Number.MAX_SAFE_INTEGER;
        return;
      }
      finish(videoEl.duration);
    };
    videoEl.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("動画の長さを取得できませんでした"));
    };
    videoEl.src = url;
  });

/** 枠1つ分の状態。path はアップロードが終わってから入る。 */
type Picked = {
  name: string;
  url: string;
  mimeType: string;
  /** 作業中の言葉(変換中・アップロード中)。終わったら null。 */
  busy: string | null;
  path: string | null;
  error: string | null;
};

/** 縦動画を1本入れる枠。入れたら、その動画の最初の場面と名前を出す。 */
const Slot: React.FC<{
  label: string;
  hint: string;
  picked: Picked | null;
  onPick: (file: File) => void;
  onClear: () => void;
  children?: React.ReactNode;
}> = ({ label, hint, picked, onPick, onClear, children }) => {
  const [over, setOver] = useState(false);
  return (
    <div className={styles.slot}>
      <span className={styles.slotLabel}>{label}</span>
      <label
        className={`${styles.frame} ${over ? styles.over : ""} ${picked ? styles.filled : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files?.[0];
          if (file) onPick(file);
        }}
      >
        {picked ? (
          <video src={picked.url} muted playsInline preload="metadata" aria-label={`${label}のプレビュー`} />
        ) : (
          <span className={styles.frameText}>
            <span className={styles.plus} aria-hidden>
              +
            </span>
            {hint}
          </span>
        )}
        <input
          type="file"
          accept="video/*"
          className={styles.hidden}
          aria-label={`${label}を選ぶ`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            // 同じファイルを選び直せるよう、選んだ状態は毎回空に戻す
            e.target.value = "";
            if (file) onPick(file);
          }}
        />
      </label>
      {picked ? (
        <span className={styles.slotFoot}>
          <span className={styles.fileName}>{picked.name}</span>
          {picked.busy ? null : (
            <button type="button" className={styles.textButton} onClick={onClear}>
              入れ直す
            </button>
          )}
        </span>
      ) : null}
      {picked?.busy ? <span className={styles.status}>{picked.busy}</span> : null}
      {picked?.error ? <span className={styles.error}>{picked.error}</span> : null}
      {children}
    </div>
  );
};

/**
 * 「入れる」画面(トップ。2026-12-15 内藤さんが試作を見て「いいと思う。進めて」)。
 * 手本動画と作る動画の2つを入れて「作る」を押すだけ。設定・説明・工程の一覧は出さない
 * (長さ・出す場所は工程8・10の画面で、タイトルは編集画面で決める。空ならAIが決める)。
 * 「作る」を押すと、工程1〜7(画面の無い工程)を続けて自動で実行する画面へ進む。
 * 前の流れの「動画を選ぶ」「見た目の手本を選ぶ」「工程を始める前に」の3画面を、この1画面にまとめた。
 */
export const InputScreen: React.FC = () => {
  const router = useRouter();
  const [reference, setReference] = useState<Picked | null>(null);
  const [source, setSource] = useState<Picked | null>(null);
  const [sourceDuration, setSourceDuration] = useState<number | null>(null);
  /** 目安の待ち時間用。変換中は元の動画、アップロード中は変換後の動画の大きさ(MB)。 */
  const [sourceMegabytes, setSourceMegabytes] = useState(0);
  const [sourcePhase, setSourcePhase] = useState<{ task: "video-convert" | "video-upload"; progress: number } | null>(null);
  const [style, setStyle] = useState<ExtractedStyle | null>(null);
  const { extractStyleState, handleExtractStyleFromVideo, resetExtractStyleState } = useExtractStyleJob({ onDone: setStyle });
  /** 作りかけ(工程の結果が残っているプロジェクト)の続きの行き先。無ければ null。 */
  const [draftHref, setDraftHref] = useState<string | null>(null);

  useEffect(() => {
    const project = loadProject();
    if (!project?.editSteps?.results[1]) return;
    const resumeFrom = resumeStepOf(project);
    // 工程が全部済んでいれば、編集画面から続ける
    setDraftHref(resumeFrom ? `/create/steps/${resumeFrom}` : "/edit");
  }, []);
  useEffect(() => () => [reference, source].forEach((item) => item && URL.revokeObjectURL(item.url)), [reference, source]);

  const pickSource = async (file: File) => {
    const base = { name: file.name, url: URL.createObjectURL(file), mimeType: file.type, path: null, error: null };
    setSource({ ...base, busy: "準備中…" });
    setSourceDuration(null);
    setSourceMegabytes(file.size / 1024 / 1024);
    try {
      // どの端末でも書き出せる形式にそろえてから送る(理由は prepareVideoFile.ts)。長さも変換後の動画で読む
      setSourcePhase({ task: "video-convert", progress: 0 });
      const prepared = await prepareVideoFile(file, (percent) => {
        setSourcePhase({ task: "video-convert", progress: percent / 100 });
        setSource((prev) => prev && { ...prev, busy: `どの端末でも使える形式に変換中… ${percent}%` });
      });
      const url = prepared === file ? base.url : URL.createObjectURL(prepared);
      setSourceMegabytes(prepared.size / 1024 / 1024);
      const duration = await readVideoDurationInSeconds(prepared);
      setSourceDuration(duration);
      setSourcePhase({ task: "video-upload", progress: 0 });
      const path = await uploadVideoFile(prepared, (percent) => {
        setSourcePhase({ task: "video-upload", progress: percent / 100 });
        setSource((prev) => prev && { ...prev, url, busy: percent < 100 ? `アップロード中… ${percent}%` : "保存中…" });
      });
      setSource((prev) => prev && { ...prev, url, busy: null, path });
    } catch (error) {
      setSource((prev) => prev && { ...prev, busy: null, error: toFriendlyErrorMessage(error, "動画を入れられませんでした") });
    } finally {
      setSourcePhase(null);
    }
  };

  const pickReference = async (file: File) => {
    setReference({ name: file.name, url: URL.createObjectURL(file), mimeType: file.type, busy: "アップロード中…", path: null, error: null });
    setStyle(null);
    resetExtractStyleState();
    try {
      const path = await uploadVideoFile(file, (percent) =>
        setReference((prev) => prev && { ...prev, busy: percent < 100 ? `アップロード中… ${percent}%` : "保存中…" })
      );
      setReference((prev) => prev && { ...prev, busy: null, path });
      // 字幕の色・書体・出し方を手本から読む(工程で読む「型」とは別。編集画面の初めの見た目に使う)
      void handleExtractStyleFromVideo(path);
    } catch (error) {
      setReference((prev) => prev && { ...prev, busy: null, error: toFriendlyErrorMessage(error, "手本動画を入れられませんでした") });
    }
  };

  const reading = extractStyleState.status === "processing";
  const ready = Boolean(reference?.path && source?.path && sourceDuration !== null && !reading);

  const make = () => {
    if (!ready || !reference?.path || !source?.path || sourceDuration === null) return;
    if (draftHref && !window.confirm("作りかけの動画を消して、新しく作りますか?")) return;
    const range = { startFromSeconds: 0, durationInSeconds: sourceDuration };
    saveProject({
      videoPath: source.path,
      videoFileName: source.name,
      videoDurationInSeconds: sourceDuration,
      primaryColor: style?.primaryColor ?? DEFAULT_PRIMARY_COLOR,
      captionStyle: style?.captionStyle ?? DEFAULT_CAPTION_STYLE,
      fontFamily: style?.fontFamily ?? DEFAULT_CAPTION_FONT_FAMILY,
      captionPosition: style?.captionPosition ?? DEFAULT_CAPTION_POSITION,
      fontSize: DEFAULT_CAPTION_FONT_SIZE,
      fadeInOut: DEFAULT_FADE_IN_OUT,
      // 動画全体を1つの「使う範囲」として渡す(作る動画はカット済みの前提)
      segments: [
        {
          key: crypto.randomUUID(),
          caption: "",
          ...range,
          captionAnimation: style?.captionAnimation ?? DEFAULT_CAPTION_ANIMATION,
          volume: DEFAULT_CLIP_VOLUME,
        },
      ],
      cutKeepRanges: [range],
      styleReferences: [{ path: reference.path, mimeType: reference.mimeType || "video/mp4" }],
      styleReferenceApplied: style !== null,
      sfx: [],
      bgm: null,
      editSteps: { results: {}, snapshots: {}, reviewed: {} },
    });
    router.push("/create/steps/1");
  };

  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <span className={styles.brand}>Clipcraft</span>
        <a href={MANUAL_URL} target="_blank" rel="noopener noreferrer" className={styles.barLink}>
          使い方
        </a>
      </header>

      <main className={styles.main}>
        <ol className={styles.flow} aria-label="流れ">
          <li className={styles.now}>入れる</li>
          <li>作る</li>
          <li>確かめて書き出す</li>
        </ol>

        <h1 className={styles.title}>手本みたいに作る</h1>

        <div className={styles.slots}>
          <Slot
            label="手本動画"
            hint="見た目を真似る動画"
            picked={reference}
            onPick={(file) => void pickReference(file)}
            onClear={() => {
              setReference(null);
              setStyle(null);
              resetExtractStyleState();
            }}
          >
            {reading ? <span className={styles.status}>見た目を読み取り中…</span> : null}
            {/* 2026-12-16 内藤さん: 型をプレビューで見て、自分でも直せる */}
            {reference?.path && !reading ? (
              <Link href={`/create/template?ref=${encodeURIComponent(reference.path)}`} className={styles.resume}>
                型を見る・直す
              </Link>
            ) : null}
            {/* 2026-12-17: この手本の型に、直っていない悪い所があれば、作る前に出す */}
            {reference?.path && !reading ? <TemplateIssuesPanel referencePath={reference.path} compact /> : null}
          </Slot>
          <Slot
            label="作る動画"
            hint="カット済みの動画"
            picked={source}
            onPick={(file) => void pickSource(file)}
            onClear={() => {
              setSource(null);
              setSourceDuration(null);
            }}
          >
            {/* 終わった時に実績を記録できるよう、いつも置いておく(作業中だけ目安と経過時間が出る) */}
            <WaitTime
              task={sourcePhase?.task ?? "video-upload"}
              units={sourceMegabytes}
              active={sourcePhase !== null}
              failed={Boolean(source?.error)}
              progress={sourcePhase?.progress ?? null}
              className={styles.status}
            />
          </Slot>
        </div>

        <div className={styles.actions}>
          <button type="button" className={styles.primary} disabled={!ready} onClick={make}>
            作る
          </button>
          {/* 作りかけがある時だけ、1行だけ出す(無い時は何も出さない) */}
          {draftHref ? (
            <Link href={draftHref} className={styles.resume}>
              作りかけを続ける
            </Link>
          ) : null}
        </div>
      </main>
    </div>
  );
};
