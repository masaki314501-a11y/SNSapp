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
import { TemplateEditor } from "./create/template/TemplateEditor";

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
 * 入れた動画と、今どの段かを覚えておく(2026-12-22 内藤さん「直した後生成に戻れんくない?」・2026-12-30 MASAKIさん「途中で閉じても、続きから」)。
 * アップロードが済んだ物だけ覚える。戻った時は、サーバーに置いた動画で出し直す。
 * v1(①②を1画面に並べていた頃)の覚えも読む(段は無いので1から)。
 */
const PICKS_KEY = "sns-app:input-picks:v2";
const OLD_PICKS_KEY = "sns-app:input-picks:v1";
type Step = 1 | 2 | 3 | 4;
type SavedPick = { name: string; mimeType: string; path: string };
type SavedPicks = {
  reference: SavedPick | null;
  source: SavedPick | null;
  sourceDuration: number | null;
  style: ExtractedStyle | null;
  step?: Step;
  /** 3の画面で型を作り始めた手本(手本を替えた時の案内と、戻った時に型の様子を出し直すのに使う)。 */
  madeFor?: string | null;
  /** 2の画面で「前に作った型を使う」から選んだ(4の「戻る」は2へ)。 */
  fromSaved?: boolean;
};
const savedOf = (picked: Picked | null): SavedPick | null =>
  picked?.path && !picked.busy && !picked.error ? { name: picked.name, mimeType: picked.mimeType, path: picked.path } : null;
const restoredOf = (saved: SavedPick | null | undefined): Picked | null =>
  saved?.path ? { name: saved.name, mimeType: saved.mimeType, path: saved.path, url: `/api/media/${saved.path}`, busy: null, error: null } : null;
const loadPicks = (): SavedPicks | null => {
  try {
    const text = window.localStorage.getItem(PICKS_KEY) ?? window.localStorage.getItem(OLD_PICKS_KEY);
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


/** 型づくりの様子。ref は、どの手本の型か(手本を替えた時に、前の手本の結果で進まないため)。 */
type TemplatePrep = { ref: string } & (
  | { phase: "making"; startedAt: number }
  | { phase: "done"; quick: boolean; note: string }
  | { phase: "mismatch"; message: string }
  | { phase: "error"; message: string }
);

/** 型づくりの様子を出す(作っている間は経った時間と、今の段階も)。違いが残っていても「合格」とは出さない。 */
const TemplatePrepStatus: React.FC<{ prep: TemplatePrep; onAccepted: () => void }> = ({ prep, onAccepted }) => {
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
        初めての手本は数十分かかることがあります。画面を閉じても、もう一度開くと続きから様子が出ます
        <TemplateProgressLine referencePath={prep.ref} />
      </span>
    );
  }
  if (prep.phase === "done") {
    const left = prep.note.includes("残ったまま");
    return (
      <span className={styles.prep} data-phase={left ? "warn" : "done"} role="status">
        <strong>{left ? "型ができました(手本と違う所が残ったまま進みます)" : prep.quick ? "保存してある型を使います" : "型ができました"}</strong>
        {prep.note}
      </span>
    );
  }
  if (prep.phase === "mismatch")
    return (
      <span className={styles.prep} data-phase="warn" role="status">
        <strong>型ができました(手本と違う所が残っています)</strong>
        {prep.message}
        {/* 2026-12-22 内藤さん「先行けんて」・2026-12-29「全く治せない」: 承知で進むか、直す流れをもう一度回す */}
        <span className={styles.prepButtons}>
          <button
            type="button"
            className="btn-outline w-fit"
            disabled={accepting}
            onClick={() => {
              setAccepting(true);
              setAcceptError(null);
              acceptReproMismatch(prep.ref)
                .then(onAccepted)
                .catch((error: unknown) => setAcceptError(toFriendlyErrorMessage(error, "進められませんでした")))
                .finally(() => setAccepting(false));
            }}
          >
            {accepting ? "印を付けています…" : "違いを承知で進む"}
          </button>
          <button
            type="button"
            className="btn-outline w-fit"
            disabled={accepting}
            onClick={() => {
              setAccepting(true);
              setAcceptError(null);
              retryReproFix(prep.ref)
                .then(onAccepted)
                .catch((error: unknown) => setAcceptError(toFriendlyErrorMessage(error, "もう一度直せませんでした")))
                .finally(() => setAccepting(false));
            }}
          >
            もう一度直す
          </button>
        </span>
        {acceptError ? <span>{acceptError}</span> : null}
      </span>
    );
  return (
    <span className={styles.prep} data-phase="warn" role="status">
      <strong>型を作れませんでした</strong>
      {prep.message}
    </span>
  );
};

