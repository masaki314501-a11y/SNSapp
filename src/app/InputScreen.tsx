"use client";

import { TemplateProgressLine } from "@/components/TemplateProgressLine";
import { useEffect, useRef, useState } from "react";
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
import { acceptReproMismatch, resumeStepOf, retryReproFix } from "@/lib/editSteps/client";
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

/**
 * 入れた①②を覚えておく(2026-12-22 内藤さん「直した後生成に戻れんくない?」: 型の画面へ移って戻ると①②が空になり、「作る」へ進めなかった)。
 * アップロードが済んだ物だけ覚える。戻った時は、サーバーに置いた動画で出し直す。
 */
const PICKS_KEY = "sns-app:input-picks:v1";
type SavedPick = { name: string; mimeType: string; path: string };
type SavedPicks = { reference: SavedPick | null; source: SavedPick | null; sourceDuration: number | null; style: ExtractedStyle | null };
const savedOf = (picked: Picked | null): SavedPick | null =>
  picked?.path && !picked.busy && !picked.error ? { name: picked.name, mimeType: picked.mimeType, path: picked.path } : null;
const restoredOf = (saved: SavedPick | null | undefined): Picked | null =>
  saved?.path ? { name: saved.name, mimeType: saved.mimeType, path: saved.path, url: `/api/media/${saved.path}`, busy: null, error: null } : null;
const loadPicks = (): SavedPicks | null => {
  try {
    const text = window.localStorage.getItem(PICKS_KEY);
    return text ? (JSON.parse(text) as SavedPicks) : null;
  } catch {
    return null;
  }
};