/** 前に作った型(手本ごと)。/api/templates の答え。 */
type SavedTemplateItem = { referencePath: string; name: string | null; at: string | null; differences: number | null };

/** 2の画面の「前に作った型を使う」(小さく置く。開くと、型のある手本を新しい順に並べる)。 */
const SavedTemplates: React.FC<{ onPick: (item: SavedTemplateItem) => void }> = ({ onPick }) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<SavedTemplateItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open || items) return;
    fetch("/api/templates")
      .then((response) => response.json())
      .then((json: { items?: SavedTemplateItem[] }) => setItems(json.items ?? []))
      .catch((caught: unknown) => setError(toFriendlyErrorMessage(caught, "前に作った型を読めませんでした")));
  }, [open, items]);
  if (!open)
    return (
      <button type="button" className={styles.smallLink} onClick={() => setOpen(true)}>
        前に作った型を使う
      </button>
    );
  return (
    <div className={styles.savedList}>
      <span className={styles.savedHead}>
        前に作った型を使う(選ぶと「3 型を作る」を飛ばします)
        <button type="button" className={styles.smallLink} onClick={() => setOpen(false)}>
          閉じる
        </button>
      </span>
      {error ? <span className={styles.error}>{error}</span> : null}
      {items === null && !error ? <span className={styles.status}>読み込み中…</span> : null}
      {items?.length === 0 ? <span className={styles.status}>前に作った型はまだありません</span> : null}
      {items?.map((item) => (
        <button key={item.referencePath} type="button" className={styles.savedItem} onClick={() => onPick(item)}>
          <video src={`/api/media/${item.referencePath}#t=0.5`} muted playsInline preload="metadata" aria-hidden />
          <span className={styles.savedText}>
            <span className={styles.savedName}>{item.name ?? `名前の記録なし(${item.referencePath.replace(/^videos\//, "").slice(0, 8)}…)`}</span>
            <span className={styles.status}>
              {item.at ? new Date(item.at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : ""}
              {item.differences === null ? "" : item.differences === 0 ? "・再現テストの違い 0" : `・再現テストの違い ${item.differences}個残り`}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
};

/** 4の画面の、入れた物の1行(小さな絵と名前)。 */
const PickedRow: React.FC<{ label: string; picked: Picked | null }> = ({ label, picked }) => (
  <div className={styles.pickedRow}>
    {picked ? <video src={`${picked.url}#t=0.5`} muted playsInline preload="metadata" aria-hidden /> : <span className={styles.pickedEmpty} />}
    <span className={styles.savedText}>
      <span className={styles.status}>{label}</span>
      <span className={styles.savedName}>{picked?.name ?? "まだ入れていません"}</span>
    </span>
  </div>
);

const STEP_NAMES: Record<Step, string> = { 1: "カット動画", 2: "手本動画", 3: "型を作る", 4: "動画を作る" };

/**
 * 「作る」画面(トップ)。2026-12-30 MASAKIさん: 1画面で1つのことだけをする4つの画面にした
 * (前は①手本動画・②作る動画の枠を1画面に並べ、手本を入れたらすぐ裏で型を作っていた)。
 * 1 カット動画を入れる → 2 手本動画を入れる → 3 型を作る(押す → 進み具合 → 手本と並べて見る) → 4 その型で動画を作る(中身は今までどおり)。
 * - 上に「2／4 手本動画」のように今の段を出す。動画を入れるまで「次へ」は押せない。「戻る」でも入れた動画は消えない
 * - 手本を替えたら、前の手本の型では進めない(3で作り直す案内。前の型は消さない)
 * - 2の「前に作った型を使う」で選ぶと、3を飛ばして4へ
 * - 途中で閉じても、段と入れた動画を覚えていて続きから出す
 * 型は手本動画だけから作る(カット動画は型づくりに渡さない。/api/prepare-template に渡すのは手本だけ)。
 */
export const InputScreen: React.FC = () => {
  const router = useRouter();
  const [step, setStep] = useState<Step>(1);
  const [reference, setReference] = useState<Picked | null>(null);
  const [source, setSource] = useState<Picked | null>(null);
  const [sourceDuration, setSourceDuration] = useState<number | null>(null);
  /** 目安の待ち時間用。変換中は元の動画、アップロード中は変換後の動画の大きさ(MB)。 */
  const [sourceMegabytes, setSourceMegabytes] = useState(0);
  const [sourcePhase, setSourcePhase] = useState<{ task: "video-convert" | "video-upload"; progress: number } | null>(null);
  const [style, setStyle] = useState<ExtractedStyle | null>(null);
  const { extractStyleState, handleExtractStyleFromVideo, resetExtractStyleState } = useExtractStyleJob({ onDone: setStyle });
  const [prep, setPrep] = useState<TemplatePrep | null>(null);
  const [madeFor, setMadeFor] = useState<string | null>(null);
  const [fromSaved, setFromSaved] = useState(false);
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

  /** 手本の型を用意する(作る・保存してある型を読む。サーバーで同じ手本の型づくりは1つにまとまるので、閉じて開き直しても走っている物に合流する)。 */
  const startTemplate = async (path: string) => {
    const run = ++prepRun.current;
    const startedAt = Date.now();
    setPrep({ ref: path, phase: "making", startedAt });
    const result: TemplatePrep = await fetch("/api/prepare-template", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ styleReferences: [path] }),
    })
      .then(async (response) => {
        const json = (await response.json().catch(() => null)) as { ok?: boolean; note?: string; error?: string; cause?: string; code?: string } | null;
        if (json?.code === "repro-mismatch") return { ref: path, phase: "mismatch" as const, message: json.error ?? "" };
        if (!response.ok || !json?.ok) return { ref: path, phase: "error" as const, message: json?.cause ?? json?.error ?? `返事の番号 ${response.status}` };
        return { ref: path, phase: "done" as const, quick: Date.now() - startedAt < 5000, note: json.note ?? "" };
      })
      .catch((error: unknown) => ({ ref: path, phase: "error" as const, message: toFriendlyErrorMessage(error, "つながりませんでした") }));
    if (prepRun.current === run) setPrep(result);
  };

  // 覚えておいた段と動画を出し直す(閉じて開き直した時・型の画面から戻った時)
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
    setMadeFor(saved.madeFor ?? null);
    setFromSaved(Boolean(saved.fromSaved));
    // 段は、入れてある物で行ける所まで(カット動画が無ければ1、手本が無ければ2)
    const want = saved.step ?? 1;
    const reachable: Step = !savedSource ? 1 : !savedReference ? 2 : want;
    setStep(reachable);
    // 3・4へ戻った時は、この手本の型の様子を出し直す(保存した型を読むだけならすぐ終わる。作っている最中なら合流する)
    if (savedReference?.path && reachable >= 3 && (saved.madeFor === savedReference.path || (reachable === 4 && saved.fromSaved))) void startTemplate(savedReference.path);
  }, []);
  useEffect(() => {
    if (!restored.current) return;
    const picks: SavedPicks = { reference: savedOf(reference), source: savedOf(source), sourceDuration, style, step, madeFor, fromSaved };
    try {
      if (!picks.reference && !picks.source && step === 1) window.localStorage.removeItem(PICKS_KEY);
      else window.localStorage.setItem(PICKS_KEY, JSON.stringify(picks));
      window.localStorage.removeItem(OLD_PICKS_KEY);
    } catch {
      // 覚えられなくても、入れる事はできる
    }
  }, [reference, source, sourceDuration, style, step, madeFor, fromSaved]);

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

  /** 手本を替える時は、前の手本の型づくりの様子を捨てる(前の型そのものはサーバーに残る)。 */
  const forgetPrep = () => {
    prepRun.current++;
    setPrep(null);
  };

  const pickReference = async (file: File) => {
    setReference({ name: file.name, url: URL.createObjectURL(file), mimeType: file.type, busy: "アップロード中…", path: null, error: null });
    setStyle(null);
    resetExtractStyleState();
    forgetPrep();
    setFromSaved(false);
    try {
      const path = await uploadVideoFile(file, (percent) =>
        setReference((prev) => prev && { ...prev, busy: percent < 100 ? `アップロード中… ${percent}%` : "保存中…" })
      );
      setReference((prev) => prev && { ...prev, busy: null, path });
      // 「前に作った型を使う」に名前で出すため、名前だけ覚える(型の中身には関わらない)
      void fetch("/api/templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ referencePath: path, name: file.name }) }).catch(() => undefined);
      // 字幕の色・書体・出し方を手本から読む(工程で読む「型」とは別。編集画面の初めの見た目に使う)
      void handleExtractStyleFromVideo(path);
    } catch (error) {
      setReference((prev) => prev && { ...prev, busy: null, error: toFriendlyErrorMessage(error, "手本動画を入れられませんでした") });
    }
  };

  /** 2の「前に作った型を使う」で選んだ手本。3を飛ばして4へ(4で保存してある型を読んで確かめる)。 */
  const pickSaved = (item: SavedTemplateItem) => {
    const name = item.name ?? item.referencePath.replace(/^videos\//, "");
    setReference({ name, url: `/api/media/${item.referencePath}`, mimeType: "video/mp4", busy: null, path: item.referencePath, error: null });
    setStyle(null);
    resetExtractStyleState();
    forgetPrep();
    setFromSaved(true);
    void handleExtractStyleFromVideo(item.referencePath);
    void startTemplate(item.referencePath);
    setStep(4);
  };

  const reading = extractStyleState.status === "processing";
  const sourceReady = Boolean(source?.path && !source.busy && !source.error && sourceDuration !== null);
  const referenceReady = Boolean(reference?.path && !reference.busy && !reference.error);
  /** 今の手本の型が使える(前の手本の型では進まない)。 */
  const templateOk = Boolean(reference?.path && prep?.ref === reference.path && prep.phase === "done");
  const ready = sourceReady && referenceReady && templateOk && !reading;

  // 4へ来たのに今の手本の型の様子が無い時(閉じて開き直した等)は、保存してある型を読みに行く。型が無ければ3へ戻す
  useEffect(() => {
    if (step !== 4 || !reference?.path) return;
    if (prep?.ref === reference.path) return;
    if (fromSaved || madeFor === reference.path) void startTemplate(reference.path);
    else setStep(3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, reference?.path]);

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
    // 作った後に最初の画面を開いたら、1から(入れた動画は残す。前の4のままだと、同じ物をもう一度作りかねない)
    try {
      const picks: SavedPicks = { reference: savedOf(reference), source: savedOf(source), sourceDuration, style, step: 1, madeFor, fromSaved };
      window.localStorage.setItem(PICKS_KEY, JSON.stringify(picks));
    } catch {
      // 覚えられなくても、作る事はできる
    }
    router.push("/create/steps/1");
  };

  const goto = (next: Step) => {
    setStep(next);
    window.scrollTo({ top: 0 });
  };
  /** 3へ入る時: この手本で前に型を作り始めていれば、その様子を出し直す(型の画面で直して戻った時も、直した型で読み直す)。 */
  const enterTemplateStep = () => {
    if (reference?.path && madeFor === reference.path && prep?.ref !== reference.path) void startTemplate(reference.path);
    goto(3);
  };
  const makeTemplate = () => {
    if (!reference?.path) return;
    setMadeFor(reference.path);
    void startTemplate(reference.path);
  };

  const replacedReference = Boolean(madeFor && reference?.path && madeFor !== reference.path);
  const prepHere = prep && reference?.path && prep.ref === reference.path ? prep : null;

  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <span className={styles.brand}>Clipcraft</span>
        <a href={MANUAL_URL} target="_blank" rel="noopener noreferrer" className={styles.barLink}>
          使い方
        </a>
      </header>

      <main className={styles.main}>
        <div className={styles.stepHead}>
          <span className={styles.stepNow} aria-live="polite">
            {step}／4 {STEP_NAMES[step]}
          </span>
          <ol className={styles.flow} aria-label="流れ">
            {([1, 2, 3, 4] as const).map((item) => (
              <li key={item} className={item === step ? styles.now : undefined} aria-current={item === step ? "step" : undefined}>
                {item} {STEP_NAMES[item]}
              </li>
            ))}
          </ol>
        </div>

        {step === 1 ? (
          <>
            <h1 className={styles.title}>カット動画を入れる</h1>
            <div className={styles.single}>
              <Slot
                no="1"
                label="カット動画"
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
              <button type="button" className={styles.primary} disabled={!sourceReady} onClick={() => goto(2)}>
                次へ
              </button>
              {/* 作りかけがある時だけ、1行だけ出す(無い時は何も出さない) */}
              {draftHref ? (
                <Link href={draftHref} className={styles.resume}>
                  作りかけを続ける
                </Link>
              ) : null}
            </div>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <h1 className={styles.title}>手本動画を入れる</h1>
            <div className={styles.single}>
              <Slot
                no="2"
                label="手本動画"
                what="まねしたい、できあがった動画(型はこの動画だけから作ります)"
                hint="見た目をまねする、完成した動画を入れる"
                tone="reference"
                picked={reference}
                onPick={(file) => void pickReference(file)}
                onClear={() => {
                  setReference(null);
                  setStyle(null);
                  resetExtractStyleState();
                  forgetPrep();
                  setFromSaved(false);
                }}
              />
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.primary} disabled={!referenceReady} onClick={enterTemplateStep}>
                次へ
              </button>
              <div className={styles.navRow}>
                <button type="button" className={styles.textButton} onClick={() => goto(1)}>
                  戻る
                </button>
              </div>
              <SavedTemplates onPick={pickSaved} />
            </div>
          </>
        ) : null}

        {step === 3 && reference?.path ? (
          <>
            <h1 className={styles.title}>型を作る</h1>
            <PickedRow label="手本動画" picked={reference} />
            {replacedReference && !prepHere ? (
              <span className={styles.prep} data-phase="warn" role="status">
                <strong>手本を替えました</strong>
                前の手本で作った型は使いません(前の型は消さずに残っています)。「型を作る」を押して、この手本の型を作ってください
              </span>
            ) : null}
            {prepHere ? (
              <TemplatePrepStatus prep={prepHere} onAccepted={() => reference.path && void startTemplate(reference.path)} />
            ) : (
              <button type="button" className={styles.primary} onClick={makeTemplate}>
                型を作る
              </button>
            )}
            {prepHere?.phase === "error" ? (
              <button type="button" className="btn-outline w-fit" onClick={makeTemplate}>
                もう一度作る
              </button>
            ) : null}
            {/* 出来た型を、手本と並べて見る(再現テストが合わなくても、門が止めた型を出す) */}
            {prepHere && (prepHere.phase === "done" || prepHere.phase === "mismatch") ? (
              <div className={styles.compare}>
                <span className={styles.status}>出来た型を、手本と並べて見る(場面を選ぶと、その時刻の手本に型を描きます)</span>
                <TemplateEditor key={`${prepHere.ref}-${prepHere.phase}`} referencePath={reference.path} compareOnly />
                <Link href={`/create/template?ref=${encodeURIComponent(reference.path)}`} className={styles.resume}>
                  型を見る・直す
                </Link>
                <TemplateIssuesPanel referencePath={reference.path} compact />
              </div>
            ) : null}
            <div className={styles.actions}>
              <button type="button" className={styles.primary} disabled={!templateOk} onClick={() => goto(4)}>
                次へ
              </button>
              <div className={styles.navRow}>
                <button type="button" className={styles.textButton} onClick={() => goto(2)}>
                  戻る
                </button>
              </div>
            </div>
          </>
        ) : null}

        {step === 4 ? (
          <>
            <h1 className={styles.title}>その型で動画を作る</h1>
            <PickedRow label="カット動画" picked={source} />
            <PickedRow label="手本動画(この手本の型で作ります)" picked={reference} />
            {prepHere ? <TemplatePrepStatus prep={prepHere} onAccepted={() => reference?.path && void startTemplate(reference.path)} /> : null}
            {prepHere && prepHere.phase !== "done" && prepHere.phase !== "making" ? (
              <button type="button" className="btn-outline w-fit" onClick={enterTemplateStep}>
                3 型を作る で確かめる
              </button>
            ) : null}
            {!sourceReady ? <span className={styles.error}>カット動画がまだ入っていません。「1 カット動画」で入れてください</span> : null}
            {reading ? <span className={styles.status}>手本の見た目を読み取り中…</span> : null}
            <div className={styles.actions}>
              <button type="button" className={styles.primary} disabled={!ready} onClick={make}>
                作る
              </button>
              <div className={styles.navRow}>
                <button type="button" className={styles.textButton} onClick={() => (fromSaved ? goto(2) : enterTemplateStep())}>
                  戻る
                </button>
              </div>
              {draftHref ? (
                <Link href={draftHref} className={styles.resume}>
                  作りかけを続ける
                </Link>
              ) : null}
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
};