/** 縦動画を1本入れる枠。入れたら、その動画の最初の場面と名前を出す。 */
const Slot: React.FC<{
  no: string;
  label: string;
  /** 何を入れるか(1行)。 */
  what: string;
  /** 枠の中の説明(入れる前だけ出す)。 */
  hint: string;
  tone: "reference" | "source";
  picked: Picked | null;
  onPick: (file: File) => void;
  onClear: () => void;
  children?: React.ReactNode;
}> = ({ no, label, what, hint, tone, picked, onPick, onClear, children }) => {
  const [over, setOver] = useState(false);
  return (
    <div className={`${styles.slot} ${tone === "reference" ? styles.toneReference : styles.toneSource}`}>
      <span className={styles.slotLabel}>
        <span className={styles.slotNo} aria-hidden>
          {no}
        </span>
        {label}
      </span>
      <span className={styles.slotWhat}>{what}</span>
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

/** 手本を入れた時に始める型づくりの様子。 */
type TemplatePrep =
  | { phase: "making"; startedAt: number }
  | { phase: "done"; quick: boolean; note: string }
  | { phase: "mismatch"; message: string }
  | { phase: "error"; message: string };

/** 型づくりの様子を1行で出す(作っている間は経った時間も)。 */
const TemplatePrepStatus: React.FC<{ prep: TemplatePrep; referencePath: string | null; onAccepted: () => void }> = ({ prep, referencePath, onAccepted }) => {
  const [now, setNow] = useState(() => Date.now());
  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  useEffect(() => {
    if (prep.phase !== "making") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [prep.phase]);
  if (prep.phase === "making") {
    const seconds = Math.max(0, Math.round((now - prep.startedAt) / 1000));
    return (
      <span className={styles.prep} data-phase="making" role="status">
        <strong>型を作っています({Math.floor(seconds / 60)}分{String(seconds % 60).padStart(2, "0")}秒)</strong>
        初めての手本は数分かかります。待たずに「作る」を押しても大丈夫です(型ができてから工程が進みます)
        <TemplateProgressLine referencePath={referencePath} />
      </span>
    );
  }
  if (prep.phase === "done")
    return (
      <span className={styles.prep} data-phase="done" role="status">
        <strong>{prep.quick ? "保存してある型を使います" : "型ができました"}</strong>
        {prep.note}
      </span>
    );
  if (prep.phase === "mismatch")
    return (
      <span className={styles.prep} data-phase="warn" role="status">
        <strong>型ができました(手本と違う所が残っています)</strong>
        {prep.message}
        {/* 2026-12-22 内藤さん「先行けんて」: この画面には進むボタンが無く、「作る」の後の画面にしか無かった */}
        {referencePath ? (
          <button
            type="button"
            className="btn-outline w-fit"
            disabled={accepting}
            onClick={() => {
              setAccepting(true);
              setAcceptError(null);
              acceptReproMismatch(referencePath)
                .then(onAccepted)
                .catch((error: unknown) => setAcceptError(toFriendlyErrorMessage(error, "進められませんでした")))
                .finally(() => setAccepting(false));
            }}
          >
            {accepting ? "印を付けています…" : "違いを承知で進む"}
          </button>
        ) : null}
        {/* 2026-12-29 内藤さん「全く治せない」: 進むだけでなく、直す流れをもう一度回せるようにした */}
        {referencePath ? (
          <button
            type="button"
            className="btn-outline w-fit"
            disabled={accepting}
            onClick={() => {
              setAccepting(true);
              setAcceptError(null);
              retryReproFix(referencePath)
                .then(onAccepted)
                .catch((error: unknown) => setAcceptError(toFriendlyErrorMessage(error, "もう一度直せませんでした")))
                .finally(() => setAccepting(false));
            }}
          >
            もう一度直す
          </button>
        ) : null}
        {acceptError ? <span>{acceptError}</span> : null}
      </span>
    );
  return (
    <span className={styles.prep} data-phase="warn" role="status">
      <strong>型を作れませんでした</strong>
      {prep.message}。「作る」を押すと、工程の前にもう一度作ります
    </span>
  );
};

/**
 * 「入れる」画面(トップ。2026-12-15 内藤さんが試作を見て「いいと思う。進めて」)。
 * 手本動画と作る動画の2つを入れて「作る」を押すだけ。設定・説明・工程の一覧は出さない
 * (長さ・出す場所は工程8・10の画面で、タイトルは編集画面で決める。空ならAIが決める)。
 * 「作る」を押すと、工程1〜7(画面の無い工程)を続けて自動で実行する画面へ進む。
 * 前の流れの「動画を選ぶ」「見た目の手本を選ぶ」「工程を始める前に」の3画面を、この1画面にまとめた。
 * 2026-12-22 内藤さん「どっちに何いれるかわかりにくい」: 枠に①②の番号と色を付け、何を入れるかを1行ずつ書いた。
 * 「型を作ってるタイミングもわかりにくい」: 手本を入れたらすぐ型づくりを始め、作っている間・できた・作れなかったを出す。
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
  const [prep, setPrep] = useState<TemplatePrep | null>(null);
  /** 入れ直した時に、前の手本の型づくりの結果で上書きしないための番号。 */
  const prepRun = useRef(0);
  /** 作りかけ(工程の結果が残っているプロジェクト)の続きの行き先。無ければ null。 */
  const [draftHref, setDraftHref] = useState<string | null>(null);

  useEffect(() => {
    const project = loadProject();
    if (!project?.editSteps?.results[1]) return;
    const resumeFrom = resumeStepOf(project);
    // 工程が全部済んでいれば、編集画面から続ける
    setDraftHref(resumeFrom ? `/create/steps/${resumeFrom}` : "/edit");
  }, []);
  useEffect(() => () => [reference, source].forEach((item) => item && item.url.startsWith("blob:") && URL.revokeObjectURL(item.url)), [reference, source]);
  // 覚えておいた①②を出し直す(型の画面などから戻った時)。手本は、型の様子も出し直す(保存した型を読むだけなので、すぐ終わる)
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const saved = loadPicks();
    if (!saved) return;
    const savedReference = restoredOf(saved.reference);
    const savedSource = restoredOf(saved.source);
    if (savedReference) setReference(savedReference);
    if (savedSource && saved.sourceDuration !== null) {
      setSource(savedSource);
      setSourceDuration(saved.sourceDuration);
    }
    if (saved.style) setStyle(saved.style);
    if (savedReference?.path) void startTemplate(savedReference.path);
  }, []);
  useEffect(() => {
    if (!restored.current) return;
    const picks: SavedPicks = { reference: savedOf(reference), source: savedOf(source), sourceDuration, style };
    try {
      if (!picks.reference && !picks.source) window.localStorage.removeItem(PICKS_KEY);
      else window.localStorage.setItem(PICKS_KEY, JSON.stringify(picks));
    } catch {
      // 覚えられなくても、入れる事はできる
    }
  }, [reference, source, sourceDuration, style]);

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

  /** 手本の型づくりを始める(工程の前の「手本から型を用意する」と同じ物。サーバーで同じ手本の型づくりは1つにまとまる)。 */
  const startTemplate = async (path: string) => {
    const run = ++prepRun.current;
    const startedAt = Date.now();
    setPrep({ phase: "making", startedAt });
    const result: TemplatePrep = await fetch("/api/prepare-template", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ styleReferences: [path] }),
    })
      .then(async (response) => {
        const json = (await response.json().catch(() => null)) as { ok?: boolean; note?: string; error?: string; cause?: string; code?: string } | null;
        if (json?.code === "repro-mismatch") return { phase: "mismatch" as const, message: json.error ?? "" };
        if (!response.ok || !json?.ok) return { phase: "error" as const, message: json?.cause ?? json?.error ?? `返事の番号 ${response.status}` };
        return { phase: "done" as const, quick: Date.now() - startedAt < 5000, note: json.note ?? "" };
      })
      .catch((error: unknown) => ({ phase: "error" as const, message: toFriendlyErrorMessage(error, "つながりませんでした") }));
    if (prepRun.current === run) setPrep(result);
  };

  const pickReference = async (file: File) => {
    setReference({ name: file.name, url: URL.createObjectURL(file), mimeType: file.type, busy: "アップロード中…", path: null, error: null });
    setStyle(null);
    resetExtractStyleState();
    prepRun.current++;
    setPrep(null);
    try {
      const path = await uploadVideoFile(file, (percent) =>
        setReference((prev) => prev && { ...prev, busy: percent < 100 ? `アップロード中… ${percent}%` : "保存中…" })
      );
      setReference((prev) => prev && { ...prev, busy: null, path });
      // 字幕の色・書体・出し方を手本から読む(工程で読む「型」とは別。編集画面の初めの見た目に使う)
      void handleExtractStyleFromVideo(path);
      void startTemplate(path);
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
        <p className={styles.lead}>
          <span className={styles.leadReference}>①手本動画</span>の見た目(字幕・タイトル・枠・色)で、
          <span className={styles.leadSource}>②作る動画</span>を編集します
        </p>

        <div className={styles.slots}>
          <Slot
            no="①"
            label="手本動画"
            what="まねしたい、できあがった動画"
            hint="見た目をまねする、完成した動画を入れる"
            tone="reference"
            picked={reference}
            onPick={(file) => void pickReference(file)}
            onClear={() => {
              setReference(null);
              setStyle(null);
              resetExtractStyleState();
              prepRun.current++;
              setPrep(null);
            }}
          >
            {reading ? <span className={styles.status}>見た目を読み取り中…</span> : null}
            {prep ? <TemplatePrepStatus prep={prep} referencePath={reference?.path ?? null} onAccepted={() => reference?.path && void startTemplate(reference.path)} /> : null}
            {/* 2026-12-16 内藤さん: 型をプレビューで見て、自分でも直せる(直した後は、型の画面の「入れる画面に戻る」で戻る。①②は覚えてある) */}
            {reference?.path && !reading ? (
              <Link href={`/create/template?ref=${encodeURIComponent(reference.path)}`} className={styles.resume}>
                型を見る・直す
              </Link>
            ) : null}
            {/* 2026-12-17: この手本の型に、直っていない悪い所があれば、作る前に出す */}
            {reference?.path && !reading ? <TemplateIssuesPanel referencePath={reference.path} compact /> : null}
          </Slot>
          <Slot
            no="②"
            label="作る動画"
            what="編集を付けたい、カット済みの素材"
            hint="話している人を撮って、カットした動画を入れる"
            tone="source"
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
