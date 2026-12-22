"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Player, type PlayerRef } from "@remotion/player";
import { StandardVideo } from "@video/templates/standard/StandardVideo";
import { getStandardVideoDurationInFrames } from "@video/templates/standard/duration";
import { MIN_CLIPS, MAX_CLIPS, MAX_SFX_CLIPS } from "@video/templates/standard/schema";
import { VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH, DEFAULT_CLIP_DURATION_IN_SECONDS } from "@video/shared/constants";
import {
  CAPTION_FONT_FAMILY_OPTIONS,
  CAPTION_FONT_SIZE_OPTIONS,
  CAPTION_POSITION_OPTIONS,
  CAPTION_STYLE_OPTIONS,
  resolveFontFamilyStack,
  type CaptionAnimation,
  type CaptionFontFamily,
  type CaptionFontSize,
  type CaptionPosition,
  type CaptionStyle,
} from "@video/shared/schema";
import { applyCameraRule, type CameraRuleId } from "@/lib/cameraRules";
import {
  DEFAULT_CAPTION_ANIMATION,
  DEFAULT_CLIP_VOLUME,
  buildStandardVideoProps,
  clearProject,
  resolveWordSync,
  loadProject,
  parseProjectJson,
  saveProject,
  type ProjectBgm,
  type ProjectSegment,
  type ProjectSfxClip,
  type VideoProject,
} from "@/lib/videoProject";
import { uploadAudioFile } from "./uploadAudioFile";
import { requestVoiceover } from "./requestVoiceover";
import { findTextStylePreset } from "@video/shared/textStylePresets";
import { SFX_PRESETS, BGM_PRESETS, type AudioPreset } from "./audioPresets";
import { VOICE_OPTIONS, DEFAULT_VOICE_NAME, isKnownVoiceName } from "@/lib/gemini/voiceOptions";
import {
  MIN_SEGMENT_DURATION_IN_SECONDS,
  findLargestGap,
  clampTrimStart,
  clampTrimEnd,
  canMergeWithNext,
  mergeWithNext,
  canSplitSegment,
  splitSegment,
} from "./timelineUtils";
import { TimelineRoot, type AudioSelection } from "./timeline/TimelineRoot";
import { ClipInspectorPanel } from "./timeline/ClipInspectorPanel";
import { CaptionInspectorPanel } from "./timeline/CaptionInspectorPanel";
import {
  EffectsInspectorPanel,
  type EffectsScope,
  type ProjectEffectsPatch,
  type SegmentEffectsPatch,
} from "./timeline/EffectsInspectorPanel";
import { useTranscribeJob } from "@/app/create/useTranscribeJob";
import { assignTranscriptToSegments } from "./timelineUtils";
import { SfxInspectorPanel } from "./timeline/SfxInspectorPanel";
import { NarrationBulkGenerate, NarrationInspectorPanel } from "./timeline/NarrationInspectorPanel";
import { BgmInspectorPanel } from "./timeline/BgmInspectorPanel";
import { PreviewDragLayer, type DragTarget } from "./PreviewDragLayer";
import { AiRevisePanel } from "./AiRevisePanel";
import { uploadImageFile } from "./uploadImageFile";
import { ObjectLayer } from "./objects/ObjectLayer";
import { ObjectPanel } from "./objects/ObjectPanel";
import { duplicateOf, isShownAt, listObjects, newObject, refId, reorder, type AnyObject, type ObjectRef } from "./objects/objectModel";
import type { ImageOverlay as ObjectImage, ShapeOverlay as ObjectShape, TextOverlay as ObjectText } from "@video/shared/schema";
import { AppTopBar } from "@/components/AppTopBar";
import {
  CopyIcon,
  FolderOpenIcon,
  RestoreClipIcon,
  RestartIcon,
  SaveIcon,
  ScissorsIcon,
  SettingsIcon,
  SparkleIcon,
  TrimEndIcon,
  TrimStartIcon,
} from "@/components/icons";
import { EditorMenu } from "./EditorMenu";
import { EDITOR_TAB_LABELS, EditorTabBar, type EditorTab } from "./EditorTabBar";
import { LeftPanel, type LeftTab } from "./pp/LeftPanel";
import { MonitorBar } from "./pp/MonitorBar";
import { SafeZoneLayer } from "./pp/SafeZoneLayer";
import { CaptionTrack, ObjectTrack } from "./pp/ExtraTracks";
import { nextEdit, segmentSpans } from "./pp/timecode";
import { SettingsPanel, type ClipNav } from "./SettingsPanel";
import { ToolGrid, ToolInline, type ToolItem } from "./ToolButtons";
import type { EditableState, ReviseEditResult } from "@/lib/gemini/reviseEdit";
import { toFriendlyErrorMessage } from "@/lib/friendlyError";

/**
 * /create でアップロード・字幕生成された動画を、再生しながらトリム・並べ替え・
 * 文言修正・効果音・BGMの追加をして書き出す編集画面。/create からのlocalStorage経由の受け渡し
 * (videoProject.ts)を前提にしており、直接このページを開いてプロジェクトが無い場合は
 * /create への導線を表示する。
 */
type SegmentFormState = ProjectSegment;

type FormState = {
  segments: SegmentFormState[];
};

/**
 * 場面の位置(startFromSeconds)またはduration編集を、隣接場面との重なり防止・
 * 動画範囲内へのクランプを適用した上で反映する。クランプの基準(隣接場面)は元動画上の
 * 時刻順で求めるが、返す配列自体の並び順(=再生順)は変更前の並びをそのまま保つ
 * (トリム操作で再生順が勝手に入れ替わらないようにするため)。
 */
const applySegmentPatch = (
  segments: SegmentFormState[],
  videoDurationInSeconds: number,
  key: string,
  patch: Partial<
    Pick<SegmentFormState, "caption" | "startFromSeconds" | "durationInSeconds" | "captionAnimation" | "volume">
  >
): SegmentFormState[] => {
  if (patch.startFromSeconds === undefined && patch.durationInSeconds === undefined) {
    return segments.map((segment) => (segment.key === key ? { ...segment, ...patch } : segment));
  }
  const sortedByTime = [...segments].sort((a, b) => a.startFromSeconds - b.startFromSeconds);
  const sortedIndex = sortedByTime.findIndex((segment) => segment.key === key);
  if (sortedIndex === -1) return segments;

  let updated = sortedByTime[sortedIndex];
  if (patch.startFromSeconds !== undefined) {
    updated = { ...updated, ...clampTrimStart(sortedIndex, sortedByTime, patch.startFromSeconds) };
  }
  if (patch.durationInSeconds !== undefined) {
    updated = {
      ...updated,
      durationInSeconds: clampTrimEnd(sortedIndex, sortedByTime, videoDurationInSeconds, patch.durationInSeconds),
    };
  }
  if (patch.caption !== undefined) {
    updated = { ...updated, caption: patch.caption };
  }
  if (patch.captionAnimation !== undefined) {
    updated = { ...updated, captionAnimation: patch.captionAnimation };
  }
  if (patch.volume !== undefined) {
    updated = { ...updated, volume: patch.volume };
  }
  return segments.map((segment) => (segment.key === key ? updated : segment));
};

const EmptyState: React.FC = () => (
  <div className="flow-page">
    <AppTopBar backHref="/" backLabel="トップへ戻る" backIcon="home" title="編集" />
    <main className="flow-main">
      <div className="panel flex flex-col items-center gap-3 p-10 text-center">
        <p className="text-sm font-medium">編集する動画がありません</p>
        <p className="text-xs" style={{ color: "var(--muted-2)" }}>
          まずは手本動画と作る動画を入れてください
        </p>
        <Link href="/" className="btn-primary px-4 py-2 text-sm">
          動画を入れる
        </Link>
      </div>
    </main>
  </div>
);

/** 再生中に編集画面の「今の再生位置」を更新する最短間隔(理由はhandleFrameUpdateのコメント参照)。 */
const PLAYING_FRAME_UPDATE_INTERVAL_MS = 150;

export const ClipEditor: React.FC = () => {
  const router = useRouter();
  const playerRef = useRef<PlayerRef>(null);
  /**
   * localStorageはサーバーには存在しないため、初期状態(サーバー/クライアント初回描画)は
   * 必ずnullにし、マウント後のeffectで読み込む。ここをuseState(() => loadProject())のような
   * 遅延初期化にすると、サーバーはnull・クライアントは実データで初回描画が食い違い、
   * Reactのハイドレーションエラー(ツリー全体の再描画)を引き起こす。
   */
  const [project, setProject] = useState<VideoProject | null>(null);
  const [hasCheckedProject, setHasCheckedProject] = useState(false);

  const [form, setForm] = useState<FormState>({ segments: [] });
  /**
   * 構造的な操作(追加・削除・複製・並べ替え)のUndo/Redo履歴。
   * ドラッグ中のトリムや文字入力のたびに積むと肥大化するため、対象は構造変更のみ。
   */
  const [history, setHistory] = useState<SegmentFormState[][]>([]);
  const [future, setFuture] = useState<SegmentFormState[][]>([]);
  /**
   * selectedSegmentKeyは「主選択(アンカー)」で、プレビューのシーク先・
   * Shiftクリック範囲選択の起点として使う。selectedKeysは一括削除の対象となる複数選択。
   * 通常のクリックでは両者は常に同期する(selectedKeys = {selectedSegmentKey})。
   */
  const [selectedSegmentKey, setSelectedSegmentKey] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  /** タイムラインでSE/BGMブロックが選択されている場合の選択状態(場面選択とは排他)。 */
  const [audioSelection, setAudioSelection] = useState<AudioSelection>(null);
  const [primaryColor, setPrimaryColor] = useState(project?.primaryColor ?? "#FF3366");
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>(project?.captionStyle ?? "pill");
  const [fontFamily, setFontFamily] = useState<CaptionFontFamily>(project?.fontFamily ?? "Noto Sans JP");
  const [captionPosition, setCaptionPosition] = useState<CaptionPosition>(project?.captionPosition ?? "bottom");
  const [fontSize, setFontSize] = useState<CaptionFontSize>(project?.fontSize ?? "medium");
  const [fadeInOut, setFadeInOut] = useState(project?.fadeInOut ?? false);
  const [sfxClips, setSfxClips] = useState<ProjectSfxClip[]>(project?.sfx ?? []);
  const [bgm, setBgm] = useState<ProjectBgm | null>(project?.bgm ?? null);
  const [sfxUploading, setSfxUploading] = useState(false);
  const [bgmUploading, setBgmUploading] = useState(false);
  const [narrationVoice, setNarrationVoice] = useState(DEFAULT_VOICE_NAME);
  const [muteOriginalUnderNarration, setMuteOriginalUnderNarration] = useState(false);
  /** AIナレーション一括生成の進捗(nullなら未実行)。単発生成もtotal=1として同じ状態を使う。 */
  const [narrationGenerating, setNarrationGenerating] = useState<{ current: number; total: number } | null>(null);
  /** 一括生成の中断要求。生成ループは毎回このrefを見るため、stateと違い即座に伝わる。 */
  const narrationCancelRef = useRef(false);
  const [copyStatus, setCopyStatus] = useState<"idle" | "done">("idle");
  /**
   * 「動画カット/字幕/SE/AI音声/BGM/スタイル」のタブ切り替え。
   * プレビュー・書き出しは常時表示。タイムラインは残すが、タブごとに
   * 今やりたいことに関係あるトラックだけを表示する(TimelineRootのtracks props)。
   */
  const [activeTab, setActiveTab] = useState<EditorTab>("cut");
  // スマホで設定シートを開いているか(1024px以上・タブレット縦向きではCSSで常時表示になり、この値は見た目に効かない)。
  const [sheetOpen, setSheetOpen] = useState(false);
  // 設定パネルに出すもの。「AIに頼む」を押した時だけAIの依頼欄にする。
  // "list" はスマホ・タブレットで、字幕・素材・マーカーの一覧(パソコンでは左の枠)をシートに出す時(2026-12-22 Premiere Pro 風)
  const [settingsView, setSettingsView] = useState<"tab" | "ai" | "list">("tab");
  // Premiere Pro 風の編集画面(2026-12-22 MASAKIさん。docs/premiere-style-editor-plan.md)
  const [leftTab, setLeftTab] = useState<LeftTab>("captions");
  const [safeZone, setSafeZone] = useState(false);
  /** J/K/L の速さ(負は逆再生)。 */
  const [playbackRate, setPlaybackRate] = useState(1);
  // 演出タブで「場面ごと」と「動画全体」のどちらを編集しているか。
  const [effectsScope, setEffectsScope] = useState<EffectsScope>("clip");
  // Remotion標準のコントロールをやめたので、音のオン/オフは再生バーのボタンで切り替える。
  const [isMuted, setIsMuted] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkEditText, setBulkEditText] = useState("");

  const videoDurationInSeconds = project?.videoDurationInSeconds ?? 0;

  // マウント後にlocalStorageから前回の編集内容を読み込む(SSR/クライアント初回描画を
  // 一致させるため、useStateの遅延初期化ではなくここで行う)。localStorageは
  // Reactの外側にある一度きりのハイドレーション元であり、以降はローカルstateが
  // 正としてautosaveで書き戻す側になるため、react-hooks/set-state-in-effectが
  // 想定する「外部storeとの継続的な同期」には当たらない。
  useEffect(() => {
    const loaded = loadProject();
    if (loaded) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorageからの一度きりの初期ハイドレーション
      setProject(loaded);
      setForm({ segments: loaded.segments });
      setPrimaryColor(loaded.primaryColor);
      setCaptionStyle(loaded.captionStyle);
      setFontFamily(loaded.fontFamily);
      setCaptionPosition(loaded.captionPosition);
      setFontSize(loaded.fontSize);
      setFadeInOut(loaded.fadeInOut);
      setSfxClips(loaded.sfx);
      setBgm(loaded.bgm);
      if (loaded.narrationVoice && isKnownVoiceName(loaded.narrationVoice)) setNarrationVoice(loaded.narrationVoice);
      setMuteOriginalUnderNarration(loaded.muteOriginalUnderNarration ?? false);
      // 最初は場面1を選んだ状態にする(「場面を選んでいません」から始めると、設定を開いても何も編集できないため)
      const first = loaded.segments[0];
      if (first) {
        setSelectedSegmentKey(first.key);
        setSelectedKeys(new Set([first.key]));
      }
    }
    setHasCheckedProject(true);
    // 話している区間がまだ無いプロジェクト(自動編集を使わずに作った・この仕組みより前に作った)は、ここで調べておく
    // (字幕を話に合わせて見せるため)。調べられなくても編集はそのまま続けられる。
    if (loaded && !loaded.speechSpans && loaded.videoPath) {
      void fetch(`/api/speech-activity?videoPath=${encodeURIComponent(loaded.videoPath)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { spans?: [number, number][] } | null) => {
          const spans = data?.spans;
          if (spans) setProject((prev) => (prev ? { ...prev, speechSpans: spans } : prev));
        })
        .catch(() => {});
    }
  }, []);

  // 編集内容(場面構成・スタイル・SE・BGM)を自動保存する(操作のたびに書き込まないよう
  // 少し待ってからまとめて保存する)。リロード/再訪問時にこの画面からそのまま再開できる。
  useEffect(() => {
    if (!project) return;
    const timer = setTimeout(() => {
      saveProject({
        ...project,
        primaryColor,
        captionStyle,
        fontFamily,
        captionPosition,
        fontSize,
        fadeInOut,
        segments: form.segments,
        sfx: sfxClips,
        bgm,
        narrationVoice,
        muteOriginalUnderNarration,
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [
    narrationVoice,
    muteOriginalUnderNarration,
    project,
    primaryColor,
    captionStyle,
    fontFamily,
    captionPosition,
    fontSize,
    fadeInOut,
    form.segments,
    sfxClips,
    bgm,
  ]);

  useEffect(() => {
    // 字幕更新などでプレビューのプレイヤーが再描画されると、内部の<video>要素が
    // 再生中に中断され AbortError("The operation was aborted.") が未処理の
    // Promise rejectionとして発生することがある。動画再生では無害な競合だが、
    // 開発モードのエラーオーバーレイが誤って壊れたように表示してしまうため抑制する。
    const handleRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason as unknown;
      const name =
        reason instanceof DOMException
          ? reason.name
          : typeof reason === "object" && reason !== null && "name" in reason
            ? (reason as { name?: unknown }).name
            : undefined;
      if (name === "AbortError") {
        event.preventDefault();
      }
    };
    window.addEventListener("unhandledrejection", handleRejection);
    return () => window.removeEventListener("unhandledrejection", handleRejection);
  }, []);

  const props = useMemo(
    () =>
      buildStandardVideoProps({
        videoPath: project?.videoPath ?? "",
        segments: form.segments,
        primaryColor,
        captionStyle,
        fontFamily,
        captionPosition,
        fontSize,
        fadeInOut,
        sfxClips,
        bgm,
        hook: project?.hook,
        cta: project?.cta,
        globalOverlays: project?.globalOverlays,
        globalImages: project?.globalImages,
        globalShapes: project?.globalShapes,
        framing: project?.framing,
        muteOriginalUnderNarration,
        captionTextStyleId: project?.captionTextStyleId,
        captionFontPinned: project?.captionFontPinned,
        captionYPercent: project?.captionYPercent,
        captionLayout: project?.captionLayout,
        videoAdjust: project?.videoAdjust,
        keywordHighlights: project?.keywordHighlights,
        speechSpans: project?.speechSpans,
        captionWordSync: project?.captionWordSync,
        captionWordHighlightColor: project?.captionWordHighlightColor,
      }),
    [
      muteOriginalUnderNarration,
      form.segments,
      project?.videoPath,
      project?.hook,
      project?.cta,
      project?.globalOverlays,
      project?.globalImages,
      project?.globalShapes,
      project?.framing,
      project?.captionTextStyleId,
      project?.captionFontPinned,
      project?.captionYPercent,
      project?.captionLayout,
      project?.videoAdjust,
      project?.keywordHighlights,
      project?.speechSpans,
      project?.captionWordSync,
      project?.captionWordHighlightColor,
      primaryColor,
      captionStyle,
      fontFamily,
      captionPosition,
      fontSize,
      fadeInOut,
      sfxClips,
      bgm,
    ]
  );
  const durationInFrames = useMemo(() => getStandardVideoDurationInFrames(props), [props]);

  /** 選択中場面の、書き出し後の動画(=プレビュー)上での開始フレーム。 */
  const selectedClipStartFrame = useMemo(() => {
    if (!selectedSegmentKey) return null;
    const index = form.segments.findIndex((segment) => segment.key === selectedSegmentKey);
    if (index === -1) return null;
    return form.segments
      .slice(0, index)
      .reduce((sum, segment) => sum + Math.round(segment.durationInSeconds * VIDEO_FPS), 0);
  }, [selectedSegmentKey, form.segments]);
  const selectedClipStartFrameRef = useRef(selectedClipStartFrame);
  useEffect(() => {
    selectedClipStartFrameRef.current = selectedClipStartFrame;
  });

  // 場面の選択が切り替わった時だけプレビューをその位置までシークする
  // (トリム値の入力中などに毎回シークし直して邪魔にならないよう、選択切り替え時のみ発火させる)。
  useEffect(() => {
    if (selectedClipStartFrameRef.current === null) return;
    playerRef.current?.seekTo(selectedClipStartFrameRef.current);
  }, [selectedSegmentKey]);

  /**
   * プログラムモニター(Player)の現在フレーム。再生中は場面一覧のハイライトを
   * これに追従させる。
   * Playerは場面が1件も無い間は描画されない(playerRef.currentがnull)ため、
   * 場面の有無が切り替わるタイミングで購読し直す。
   */
  const [previewFrame, setPreviewFrame] = useState(0);
  /** 再生中はドラッグ用の枠を出さない(動いている文字はつかめず、見るのに邪魔なため)。 */
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const hasClips = form.segments.length > 0;
  useEffect(() => {
    if (!hasClips) return;
    const player = playerRef.current;
    if (!player) return;
    // 再生中に毎コマ(1秒30回)この大きな画面全体を描き直すと、iPhone/iPadでは処理が追いつかず
    // プレビューの再生が途中で止まっていた。再生中は間引いて更新し(再生位置の線が少しカクつく程度)、
    // 止めた時・位置を動かした時は正確な位置をすぐ反映する。
    let lastUpdateAt = 0;
    const handleFrameUpdate = ({ detail }: { detail: { frame: number } }) => {
      if (player.isPlaying()) {
        const now = performance.now();
        if (now - lastUpdateAt < PLAYING_FRAME_UPDATE_INTERVAL_MS) return;
        lastUpdateAt = now;
      }
      setPreviewFrame(detail.frame);
    };
    const handlePause = () => {
      setIsPreviewPlaying(false);
      setPreviewFrame(player.getCurrentFrame());
    };
    const handlePlay = () => setIsPreviewPlaying(true);
    player.addEventListener("frameupdate", handleFrameUpdate);
    player.addEventListener("pause", handlePause);
    player.addEventListener("play", handlePlay);
    return () => {
      player.removeEventListener("frameupdate", handleFrameUpdate);
      player.removeEventListener("pause", handlePause);
      player.removeEventListener("play", handlePlay);
    };
  }, [hasClips]);

  /** 今プレビューが再生している場面(再生順)と、その場面内での経過秒数。 */
  const segmentFrameRanges = useMemo(
    () =>
      form.segments.reduce<{ key: string; startFrame: number; endFrame: number }[]>((acc, segment) => {
        const startFrame = acc.length > 0 ? acc[acc.length - 1].endFrame : 0;
        const endFrame = startFrame + Math.round(segment.durationInSeconds * VIDEO_FPS);
        return [...acc, { key: segment.key, startFrame, endFrame }];
      }, []),
    [form.segments]
  );
  const activeProgramSegment = useMemo(() => {
    const current =
      segmentFrameRanges.find((range) => previewFrame < range.endFrame) ??
      segmentFrameRanges[segmentFrameRanges.length - 1];
    if (!current) return null;
    return { key: current.key, offsetSeconds: (previewFrame - current.startFrame) / VIDEO_FPS };
  }, [segmentFrameRanges, previewFrame]);

  const activeSegmentKey = activeProgramSegment?.key ?? null;

  const largestGap = useMemo(
    () => findLargestGap(form.segments, videoDurationInSeconds),
    [form.segments, videoDurationInSeconds]
  );

  const canAddSegment = form.segments.length < MAX_CLIPS && largestGap !== null;
  const canRemoveSegment = form.segments.length > 0;

  // 発話が無い区間は字幕が空文字列のまま正しい(無音区間として字幕なしで表示する)ため、
  // 全セグメントに字幕が入っていることは書き出しの条件にしない。
  const canRender = form.segments.length >= MIN_CLIPS && form.segments.length <= MAX_CLIPS;

  /** ヘッダーに出す簡易統計(全体の長さ・場面数・文字数)。 */
  /** オブジェクトの一覧(箱は、描く時に内側の線へ寄せた後の位置)。 */
  const objectItems = useMemo(
    () =>
      listObjects({
        raw: { globalOverlays: project?.globalOverlays, globalImages: project?.globalImages, globalShapes: project?.globalShapes },
        shown: { globalOverlays: props.globalOverlays, globalImages: props.globalImages, globalShapes: props.globalShapes },
        clips: form.segments,
        shownClips: props.clips,
      }),
    [project?.globalOverlays, project?.globalImages, project?.globalShapes, props, form.segments]
  );

  const stats = useMemo(
    () => ({
      totalSeconds: durationInFrames / VIDEO_FPS,
      clipCount: form.segments.length,
      charCount: form.segments.reduce((sum, segment) => sum + segment.caption.length, 0),
    }),
    [durationInFrames, form.segments]
  );

  // sfxClips配列にはSEとAIナレーションが同じ形で混在している(appendNarrationClip参照)。
  // データモデルは変えず、narrationSegmentKeyの有無で表示上だけ区別する
  // (「SE」「AI音声」タブそれぞれに、関係ある場面だけを見せるため)。
  // narrationSegmentKeyを持たない古い保存データは、当時ラベルの頭に付けていた「🎙」で見分ける。
  const isNarrationClip = (clip: ProjectSfxClip) =>
    clip.narrationSegmentKey !== undefined || clip.label.startsWith("🎙");
  const sfxOnlyClips = useMemo(() => sfxClips.filter((c) => !isNarrationClip(c)), [sfxClips]);
  const narrationOnlyClips = useMemo(() => sfxClips.filter(isNarrationClip), [sfxClips]);

  const updateSegment = (
    key: string,
    patch: Partial<
      Pick<SegmentFormState, "caption" | "startFromSeconds" | "durationInSeconds" | "captionAnimation" | "volume">
    >
  ) => {
    setForm((prev) => ({
      ...prev,
      segments: applySegmentPatch(prev.segments, videoDurationInSeconds, key, patch),
    }));
  };

  /** 自動編集が決めた演出(寄り・画面に出す文字・強調単語)を場面単位で直す。 */
  const updateSegmentEffects = (key: string, patch: SegmentEffectsPatch) => {
    setForm((prev) => ({
      ...prev,
      segments: prev.segments.map((segment) => (segment.key === key ? { ...segment, ...patch } : segment)),
    }));
  };

  /** 全場面の寄りを、カメラワークのルールで付け直す(顔の位置・山場の印は自動編集が書いた物を使う)。 */
  const applyCameraRuleToAll = (ruleId: CameraRuleId) => {
    pushHistory();
    setForm((prev) => {
      const zooms = applyCameraRule(ruleId, prev.segments);
      return { ...prev, segments: prev.segments.map((segment, index) => ({ ...segment, zoom: zooms[index] })) };
    });
    setProject((prev) => (prev ? { ...prev, cameraRuleId: ruleId } : prev));
  };

  /** 動画全体の演出(冒頭の見出し・締めの一言・ずっと出す文字)を直す。projectの変更は自動保存に乗る。 */
  const updateProjectEffects = (patch: ProjectEffectsPatch) => {
    setProject((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  /** プレビュー上でドラッグした画面に出す文字・画像の位置を反映する(PreviewDragLayer.tsx)。 */
  const moveOverlayOnPreview = (target: DragTarget, xPercent: number, yPercent: number) => {
    const move = <T extends { xPercent: number; yPercent: number }, L extends T[] | null | undefined>(items: L): L =>
      (items?.map((item, index) => (index === target.index ? { ...item, xPercent, yPercent } : item)) ?? items) as L;
    if (target.clipKey === null) {
      setProject((prev) =>
        prev
          ? target.kind === "text"
            ? { ...prev, globalOverlays: move(prev.globalOverlays) }
            : { ...prev, globalImages: move(prev.globalImages) }
          : prev
      );
      return;
    }
    setForm((prev) => ({
      ...prev,
      segments: prev.segments.map((segment) =>
        segment.key !== target.clipKey
          ? segment
          : target.kind === "text"
            ? { ...segment, overlays: move(segment.overlays) }
            : { ...segment, images: move(segment.images) }
      ),
    }));
  };

  /**
   * 「AIに頼む」に渡す今の編集内容。場面と効果音は今の並び順の番号をidにし、AIの返事を
   * 元の要素に対応づける(keyや音声ファイルのパスはAIに触らせない)。
   */
  const buildAiEditableState = (): EditableState => ({
    theme: { primaryColor, fontFamily, captionPosition, captionStyle, fontSize },
    hook: project?.hook ?? null,
    cta: project?.cta ?? null,
    globalOverlays: project?.globalOverlays ?? [],
    globalImages: project?.globalImages ?? [],
    globalShapes: project?.globalShapes ?? [],
    clips: form.segments.map((segment, index) => ({
      id: index,
      startFromSeconds: segment.startFromSeconds,
      durationInSeconds: segment.durationInSeconds,
      caption: segment.caption,
      captionAnimation: segment.captionAnimation,
      emphasisWords: segment.emphasisWords,
      emphasisColor: segment.emphasisColor,
      zoom: segment.zoom,
      overlays: segment.overlays,
      images: segment.images,
    })),
    sfx: sfxClips.map((clip, index) => ({
      id: index,
      label: clip.label,
      presetId: SFX_PRESETS.find((preset) => preset.src === clip.src)?.id ?? null,
      startFromSeconds: clip.startFromSeconds,
      volume: clip.volume,
      isNarration: isNarrationClip(clip),
    })),
  });

  /**
   * AIの修正を反映する直前の状態。反映するたびに積み、新しい順に1つずつ元に戻せる(10回まで)。
   * 2026-12-22 内藤さん「AIに直させた後元に戻せるようにもしておきたい」: 前は直前の1回だけだった。
   * プロジェクト全体(枠・カード・画面の文字・画像も)と場面・効果音・全体の見た目を覚える。
   */
  const [aiUndoSnapshots, setAiUndoSnapshots] = useState<
    {
      segments: SegmentFormState[];
      sfxClips: ProjectSfxClip[];
      project: VideoProject;
      theme: { primaryColor: string; fontFamily: CaptionFontFamily; captionPosition: CaptionPosition; captionStyle: CaptionStyle; fontSize: CaptionFontSize };
    }[]
  >([]);

  const applyAiRevision = (result: ReviseEditResult) => {
    if (!project) return;
    const snapshot = {
      segments: form.segments,
      sfxClips,
      project,
      theme: { primaryColor, fontFamily, captionPosition, captionStyle, fontSize },
    };
    setAiUndoSnapshots((prev) => [...prev, snapshot].slice(-10));
    pushHistory();
    const { state } = result;
    setForm((prev) => ({
      ...prev,
      segments: state.clips.flatMap((clip) => {
        const original = prev.segments[clip.id];
        if (!original) return [];
        return [
          {
            ...original,
            startFromSeconds: clip.startFromSeconds,
            durationInSeconds: clip.durationInSeconds,
            caption: clip.caption,
            captionAnimation: clip.captionAnimation as CaptionAnimation,
            emphasisWords: clip.emphasisWords,
            emphasisColor: clip.emphasisColor,
            zoom: clip.zoom,
            overlays: clip.overlays,
            images: clip.images,
          },
        ];
      }),
    }));
    setSfxClips((prev) =>
      state.sfx.flatMap((clip) => {
        if (clip.id !== null) {
          const original = prev[clip.id];
          return original ? [{ ...original, startFromSeconds: clip.startFromSeconds, volume: clip.volume }] : [];
        }
        // AIが新しく足した効果音。プリセットの音声ファイルを使う(ファイルの中身はAIに作らせない)
        const preset = SFX_PRESETS.find((p) => p.id === clip.presetId);
        return preset
          ? [{ key: crypto.randomUUID(), src: preset.src, label: preset.label, startFromSeconds: clip.startFromSeconds, volume: clip.volume }]
          : [];
      })
    );
    setProject((prev) =>
      prev
        ? { ...prev, hook: state.hook ?? undefined, cta: state.cta ?? undefined, globalOverlays: state.globalOverlays, globalImages: state.globalImages, globalShapes: state.globalShapes }
        : prev
    );
    setPrimaryColor(state.theme.primaryColor);
    setFontFamily(state.theme.fontFamily as CaptionFontFamily);
    setCaptionPosition(state.theme.captionPosition as CaptionPosition);
    setCaptionStyle(state.theme.captionStyle as CaptionStyle);
    setFontSize(state.theme.fontSize as CaptionFontSize);
  };

  // ---------- オブジェクト(2026-12-22 内藤さん「オブジェクト操作できる画面欲しい」) ----------
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [objectImageUploading, setObjectImageUploading] = useState(false);
  /** オブジェクトの直しの「1つ戻す」用の覚え(動画全体の物と場面)。 */
  const [objectHistory, setObjectHistory] = useState<
    { globalOverlays: ObjectText[] | null; globalImages: ObjectImage[] | null; globalShapes: ObjectShape[] | null; segments: SegmentFormState[] }[]
  >([]);
  const rememberObjects = () =>
    setObjectHistory((prev) =>
      [
        ...prev,
        {
          globalOverlays: project?.globalOverlays ?? null,
          globalImages: project?.globalImages ?? null,
          globalShapes: project?.globalShapes ?? null,
          segments: form.segments,
        },
      ].slice(-50)
    );
  const undoObjects = () => {
    const last = objectHistory[objectHistory.length - 1];
    if (!last) return;
    setObjectHistory((prev) => prev.slice(0, -1));
    setProject((prev) => (prev ? { ...prev, globalOverlays: last.globalOverlays, globalImages: last.globalImages, globalShapes: last.globalShapes } : prev));
    setForm((prev) => ({ ...prev, segments: last.segments }));
  };
  const objectListKey = { text: "globalOverlays", image: "globalImages", shape: "globalShapes" } as const;
  /** 今の並びの数(足した物・複製した物の番号を、書き換える前に決めるため)。 */
  const objectListLength = (ref: ObjectRef) =>
    ref.scope === "global"
      ? ((project?.[objectListKey[ref.kind]] as AnyObject[] | null | undefined) ?? []).length
      : ((form.segments.find((segment) => segment.key === ref.clipKey)?.[ref.kind === "text" ? "overlays" : "images"] as AnyObject[] | undefined) ?? []).length;
  /** 物の並び(動画全体なら種類ごとの並び、場面なら場面の文字・画像の並び)を書き換える。 */
  const editObjectList = (ref: ObjectRef, edit: (items: AnyObject[]) => AnyObject[]) => {
    if (ref.scope === "global") {
      const key = objectListKey[ref.kind];
      setProject((prev) => (prev ? { ...prev, [key]: edit((prev[key] as AnyObject[] | null | undefined) ?? []) } : prev));
      return;
    }
    const field = ref.kind === "text" ? "overlays" : "images";
    setForm((prev) => ({
      ...prev,
      segments: prev.segments.map((segment) =>
        segment.key === ref.clipKey ? { ...segment, [field]: edit((segment[field] as AnyObject[] | undefined) ?? []) } : segment
      ),
    }));
  };
  const changeObject = (ref: ObjectRef, next: AnyObject) => editObjectList(ref, (items) => items.map((item, i) => (i === ref.index ? next : item)));
  const removeObject = (ref: ObjectRef) => {
    rememberObjects();
    editObjectList(ref, (items) => items.filter((_, i) => i !== ref.index));
    setSelectedObjectId(null);
  };
  const duplicateObject = (ref: ObjectRef) => {
    rememberObjects();
    const added = objectListLength(ref);
    editObjectList(ref, (items) => (items[ref.index] ? [...items, duplicateOf(items[ref.index])] : items));
    setSelectedObjectId(refId({ ...ref, index: added }));
  };
  const reorderObject = (ref: ObjectRef, direction: "front" | "back") => {
    rememberObjects();
    const to = direction === "front" ? ref.index + 1 : ref.index - 1;
    const moved = to >= 0 && to < objectListLength(ref) ? to : ref.index;
    editObjectList(ref, (items) => reorder(items, ref.index, direction).items);
    setSelectedObjectId(refId({ ...ref, index: moved }));
  };
  const addObject = (kind: "text" | "rect" | "circle") => {
    rememberObjects();
    const listKind = kind === "text" ? "text" : "shape";
    const index = objectListLength({ scope: "global", kind: listKind, index: 0 });
    editObjectList({ scope: "global", kind: listKind, index }, (items) => [...items, newObject(kind, previewFrame / VIDEO_FPS)]);
    setSelectedObjectId(refId({ scope: "global", kind: listKind, index }));
  };
  const addObjectImage = async (file: File) => {
    setObjectImageUploading(true);
    try {
      const uploaded = await uploadImageFile(file);
      rememberObjects();
      const index = (project?.globalImages ?? []).length;
      const image: ObjectImage = {
        src: uploaded.path,
        startOffsetSeconds: Math.round((previewFrame / VIDEO_FPS) * 100) / 100,
        durationInSeconds: 3,
        xPercent: 50,
        yPercent: 45,
        widthPercent: 50,
        rotationDeg: 0,
        cornerRadiusPx: 0,
        animation: "pop",
      };
      editObjectList({ scope: "global", kind: "image", index }, (items) => [...items, image]);
      setSelectedObjectId(refId({ scope: "global", kind: "image", index }));
    } catch (error) {
      window.alert(toFriendlyErrorMessage(error, "画像を読み込めませんでした"));
    } finally {
      setObjectImageUploading(false);
    }
  };

  const undoAiRevision = () => {
    const aiUndoSnapshot = aiUndoSnapshots[aiUndoSnapshots.length - 1];
    if (!aiUndoSnapshot) return;
    setForm((prev) => ({ ...prev, segments: aiUndoSnapshot.segments }));
    setSfxClips(aiUndoSnapshot.sfxClips);
    setProject(aiUndoSnapshot.project);
    setPrimaryColor(aiUndoSnapshot.theme.primaryColor);
    setFontFamily(aiUndoSnapshot.theme.fontFamily);
    setCaptionPosition(aiUndoSnapshot.theme.captionPosition);
    setCaptionStyle(aiUndoSnapshot.theme.captionStyle);
    setFontSize(aiUndoSnapshot.theme.fontSize);
    setAiUndoSnapshots((prev) => prev.slice(0, -1));
  };

  /** 構造的な操作の直前に呼び、その時点の並びを履歴に積む(Redo履歴は破棄)。 */
  const pushHistory = () => {
    setHistory((prev) => [...prev, form.segments].slice(-50));
    setFuture([]);
  };

  /** 主選択(アンカー)と一括選択を同じキー1件だけに揃える。単純クリック時の共通処理。 */
  const selectOnly = (key: string | null) => {
    setSelectedSegmentKey(key);
    setSelectedKeys(key ? new Set([key]) : new Set());
    setAudioSelection(null);
  };

  /** タイムライン上でSEブロックを選択する(場面選択とは排他)。 */
  const selectSfx = (key: string) => {
    setSelectedSegmentKey(null);
    setSelectedKeys(new Set());
    setAudioSelection({ kind: "sfx", key });
  };

  /** タイムライン上でBGMブロックを選択する(場面選択とは排他)。 */
  const selectBgm = () => {
    setSelectedSegmentKey(null);
    setSelectedKeys(new Set());
    setAudioSelection({ kind: "bgm" });
  };

  const undo = () => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setFuture((f) => [form.segments, ...f]);
      setForm({ segments: last });
      selectOnly(null);
      return prev.slice(0, -1);
    });
  };

  const redo = () => {
    setFuture((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[0];
      setHistory((h) => [...h, form.segments]);
      setForm({ segments: next });
      selectOnly(null);
      return prev.slice(1);
    });
  };

  const canUndo = history.length > 0;
  const canRedo = future.length > 0;

  const handleStartOver = () => {
    if (!window.confirm("現在の編集内容を削除して、新しい動画のアップロードからやり直しますか?")) {
      return;
    }
    clearProject();
    router.push("/");
  };

  /**
   * 書き出しは別画面(/edit/export)に遷移して行う。自動保存は500ms遅延させているため、
   * 遷移直前の編集内容を確実に引き継げるよう、ここで同期的にlocalStorageへ書き戻してから
   * 遷移する。
   */
  /** 自動保存は少し待ってから書き込むため、画面を離れる直前は同期的にlocalStorageへ書き戻す。 */
  const saveCurrentProjectNow = () => {
    if (!project) return;
    saveProject({
      ...project,
      primaryColor,
      captionStyle,
      fontFamily,
      captionPosition,
      fontSize,
      fadeInOut,
      segments: form.segments,
      sfx: sfxClips,
      bgm,
    });
  };

  const handleGoToExport = () => {
    if (!project || !canRender) return;
    saveCurrentProjectNow();
    router.push("/edit/export");
  };

  /** 上部バーの戻る。handleGoToExportと同じ理由で、離れる前に書き戻す。 */
  const handleBackToTop = () => {
    saveCurrentProjectNow();
    router.push("/");
  };

  /**
   * 手動編集の途中からでも自動編集(バズる動画)を試せるようにする入口。
   * handleGoToExportと同じ理由で、遷移前に同期的にlocalStorageへ書き戻す。
   */
  const handleGoToAutoEdit = () => {
    if (!project) return;
    saveProject({
      ...project,
      primaryColor,
      captionStyle,
      fontFamily,
      captionPosition,
      fontSize,
      fadeInOut,
      segments: form.segments,
      sfx: sfxClips,
      bgm,
    });
    router.push("/create/steps");
  };

  const addSegment = () => {
    if (!canAddSegment || !largestGap) return;
    const durationInSeconds = Math.min(
      Math.max(Math.min(DEFAULT_CLIP_DURATION_IN_SECONDS, largestGap.size), MIN_SEGMENT_DURATION_IN_SECONDS),
      largestGap.size
    );
    const newSegment: SegmentFormState = {
      key: crypto.randomUUID(),
      caption: "",
      startFromSeconds: largestGap.start,
      durationInSeconds,
      captionAnimation: DEFAULT_CAPTION_ANIMATION,
      volume: DEFAULT_CLIP_VOLUME,
    };
    pushHistory();
    // 新規場面は常に再生順の末尾に追加する(元動画上のどこから切り出すかとは無関係)。
    setForm((prev) => ({
      ...prev,
      segments: [...prev.segments, newSegment],
    }));
    selectOnly(newSegment.key);
  };

  /** 指定した(複数の)場面をまとめて削除する。単発削除・一括削除の両方から使う。 */
  const removeSegments = (keys: Set<string>) => {
    if (keys.size === 0 || !canRemoveSegment) return;
    pushHistory();
    setForm((prev) => ({
      ...prev,
      segments: prev.segments.filter((segment) => !keys.has(segment.key)),
    }));
    selectOnly(null);
  };

  /** 場面を複製し、複製元の直後(再生順)に挿入する。 */
  const duplicateSegment = (key: string) => {
    if (form.segments.length >= MAX_CLIPS) return;
    pushHistory();
    setForm((prev) => {
      const index = prev.segments.findIndex((segment) => segment.key === key);
      if (index === -1) return prev;
      const copy: SegmentFormState = { ...prev.segments[index], key: crypto.randomUUID() };
      const segments = [...prev.segments];
      segments.splice(index + 1, 0, copy);
      return { ...prev, segments };
    });
  };

  /** タイムライン上でのドラッグ操作で、draggedKeyの場面をtargetKeyの位置(再生順)へ移動する。 */
  const reorderSegment = (draggedKey: string, targetKey: string) => {
    if (draggedKey === targetKey) return;
    if (!form.segments.some((s) => s.key === draggedKey) || !form.segments.some((s) => s.key === targetKey)) {
      return;
    }
    pushHistory();
    setForm((prev) => {
      const segments = [...prev.segments];
      const fromIndex = segments.findIndex((segment) => segment.key === draggedKey);
      const toIndex = segments.findIndex((segment) => segment.key === targetKey);
      if (fromIndex === -1 || toIndex === -1) return prev;
      const [moved] = segments.splice(fromIndex, 1);
      segments.splice(toIndex, 0, moved);
      return { ...prev, segments };
    });
  };

  /** 選択中場面の演出を全場面へ一括適用する。 */
  const applyAnimationToAll = (animation: CaptionAnimation) => {
    pushHistory();
    setForm((prev) => ({
      ...prev,
      segments: prev.segments.map((segment) => ({ ...segment, captionAnimation: animation })),
    }));
  };

  // 字幕の見た目(文字スタイル・配色・見た目・フォント・位置・文字サイズ)は、選んでいる場面だけに使う
  // (以前は全場面共通で、1つ変えると全部の字幕が変わっていた)。場面を選んでいない時は全体の既定を変える。
  // 全部そろえたい時は「全場面に使う」で、選んだ場面の見た目を既定にして場面ごとの指定を外す。
  const styleTargetSegments = form.segments.filter((segment) => selectedKeys.has(segment.key));
  const styleSource = styleTargetSegments[0];
  const textStyleOf = (segment: ProjectSegment) =>
    segment.clipTextStyleId !== undefined ? segment.clipTextStyleId || undefined : project?.captionTextStyleId;
  const shownCaptionTextStyleId = styleSource ? textStyleOf(styleSource) : project?.captionTextStyleId;
  // 文字スタイルの書体で描いている間は、フォント欄にもその書体を出す(選んでいない書体が出ていて、変えても変わらないように見えていた)
  const stylePresetFont = findTextStylePreset(shownCaptionTextStyleId)?.fontFamily;
  const styleFontShown =
    !project?.captionFontPinned && stylePresetFont && CAPTION_FONT_FAMILY_OPTIONS.some((o) => o.value === stylePresetFont)
      ? stylePresetFont
      : fontFamily;
  const shownLook = {
    primaryColor: styleSource?.captionAccentColor ?? primaryColor,
    captionStyle: styleSource?.clipCaptionStyle ?? captionStyle,
    fontFamily: styleSource?.captionFontFamily ?? styleFontShown,
    captionPosition: styleSource?.clipCaptionPosition ?? captionPosition,
    fontSize: styleSource?.clipFontSize ?? fontSize,
  };
  const usesTextStyle =
    Boolean(project?.captionTextStyleId) || form.segments.some((segment) => Boolean(segment.clipTextStyleId));
  /** 選んだ場面(無ければ全体)の字幕の見た目を変える。 */
  const changeCaptionLook = (patch: Partial<typeof shownLook>) => {
    if (styleTargetSegments.length === 0) {
      if (patch.primaryColor !== undefined) setPrimaryColor(patch.primaryColor);
      if (patch.captionStyle !== undefined) setCaptionStyle(patch.captionStyle);
      if (patch.captionPosition !== undefined) setCaptionPosition(patch.captionPosition);
      if (patch.fontSize !== undefined) setFontSize(patch.fontSize);
      if (patch.fontFamily !== undefined) {
        setFontFamily(patch.fontFamily);
        // 文字スタイルを使っていても、選んだフォントで描く
        if (usesTextStyle) updateProjectEffects({ captionFontPinned: true });
      }
      return;
    }
    pushHistory();
    setForm((prev) => ({
      ...prev,
      segments: prev.segments.map((segment) =>
        selectedKeys.has(segment.key)
          ? {
              ...segment,
              ...(patch.primaryColor !== undefined ? { captionAccentColor: patch.primaryColor } : {}),
              ...(patch.captionStyle !== undefined ? { clipCaptionStyle: patch.captionStyle } : {}),
              ...(patch.fontFamily !== undefined ? { captionFontFamily: patch.fontFamily } : {}),
              ...(patch.captionPosition !== undefined ? { clipCaptionPosition: patch.captionPosition } : {}),
              ...(patch.fontSize !== undefined ? { clipFontSize: patch.fontSize } : {}),
            }
          : segment
      ),
    }));
  };
  // 自動編集が字幕を顎のすぐ下に固定した時は、位置の欄に「顎の下(固定)」を出す。上・中央・下を選ぶとそちらに変わる
  const CHIN_POSITION = "chin";
  const chinFixed = project?.captionYPercent !== undefined;
  const shownPositionValue = styleSource?.clipCaptionPosition ?? (chinFixed ? CHIN_POSITION : captionPosition);
  const changeCaptionPosition = (value: string) => {
    if (value === CHIN_POSITION) {
      // 選んだ場面の位置の指定を外して、動画全体の位置(顎の下)に戻す
      if (styleTargetSegments.length === 0) return;
      pushHistory();
      setForm((prev) => ({
        ...prev,
        segments: prev.segments.map((segment) =>
          selectedKeys.has(segment.key) ? { ...segment, clipCaptionPosition: undefined } : segment
        ),
      }));
      return;
    }
    if (styleTargetSegments.length === 0) updateProjectEffects({ captionYPercent: undefined });
    changeCaptionLook({ captionPosition: value as CaptionPosition });
  };
  /** 文字スタイルを選ぶ。選び直した時は、そのスタイルの書体で見せる(フォントの選び直しを解く)。 */
  const pickCaptionTextStyle = (id: string | undefined) => {
    pushHistory();
    if (styleTargetSegments.length === 0) {
      updateProjectEffects({ captionTextStyleId: id, captionFontPinned: false });
      return;
    }
    setForm((prev) => ({
      ...prev,
      segments: prev.segments.map((segment) =>
        selectedKeys.has(segment.key) ? { ...segment, clipTextStyleId: id ?? "", captionFontFamily: undefined } : segment
      ),
    }));
  };
  /** 選んだ場面の字幕の見た目を全場面の既定にし、場面ごとの指定を外す。 */
  const applyCaptionLookToAll = () => {
    pushHistory();
    setPrimaryColor(shownLook.primaryColor);
    setCaptionStyle(shownLook.captionStyle);
    setFontFamily(shownLook.fontFamily);
    setCaptionPosition(shownLook.captionPosition);
    setFontSize(shownLook.fontSize);
    updateProjectEffects({
      ...(styleSource?.clipCaptionPosition ? { captionYPercent: undefined } : {}),
      captionTextStyleId: shownCaptionTextStyleId,
      captionFontPinned: Boolean(styleSource?.captionFontFamily) || Boolean(project?.captionFontPinned),
    });
    setForm((prev) => ({
      ...prev,
      segments: prev.segments.map((segment) => ({
        ...segment,
        clipTextStyleId: undefined,
        captionAccentColor: undefined,
        clipCaptionStyle: undefined,
        captionFontFamily: undefined,
        clipCaptionPosition: undefined,
        clipFontSize: undefined,
      })),
    }));
  };

  /** 指定場面を再生順で次の場面と結合する(splitSegmentの逆操作)。 */
  const mergeSegmentWithNext = (key: string) => {
    setForm((prev) => {
      const index = prev.segments.findIndex((segment) => segment.key === key);
      if (index === -1 || !canMergeWithNext(prev.segments, index)) return prev;
      pushHistory();
      return { ...prev, segments: mergeWithNext(prev.segments, index) };
    });
  };

  /** 今プレビューが再生している場面を、再生ヘッドの位置で前後2場面に分割できるか。 */
  const canSplitAtPlayhead = useMemo(() => {
    if (!activeProgramSegment || form.segments.length >= MAX_CLIPS) return false;
    const segment = form.segments.find((s) => s.key === activeProgramSegment.key);
    if (!segment) return false;
    return canSplitSegment(segment, activeProgramSegment.offsetSeconds);
  }, [activeProgramSegment, form.segments]);

  /** 今プレビューが再生している場面を、再生ヘッドの位置で分割する(mergeSegmentWithNextの逆操作)。 */
  const splitAtPlayhead = () => {
    if (!activeProgramSegment) return;
    const { key, offsetSeconds } = activeProgramSegment;
    setForm((prev) => {
      const index = prev.segments.findIndex((segment) => segment.key === key);
      if (index === -1 || prev.segments.length >= MAX_CLIPS) return prev;
      const segment = prev.segments[index];
      if (!canSplitSegment(segment, offsetSeconds)) return prev;
      pushHistory();
      const newKey = crypto.randomUUID();
      return { ...prev, segments: splitSegment(prev.segments, index, offsetSeconds, newKey) };
    });
  };

  /** 今プレビューが再生している場面の開始点(イン点)を、再生ヘッドの位置に打ち直す。 */
  const trimStartToPlayhead = () => {
    if (!activeProgramSegment) return;
    const { key, offsetSeconds } = activeProgramSegment;
    const segment = form.segments.find((s) => s.key === key);
    if (!segment) return;
    pushHistory();
    updateSegment(key, { startFromSeconds: segment.startFromSeconds + offsetSeconds });
  };

  /** 今プレビューが再生している場面の終了点(アウト点)を、再生ヘッドの位置に打ち直す。 */
  const trimEndToPlayhead = () => {
    if (!activeProgramSegment) return;
    const { key, offsetSeconds } = activeProgramSegment;
    pushHistory();
    updateSegment(key, { durationInSeconds: offsetSeconds });
  };

  const openBulkEdit = () => {
    setBulkEditText(form.segments.map((segment) => segment.caption).join("\n"));
    setBulkEditOpen(true);
  };

  const bulkEditLines = bulkEditText.split("\n");
  const canApplyBulkEdit = bulkEditLines.length === form.segments.length;

  const applyBulkEdit = () => {
    if (!canApplyBulkEdit) return;
    pushHistory();
    setForm((prev) => ({
      ...prev,
      segments: prev.segments.map((segment, index) => ({ ...segment, caption: bulkEditLines[index] })),
    }));
    setBulkEditOpen(false);
  };

  /**
   * タイムライン上の場面クリック。素クリックは単一選択、Ctrl/Cmd+クリックは個別トグル、
   * Shift+クリックは主選択(アンカー)から現在行までを範囲選択する(一般的なファイラー等と同じ挙動)。
   * Pointer Eventsベースのドラッグ処理(pointerDrag.ts)ではReact.MouseEventを扱いにくいため、
   * 必要な修飾キーだけを受け取る形にしている。
   */
  const selectSegment = (
    key: string,
    index: number,
    modifiers: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }
  ) => {
    if (modifiers.shiftKey && selectedSegmentKey) {
      const anchorIndex = form.segments.findIndex((segment) => segment.key === selectedSegmentKey);
      if (anchorIndex !== -1) {
        const [from, to] = anchorIndex < index ? [anchorIndex, index] : [index, anchorIndex];
        setSelectedKeys(new Set(form.segments.slice(from, to + 1).map((segment) => segment.key)));
        setAudioSelection(null);
        return;
      }
    }
    if (modifiers.metaKey || modifiers.ctrlKey) {
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
      setSelectedSegmentKey(key);
      setAudioSelection(null);
      return;
    }
    selectOnly(key);
  };

  /** コマ送り(負は戻る)。 */
  const stepFrames = (frames: number) => {
    const player = playerRef.current;
    if (!player) return;
    player.pause();
    player.seekTo(Math.max(0, Math.min(Math.max(durationInFrames - 1, 0), player.getCurrentFrame() + frames)));
  };
  /** 前・次の切れ目(場面の境目)へ。 */
  const jumpEdit = (direction: 1 | -1) => {
    const edges = segmentSpans(form.segments).flatMap((span) => [span.start, span.end]);
    const target = nextEdit(edges, (playerRef.current?.getCurrentFrame() ?? previewFrame) / VIDEO_FPS, direction);
    if (target !== null) playerRef.current?.seekTo(Math.min(Math.max(durationInFrames - 1, 0), Math.round(target * VIDEO_FPS)));
  };
  /** J/K/L(Premiere Pro と同じ): L は再生(押すたびに2倍・4倍)、J は逆再生、K は止める。 */
  const shuttle = (key: "j" | "k" | "l") => {
    const player = playerRef.current;
    if (!player) return;
    if (key === "k") {
      player.pause();
      setPlaybackRate(1);
      return;
    }
    const sign = key === "l" ? 1 : -1;
    const next = player.isPlaying() && Math.sign(playbackRate) === sign ? Math.max(-4, Math.min(4, playbackRate * 2)) : sign;
    setPlaybackRate(next);
    if (!player.isPlaying()) player.play();
  };
  const markers = project?.markers ?? [];
  /** 今の秒に印を付ける(マーカー)。 */
  const addMarker = () => {
    const seconds = Math.round(((playerRef.current?.getCurrentFrame() ?? previewFrame) / VIDEO_FPS) * 100) / 100;
    setProject((prev) => (prev ? { ...prev, markers: [...(prev.markers ?? []), { seconds, note: "" }] } : prev));
    setLeftTab("markers");
  };
  const changeMarker = (index: number, note: string) =>
    setProject((prev) => (prev ? { ...prev, markers: (prev.markers ?? []).map((marker, i) => (i === index ? { ...marker, note } : marker)) } : prev));
  const removeMarker = (index: number) =>
    setProject((prev) => (prev ? { ...prev, markers: (prev.markers ?? []).filter((_, i) => i !== index) } : prev));
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditableTarget =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable;
      // ボタン/セレクトにフォーカスがある時はSpace/矢印キーのネイティブな挙動
      // (ボタン押下・選択肢の移動)を優先し、プレイヤー操作に奪わないようにする。
      const isFocusedControl =
        target instanceof HTMLButtonElement || target instanceof HTMLSelectElement;
      const isRedoCombo =
        (e.metaKey || e.ctrlKey) && ((e.shiftKey && e.key.toLowerCase() === "z") || e.key.toLowerCase() === "y");
      const isUndoCombo = (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z";

      if (isRedoCombo) {
        e.preventDefault();
        redo();
        return;
      }
      if (isUndoCombo) {
        e.preventDefault();
        undo();
        return;
      }
      if (isEditableTarget) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selectedKeys.size > 0) {
        e.preventDefault();
        removeSegments(selectedKeys);
        return;
      }
      if (e.key.toLowerCase() === "s" && !e.metaKey && !e.ctrlKey && canSplitAtPlayhead) {
        e.preventDefault();
        splitAtPlayhead();
        return;
      }
      if (e.key.toLowerCase() === "i" && !e.metaKey && !e.ctrlKey && activeSegmentKey) {
        e.preventDefault();
        trimStartToPlayhead();
        return;
      }
      if (e.key.toLowerCase() === "o" && !e.metaKey && !e.ctrlKey && activeSegmentKey) {
        e.preventDefault();
        trimEndToPlayhead();
        return;
      }
      if (isFocusedControl) return;
      if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        playerRef.current?.toggle();
        return;
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        // Shift で5コマずつ(Premiere Pro と同じ)
        stepFrames((e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 5 : 1));
        return;
      }
      // 2026-12-22 Premiere Pro 風: ↑↓ で前後の切れ目へ、M で印、J/K/L で逆再生・止める・再生(押すたびに速く)、Esc で選ぶのをやめる
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        jumpEdit(e.key === "ArrowUp" ? -1 : 1);
        return;
      }
      const key = e.key.toLowerCase();
      if (key === "m") {
        e.preventDefault();
        addMarker();
        return;
      }
      if (key === "j" || key === "k" || key === "l") {
        e.preventDefault();
        shuttle(key);
        return;
      }
      if (e.key === "Escape") {
        selectOnly(null);
        setSelectedObjectId(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  const handleAddSfx = async (file: File | null) => {
    if (!file || sfxClips.length >= MAX_SFX_CLIPS) return;
    setSfxUploading(true);
    try {
      const { path, fileName } = await uploadAudioFile(file);
      // 現在の再生位置(プレビュー上の秒数)に追加する。全体の長さを超えないようクランプする。
      const currentSeconds = Math.min(
        stats.totalSeconds,
        Math.max(0, (playerRef.current?.getCurrentFrame() ?? 0) / VIDEO_FPS)
      );
      const key = crypto.randomUUID();
      setSfxClips((prev) => [
        ...prev,
        {
          key,
          src: path,
          label: fileName,
          startFromSeconds: currentSeconds,
          volume: DEFAULT_CLIP_VOLUME,
        },
      ]);
      // 追加した効果音を選び、そのまま開始(秒)を決められるようにする
      selectSfx(key);
    } catch (error) {
      alert(toFriendlyErrorMessage(error, "効果音のアップロードに失敗しました"));
    } finally {
      setSfxUploading(false);
    }
  };

  /** アップロードなしで、同梱プリセット(著作権フリー)の効果音を現在の再生位置に追加する。 */
  const handleAddSfxPreset = (preset: AudioPreset) => {
    if (sfxClips.length >= MAX_SFX_CLIPS) return;
    const currentSeconds = Math.min(
      stats.totalSeconds,
      Math.max(0, (playerRef.current?.getCurrentFrame() ?? 0) / VIDEO_FPS)
    );
    const key = crypto.randomUUID();
    setSfxClips((prev) => [
      ...prev,
      {
        key,
        src: preset.src,
        label: preset.label,
        startFromSeconds: currentSeconds,
        volume: DEFAULT_CLIP_VOLUME,
      },
    ]);
    // 追加した効果音を選び、そのまま開始(秒)を決められるようにする
    selectSfx(key);
  };

  const updateSfxClip = (key: string, patch: Partial<Pick<ProjectSfxClip, "startFromSeconds" | "volume">>) => {
    setSfxClips((prev) => prev.map((clip) => (clip.key === key ? { ...clip, ...patch } : clip)));
  };

  const removeSfxClip = (key: string) => {
    setSfxClips((prev) => prev.filter((clip) => clip.key !== key));
  };

  /** 指定場面の、書き出し後の動画(=再生順)上での開始秒。ナレーション音声の配置に使う。 */
  const segmentStartSeconds = (index: number): number =>
    form.segments.slice(0, index).reduce((sum, segment) => sum + segment.durationInSeconds, 0);

  /**
   * 生成したナレーションをタイムラインに載せる。同じ場面のナレーションが既にあれば
   * 置き換える(作り直しのたびに同じ台詞が重なって二重に聞こえるのを防ぐ)。
   */
  const upsertNarrationClip = (
    segmentKey: string,
    startFromSeconds: number,
    caption: string,
    path: string,
    voiceName: string,
    options: { keepStart?: boolean } = {}
  ) => {
    setSfxClips((prev) => {
      const next: ProjectSfxClip = {
        key: crypto.randomUUID(),
        src: path,
        label: caption.slice(0, 12),
        startFromSeconds,
        volume: DEFAULT_CLIP_VOLUME,
        narrationSegmentKey: segmentKey,
        narrationVoice: voiceName,
        narrationText: caption,
      };
      const existingIndex = prev.findIndex((clip) => clip.narrationSegmentKey === segmentKey);
      if (existingIndex !== -1) {
        // 声をそろえるための作り直しでは、利用者が動かした開始位置はそのまま残す
        return prev.map((clip, i) =>
          i === existingIndex
            ? {
                ...next,
                key: clip.key,
                volume: clip.volume,
                startFromSeconds: options.keepStart ? clip.startFromSeconds : next.startFromSeconds,
              }
            : clip
        );
      }
      if (prev.length >= MAX_SFX_CLIPS) return prev;
      return [...prev, next];
    });
  };

  /** 選択中場面の字幕をAIナレーション(読み上げ音声)に変換し、SEと同じ扱いでタイムラインに追加する。 */
  const handleGenerateNarrationForSegment = async (key: string) => {
    const index = form.segments.findIndex((segment) => segment.key === key);
    if (index === -1) return;
    const caption = form.segments[index].caption.trim();
    if (!caption) return;
    const isReplacing = sfxClips.some((clip) => clip.narrationSegmentKey === key);
    if (!isReplacing && sfxClips.length >= MAX_SFX_CLIPS) {
      alert(`効果音/ナレーションの上限(${MAX_SFX_CLIPS}件)に達しているため追加できません`);
      return;
    }
    setNarrationGenerating({ current: 0, total: 1 });
    try {
      const { path } = await requestVoiceover(caption, narrationVoice);
      upsertNarrationClip(key, segmentStartSeconds(index), caption, path, narrationVoice);
    } catch (error) {
      alert(toFriendlyErrorMessage(error, "ナレーション生成に失敗しました"));
    } finally {
      setNarrationGenerating(null);
    }
  };

  /**
   * 字幕が入っている全場面分、順番にAIナレーションを生成してタイムラインに追加する。
   * 既に同じ声で作ってある場面は飛ばす(無料枠のTTSは1日あたりの上限が厳しく、
   * やり直しのたびに全件を作り直すとすぐ上限に達するため)。
   */
  /**
   * 字幕を全場面に一括で付ける。字幕を付けるかどうかは編集画面で決める流れにしたため、
   * ここが字幕の入口になる。自動編集が場面ごとに書き起こした下書き(speechText)が全場面に
   * あればそれを流し込むだけで済ませ(APIを呼ばない)、無ければ動画全体を文字起こしして
   * 各場面に割り当てる。
   */
  const { transcribeState, handleTranscribe } = useTranscribeJob({
    onDone: (transcribed) => {
      setForm((prev) => {
        const captions = assignTranscriptToSegments(transcribed, prev.segments);
        return { ...prev, segments: prev.segments.map((segment, i) => ({ ...segment, caption: captions[i] })) };
      });
    },
  });
  const isTranscribingCaptions =
    transcribeState.status === "uploading" ||
    transcribeState.status === "processing" ||
    transcribeState.status === "generating";

  const handleGenerateCaptionsForAll = () => {
    if (!project || form.segments.length === 0 || isTranscribingCaptions) return;
    pushHistory();
    if (form.segments.every((segment) => segment.speechText !== undefined)) {
      setForm((prev) => ({
        ...prev,
        segments: prev.segments.map((segment) => ({ ...segment, caption: segment.speechText ?? segment.caption })),
      }));
      return;
    }
    void handleTranscribe(project.videoPath, project.videoDurationInSeconds);
  };

  const handleClearCaptions = () => {
    // 1回押すだけで全場面の字幕が消えてしまうため、確認を挟む(元に戻すでも戻せる)。
    if (!window.confirm("全場面の字幕を削除します。よろしいですか?")) return;
    pushHistory();
    setForm((prev) => ({ ...prev, segments: prev.segments.map((segment) => ({ ...segment, caption: "" })) }));
  };

  const handleGenerateNarrationForAll = async () => {
    // 対象は「まだナレーションが無い、字幕のある場面」と「今選んでいる声と違う声で作ったナレーション」。
    // 後者も作り直さないと、先に作った分と声が混ざってしまう(videoProject.tsのnarrationVoice参照)。
    // 同じ文・同じ声の音声はサーバーに保存してあるため(voiceoverCache.ts)、作り直してもAPIは使わない。
    const narrationBySegment = new Map(
      sfxClips.flatMap((clip) => (clip.narrationSegmentKey ? [[clip.narrationSegmentKey, clip] as const] : []))
    );
    const targets = form.segments.flatMap((segment, index) => {
      const existing = narrationBySegment.get(segment.key);
      if (existing) {
        if (existing.narrationVoice === narrationVoice) return [];
        const text = (existing.narrationText ?? segment.caption).trim();
        return text ? [{ segment, index, text, isRevoice: true }] : [];
      }
      const text = segment.caption.trim();
      return text ? [{ segment, index, text, isRevoice: false }] : [];
    });
    if (targets.length === 0) {
      alert(
        form.segments.some((segment) => segment.caption.trim().length > 0)
          ? "字幕のある場面は全て、今の声でナレーションを作ってあります。作り直したい場面は、その場面を選んで個別に作ってください"
          : "字幕が入っている場面がありません"
      );
      return;
    }

    narrationCancelRef.current = false;
    let sfxCount = sfxClips.length;
    setNarrationGenerating({ current: 0, total: targets.length });
    for (let i = 0; i < targets.length; i++) {
      if (narrationCancelRef.current) break;
      if (!targets[i].isRevoice && sfxCount >= MAX_SFX_CLIPS) {
        alert(`効果音/ナレーションの上限(${MAX_SFX_CLIPS}件)に達したため、途中で停止しました`);
        break;
      }
      const { segment, index, text: caption, isRevoice } = targets[i];
      try {
        // Gemini APIはアプリ全体で直列実行が前提(rateLimiter.ts)のため、あえて逐次待つ
        const { path } = await requestVoiceover(caption, narrationVoice);
        upsertNarrationClip(segment.key, segmentStartSeconds(index), caption, path, narrationVoice, {
          keepStart: isRevoice,
        });
        if (!isRevoice) sfxCount += 1;
      } catch (error) {
        // ここまでに生成できた分はタイムラインに残るため、上限に達した場合でも
        // 翌日に「全場面に一括生成」を押し直せば、残りの分だけが生成される。
        alert(
          `「${caption.slice(0, 10)}」のナレーション生成に失敗したため、ここで中断しました(${i}/${targets.length}件完了)。\n\n${
            toFriendlyErrorMessage(error, "少し時間をおいて、もう一度お試しください")
          }`
        );
        break;
      }
      setNarrationGenerating({ current: i + 1, total: targets.length });
    }
    narrationCancelRef.current = false;
    setNarrationGenerating(null);
  };

  const handleSetBgm = async (file: File | null) => {
    if (!file) return;
    setBgmUploading(true);
    try {
      const { path, fileName } = await uploadAudioFile(file);
      setBgm({ src: path, label: fileName, volume: 0.4, fadeInSeconds: 0, fadeOutSeconds: 0 });
      // 追加・変更したBGMを選び、そのまま音量やフェードを決められるようにする
      selectBgm();
    } catch (error) {
      alert(toFriendlyErrorMessage(error, "BGMのアップロードに失敗しました"));
    } finally {
      setBgmUploading(false);
    }
  };

  /** アップロードなしで、同梱プリセット(著作権フリー)のBGMに変更する。 */
  const handleSetBgmPreset = (preset: AudioPreset) => {
    setBgm({ src: preset.src, label: preset.label, volume: 0.4, fadeInSeconds: 0, fadeOutSeconds: 0 });
    selectBgm();
  };

  const handleCopyCaptions = async () => {
    const text = form.segments
      .map((segment) => segment.caption)
      .filter((caption) => caption.trim().length > 0)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("done");
      setTimeout(() => setCopyStatus("idle"), 2000);
    } catch {
      alert("クリップボードへのコピーに失敗しました");
    }
  };

  const handleExportProject = () => {
    if (!project) return;
    const exported: VideoProject = {
      ...project,
      primaryColor,
      captionStyle,
      fontFamily,
      captionPosition,
      fontSize,
      fadeInOut,
      segments: form.segments,
      sfx: sfxClips,
      bgm,
    };
    const blob = new Blob([JSON.stringify(exported, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${project.videoFileName ?? "project"}.editor-project.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportProjectFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const imported = parseProjectJson(text);
    if (!imported) {
      alert("このファイルは編集データではないようです。「編集データを保存」で保存した、名前が .editor-project.json で終わるファイルを選んでください。");
      return;
    }
    if (!window.confirm("今の編集内容は消えて、選んだ編集データの状態に置き換わります。よろしいですか?")) return;
    setProject(imported);
    setForm({ segments: imported.segments });
    setPrimaryColor(imported.primaryColor);
    setCaptionStyle(imported.captionStyle);
    setFontFamily(imported.fontFamily);
    setCaptionPosition(imported.captionPosition);
    setFontSize(imported.fontSize);
    setFadeInOut(imported.fadeInOut);
    setSfxClips(imported.sfx);
    setBgm(imported.bgm);
    setHistory([]);
    setFuture([]);
    selectOnly(null);
    saveProject(imported);
  };

  /**
   * タブを押した時。字幕・音声と演出は設定シートも開く。カットはタイムラインの下の操作ボタンが主役、
   * 効果音・BGMは設定をタイムラインの下に常に出す(settingsInline)ので、どちらもシートは開かない。
   * 場面を押しただけではシートを開かない: 押した瞬間にシートが出ると、ドラッグ中のタイムラインが隠れるため。
   */
  // 効果音・BGMは動画全体の時刻で置く音なので、スマホでもタイムラインと設定を同時に見られるよう、
  // 設定をシートにせずタイムラインの下に常に出す(「AIに頼む」を開いた時だけは、これまでどおりシート)。
  const settingsInline = (activeTab === "se" || activeTab === "bgm") && !sheetOpen;
  const handleSelectTab = (tab: EditorTab) => {
    setActiveTab(tab);
    // 場面ごとに設定するタブで何も選んでいなければ(効果音を選んだ後など)、再生位置の場面を選ぶ
    if ((tab === "cut" || tab === "caption" || tab === "effects") && selectedKeys.size === 0) {
      const key = activeSegmentKey ?? form.segments[0]?.key ?? null;
      if (key) selectOnly(key);
    }
    setSettingsView("tab");
    setSheetOpen(tab === "caption" || tab === "effects" || tab === "objects");
  };
  const openSettings = () => {
    setSettingsView("tab");
    setSheetOpen(true);
  };
  const openAiPanel = () => {
    setSettingsView("ai");
    setSheetOpen(true);
  };
  const closeSettings = () => {
    setSheetOpen(false);
    setSettingsView("tab");
  };
  const togglePlay = () => playerRef.current?.toggle();
  const toggleMute = () => {
    const player = playerRef.current;
    if (!player) return;
    if (player.isMuted()) player.unmute();
    else player.mute();
    setIsMuted(player.isMuted());
  };
  const showFullscreen = () => playerRef.current?.requestFullscreen();
  /** スマホ・タブレット: 字幕・素材・マーカーの一覧をシートで開く。 */
  const openList = () => {
    setSettingsView("list");
    setSheetOpen(true);
  };
  /** 動画の先頭からの秒数の位置を、プレビューに映す。 */
  const previewAtSeconds = (seconds: number) => playerRef.current?.seekTo(Math.max(0, Math.round(seconds * VIDEO_FPS)));
  /** 場面内の秒数の位置を、プレビューに映す(画面に出す文字等の表示時間を動かした時)。 */
  const previewInClip = (segmentKey: string, offsetSeconds: number) => {
    const range = segmentFrameRanges.find((r) => r.key === segmentKey);
    if (!range) return;
    playerRef.current?.seekTo(Math.min(range.endFrame - 1, range.startFrame + Math.round(offsetSeconds * VIDEO_FPS)));
  };
  /** 設定パネルの「‹ 場面N ›」。その場面を選び、動画も場面の頭へ移す。 */
  const goToClip = (index: number) => {
    const target = form.segments[Math.max(0, Math.min(form.segments.length - 1, index))];
    if (!target) return;
    selectOnly(target.key);
    const range = segmentFrameRanges.find((r) => r.key === target.key);
    if (range) playerRef.current?.seekTo(range.startFrame);
  };

  if (!hasCheckedProject) {
    return null;
  }

  if (!project) {
    return <EmptyState />;
  }

  const selectedSegmentIndex = selectedSegmentKey
    ? form.segments.findIndex((segment) => segment.key === selectedSegmentKey)
    : -1;
  const selectionLabel =
    selectedKeys.size > 1
      ? `${selectedKeys.size}件の場面`
      : selectedSegmentIndex >= 0
        ? `場面${selectedSegmentIndex + 1}`
        : audioSelection?.kind === "bgm"
          ? "BGM"
          : audioSelection?.kind === "sfx"
            ? "選んだ音"
            : undefined;
  // 演出タブの「動画全体」は場面に関係ない設定なので、選択中の場面名は出さない。
  // 効果音・BGMタブも、パネルの中に選んだ音の名前が出るため、見出しの横の補足(「選んだ音」「BGM」)は出さない。
  const settingsTargetLabel =
    (activeTab === "effects" && effectsScope === "global") || activeTab === "se" || activeTab === "bgm"
      ? undefined
      : selectionLabel;

  const cutTools: ToolItem[] = [
    {
      key: "split",
      label: "場面を分ける",
      icon: <ScissorsIcon />,
      onClick: splitAtPlayhead,
      disabled: !canSplitAtPlayhead,
      shortcut: "S",
    },
    {
      key: "trim-start",
      label: "ここから使う",
      icon: <TrimStartIcon />,
      onClick: trimStartToPlayhead,
      disabled: activeSegmentKey === null,
      shortcut: "I",
    },
    {
      key: "trim-end",
      label: "ここまで使う",
      icon: <TrimEndIcon />,
      onClick: trimEndToPlayhead,
      disabled: activeSegmentKey === null,
      shortcut: "O",
    },
    {
      key: "add",
      label: "削除部分を復元",
      // 選んだ場面の複製ではなく、削除した部分(一番長い空き)の先頭から最大5秒を末尾に戻す
      title: "削除した部分のうち一番長い所から、最大5秒を動画の最後に戻します",
      icon: <RestoreClipIcon />,
      onClick: addSegment,
      disabled: !canAddSegment,
    },
  ];
  // スマホでは選択中場面の設定(複製・結合・削除・音量)を開くボタンも並べる
  const cutToolsWithSettings: ToolItem[] = [
    ...cutTools,
    // タブレット縦向き以上では設定が常に見えているので出さない(.tool-only-sheet)
    { key: "settings", label: "設定", icon: <SettingsIcon />, onClick: openSettings, className: "tool-only-sheet" },
  ];

  // AIナレーションは、一括生成(「全場面の字幕」欄)と場面ごとの欄(字幕の見た目の次)に分けて置く。
  // どちらも同じ声の設定・生成中の状態を使うので、同じ値を渡す。
  const narrationProps = {
    segments: form.segments,
    selectedSegmentKey,
    audioSelection,
    narrationClips: narrationOnlyClips,
    totalSfxCount: sfxClips.length,
    maxSfxClips: MAX_SFX_CLIPS,
    onUpdateSfx: updateSfxClip,
    onRemoveSfx: removeSfxClip,
    voiceOptions: VOICE_OPTIONS,
    narrationVoice,
    onChangeNarrationVoice: setNarrationVoice,
    muteOriginalUnderNarration,
    onChangeMuteOriginalUnderNarration: setMuteOriginalUnderNarration,
    onChangeSegmentVolume: (key: string, volume: number) => updateSegment(key, { volume }),
    narrationGenerating,
    onGenerateNarrationForSegment: (key: string) => void handleGenerateNarrationForSegment(key),
    onGenerateNarrationForAll: () => void handleGenerateNarrationForAll(),
    onCancelNarrationGeneration: () => {
      narrationCancelRef.current = true;
    },
  };
  const narrationPanel = <NarrationInspectorPanel {...narrationProps} />;
  const narrationBulkAction = <NarrationBulkGenerate {...narrationProps} />;

  // 字幕の見た目の詳しい設定(配色・見た目・フォント・位置・文字サイズ)。選んでいる場面(無ければ全体)に使う。
  // 字幕タブの「字幕の見た目」欄で、文字スタイルの下に畳んで置く。全体のフェードは演出タブの「動画全体」に移した。
  const captionLookSettings = (
    <>
      <div className="editor-field-row">
        <label className="editor-field">
          <span>配色</span>
          <input type="color" value={shownLook.primaryColor} onChange={(e) => changeCaptionLook({ primaryColor: e.target.value })} />
        </label>
        <label className="editor-field">
          <span>見た目</span>
          <select
            value={shownLook.captionStyle}
            onChange={(e) => changeCaptionLook({ captionStyle: e.target.value as CaptionStyle })}
          >
            {CAPTION_STYLE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="editor-field-row">
        <label className="editor-field">
          <span>フォント</span>
          <select
            value={shownLook.fontFamily}
            onChange={(e) => changeCaptionLook({ fontFamily: e.target.value as CaptionFontFamily })}
          >
            {CAPTION_FONT_FAMILY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="editor-field">
          <span>位置</span>
          <select value={shownPositionValue} onChange={(e) => changeCaptionPosition(e.target.value)}>
            {chinFixed ? <option value={CHIN_POSITION}>顎の下(固定)</option> : null}
            {CAPTION_POSITION_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="editor-field">
        <span>文字サイズ</span>
        <select value={shownLook.fontSize} onChange={(e) => changeCaptionLook({ fontSize: e.target.value as CaptionFontSize })}>
          {CAPTION_FONT_SIZE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </>
  );

  const tabSettings =
    activeTab === "cut" ? (
      <ClipInspectorPanel
        segments={form.segments}
        selectedSegmentKey={selectedSegmentKey}
        selectedCount={selectedKeys.size}
        onUpdateSegment={updateSegment}
        onMergeWithNext={mergeSegmentWithNext}
        onDuplicate={duplicateSegment}
        onRemove={(key) => removeSegments(new Set([key]))}
        onDeleteSelected={() => removeSegments(selectedKeys)}
      />
    ) : activeTab === "caption" ? (
        <CaptionInspectorPanel
          segments={form.segments}
          selectedSegmentKey={selectedSegmentKey}
          selectedCount={selectedKeys.size}
          onUpdateSegment={updateSegment}
          onUpdateEmphasis={updateSegmentEffects}
          captionTextStyleId={shownCaptionTextStyleId}
          textStyleScope={styleTargetSegments.length === 0 ? "all" : styleTargetSegments.length === 1 ? "clip" : "clips"}
          onPickTextStyle={pickCaptionTextStyle}
          onApplyTextStyleToAll={applyCaptionLookToAll}
          keywordHighlights={project?.keywordHighlights ?? []}
          captionWordSync={resolveWordSync(project?.captionWordSync)}
          onUpdateCaptionLook={updateProjectEffects}
          onApplyAnimationToAll={applyAnimationToAll}
          onOpenBulkEdit={openBulkEdit}
          canOpenBulkEdit={form.segments.length > 0}
          onGenerateCaptionsForAll={handleGenerateCaptionsForAll}
          captionsGenerating={isTranscribingCaptions}
          transcribeSeconds={project?.videoDurationInSeconds ?? 0}
          captionsError={transcribeState.status === "error" ? transcribeState.message : null}
          onClearCaptions={handleClearCaptions}
          hasAnyCaption={form.segments.some((segment) => segment.caption.trim().length > 0)}
          narrationBulkAction={narrationBulkAction}
          narrationSection={narrationPanel}
          lookSettings={captionLookSettings}
        />
    ) : activeTab === "effects" ? (
      <EffectsInspectorPanel
        scope={effectsScope}
        onChangeScope={setEffectsScope}
        segments={form.segments}
        selectedSegmentKey={selectedSegmentKey}
        selectedCount={selectedKeys.size}
        hook={project?.hook ?? null}
        cta={project?.cta ?? null}
        globalOverlays={project?.globalOverlays ?? null}
        globalImages={project?.globalImages ?? null}
        videoAdjust={project?.videoAdjust}
        fadeInOut={fadeInOut}
        onChangeFadeInOut={setFadeInOut}
        totalSeconds={stats.totalSeconds}
        onUpdateSegmentEffects={updateSegmentEffects}
        onUpdateProjectEffects={updateProjectEffects}
        onPreviewInClip={previewInClip}
        onPreviewInProgram={previewAtSeconds}
        cameraRuleId={project?.cameraRuleId}
        onApplyCameraRule={applyCameraRuleToAll}
      />
    ) : activeTab === "objects" ? (
      <ObjectPanel
        items={objectItems}
        currentSeconds={previewFrame / VIDEO_FPS}
        selectedId={selectedObjectId}
        onSelect={setSelectedObjectId}
        onStart={rememberObjects}
        onChange={changeObject}
        onRemove={removeObject}
        onDuplicate={duplicateObject}
        onReorder={reorderObject}
        onAdd={addObject}
        onAddImage={(file) => void addObjectImage(file)}
        imageUploading={objectImageUploading}
        canUndo={objectHistory.length > 0}
        onUndo={undoObjects}
        onSeek={previewAtSeconds}
      />
    ) : activeTab === "se" ? (
      <SfxInspectorPanel
        audioSelection={audioSelection}
        sfxClips={sfxOnlyClips}
        totalSfxCount={sfxClips.length}
        sfxUploading={sfxUploading}
        maxSfxClips={MAX_SFX_CLIPS}
        sfxPresets={SFX_PRESETS}
        onUpdateSfx={updateSfxClip}
        onRemoveSfx={removeSfxClip}
        onAddSfxFile={(file) => void handleAddSfx(file)}
        onAddSfxPreset={handleAddSfxPreset}
      />
    ) : activeTab === "bgm" ? (
      <BgmInspectorPanel
        audioSelection={audioSelection}
        bgm={bgm}
        bgmUploading={bgmUploading}
        bgmPresets={BGM_PRESETS}
        onSetBgmField={(patch) => setBgm((prev) => (prev ? { ...prev, ...patch } : prev))}
        onRemoveBgm={() => setBgm(null)}
        onSetBgmFile={(file) => void handleSetBgm(file)}
        onSetBgmPreset={handleSetBgmPreset}
      />
    ) : null;

  // カット・字幕・演出(場面ごと)では、設定パネルを閉じずに前後の場面へ移れるようにする。
  // 効果音・BGMは動画全体の時刻で置く音で、場面ごとの設定ではないため切り替えは出さない。
  const showClipNav =
    settingsView === "tab" &&
    (activeTab === "cut" || activeTab === "caption" || (activeTab === "effects" && effectsScope === "clip"));
  const clipNav: ClipNav | undefined = showClipNav
    ? {
        label:
          selectedSegmentIndex >= 0
            ? `場面${selectedSegmentIndex + 1} / ${form.segments.length}`
            : "場面を選んでいません",
        canPrev: selectedSegmentIndex > 0,
        canNext: selectedSegmentIndex < form.segments.length - 1,
        onPrev: () => goToClip(selectedSegmentIndex - 1),
        onNext: () => goToClip(selectedSegmentIndex + 1),
      }
    : undefined;

  const leftPanelProps = {
    tab: leftTab,
    onTab: setLeftTab,
    segments: form.segments,
    currentSeconds: previewFrame / VIDEO_FPS,
    isPlaying: isPreviewPlaying,
    selectedKeys,
    onSeek: previewAtSeconds,
    onSelectSegment: (key: string) => selectOnly(key),
    onEditBegin: pushHistory,
    onEditCaption: (key: string, caption: string) => updateSegment(key, { caption }),
    sfxPresets: SFX_PRESETS,
    onAddSfx: (preset: AudioPreset) => {
      handleAddSfxPreset(preset);
      if (activeTab !== "se") setActiveTab("se");
    },
    canAddSfx: sfxClips.length < MAX_SFX_CLIPS,
    onAddImage: (file: File) => {
      void addObjectImage(file);
      if (activeTab !== "objects") setActiveTab("objects");
    },
    imageUploading: objectImageUploading,
    videoName: project.videoFileName ?? "元の動画",
    videoSeconds: project.videoDurationInSeconds,
    markers,
    onChangeMarker: changeMarker,
    onRemoveMarker: removeMarker,
    onAddMarker: addMarker,
  };

  return (
    <div
      className={`editor-app pp${sheetOpen ? " sheet-open" : ""}${settingsInline ? " settings-inline" : ""}`}
    >
      <AppTopBar
        className="editor-area-topbar"
        backHref="/create/steps"
        backLabel="前の手順(工程ごとの編集)へ戻る"
        onBack={handleGoToAutoEdit}
        onHome={handleBackToTop}
        title="編集"
        phase="確かめて書き出す"
        actions={
          <>
            <button type="button" className="btn-outline topbar-outline hidden lg:inline-flex" onClick={handleExportProject}>
              <SaveIcon size={16} />
              編集データを保存
            </button>
            <label className="btn-outline topbar-outline hidden cursor-pointer lg:inline-flex">
              <FolderOpenIcon size={16} />
              保存したデータを開く
              <input
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(e) => {
                  void handleImportProjectFile(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              className={`topbar-pill${settingsView === "ai" && sheetOpen ? " active" : ""}`}
              onClick={openAiPanel}
            >
              <SparkleIcon size={16} />
              AIに頼む
            </button>
            <EditorMenu
              items={[
                {
                  key: "auto-edit",
                  label: "工程ごとの編集へ戻る",
                  description: "工程を1つずつ実行し、結果を確かめながら作り直す(手本動画が必要です)",
                  icon: <SparkleIcon />,
                  onClick: handleGoToAutoEdit,
                },
                {
                  key: "save",
                  label: "編集データを保存",
                  description: "今の編集の状態をファイルに残す(動画そのものは含まない)",
                  icon: <SaveIcon />,
                  onClick: handleExportProject,
                },
                {
                  key: "open",
                  label: "保存した編集データを開く",
                  description: "保存したファイルを選んで、その時の状態に戻す",
                  icon: <FolderOpenIcon />,
                  accept: "application/json",
                  onFile: (file) => void handleImportProjectFile(file),
                },
                {
                  key: "copy",
                  label: copyStatus === "done" ? "字幕をコピーしました" : "字幕をコピー",
                  description: "全場面の字幕を、文章としてコピーする",
                  icon: <CopyIcon />,
                  onClick: () => void handleCopyCaptions(),
                  keepOpen: true,
                },
                {
                  key: "start-over",
                  label: "別の動画からやり直す",
                  description: "今の編集を削除して、動画のアップロードからやり直す",
                  icon: <RestartIcon />,
                  danger: true,
                  onClick: handleStartOver,
                },
              ]}
              footer={
                <span>
                  全体の長さ {stats.totalSeconds.toFixed(1)}秒・場面 {stats.clipCount}個・文字数 {stats.charCount}字
                </span>
              }
            />
          </>
        }
      />

      <EditorTabBar
        className="editor-area-tabs"
        active={activeTab}
        onSelect={handleSelectTab}
        onFinish={handleGoToExport}
        canFinish={canRender}
      />

      {/* プログラムモニター(再生しながら編集できる中心のプレビュー) */}
      <div className="editor-area-stage editor-stage">
        {form.segments.length > 0 ? (
          <div className="editor-stage-frame">
            <Player
              ref={playerRef}
              component={StandardVideo}
              inputProps={props}
              durationInFrames={Math.max(durationInFrames, 1)}
              fps={VIDEO_FPS}
              compositionWidth={VIDEO_WIDTH}
              compositionHeight={VIDEO_HEIGHT}
              style={{ width: "100%", height: "100%" }}
              playbackRate={playbackRate}
              clickToPlay
              loop
            />
            {!isPreviewPlaying && activeTab === "objects" ? (
              <ObjectLayer
                items={objectItems.filter((item) => isShownAt(item, previewFrame / VIDEO_FPS))}
                selectedId={selectedObjectId}
                onSelect={setSelectedObjectId}
                onStart={rememberObjects}
                onChange={changeObject}
              />
            ) : !isPreviewPlaying ? (
              <PreviewDragLayer
                segments={form.segments}
                globalOverlays={project?.globalOverlays}
                globalImages={project?.globalImages}
                frame={previewFrame}
                fontFamilyStack={resolveFontFamilyStack(fontFamily)}
                onMove={moveOverlayOnPreview}
              />
            ) : null}
            {safeZone ? <SafeZoneLayer /> : null}
          </div>
        ) : (
          <div className="editor-stage-empty">場面を追加するとここで再生確認できます</div>
        )}
      </div>

      {/* プログラムモニターの下の帯(Premiere Pro と同じ並び。2026-12-22) */}
      <MonitorBar
        className="editor-area-playback"
        fps={VIDEO_FPS}
        isPlaying={isPreviewPlaying}
        onTogglePlay={() => {
          setPlaybackRate(1);
          togglePlay();
        }}
        currentSeconds={previewFrame / VIDEO_FPS}
        totalSeconds={stats.totalSeconds}
        onStep={stepFrames}
        onJumpEdit={jumpEdit}
        onAddMarker={addMarker}
        safeZone={safeZone}
        onToggleSafeZone={() => setSafeZone((value) => !value)}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        isMuted={isMuted}
        onToggleMute={toggleMute}
        onFullscreen={showFullscreen}
        onOpenList={openList}
      >
        {activeTab === "cut" ? <ToolInline items={cutTools} /> : null}
      </MonitorBar>

      {/* 左の枠: 字幕の一覧・素材・マーカー(パソコンだけ。スマホ・タブレットは「一覧」ボタンからシートで出す) */}
      <LeftPanel className="pp-area-left" {...leftPanelProps} />

      <div className="editor-area-timeline">
        <TimelineRoot
          segments={form.segments}
          sfxClips={sfxClips}
          bgm={bgm}
          videoPath={project.videoPath}
          totalDurationSeconds={stats.totalSeconds}
          currentSeconds={previewFrame / VIDEO_FPS}
          selectedKeys={selectedKeys}
          activeSegmentKey={activeSegmentKey}
          audioSelection={audioSelection}
          onSelectSegment={selectSegment}
          onTrimStart={(key, value) => updateSegment(key, { startFromSeconds: value })}
          onTrimEnd={(key, value) => updateSegment(key, { durationInSeconds: value })}
          onTrimBegin={pushHistory}
          onReorder={reorderSegment}
          onSelectSfx={selectSfx}
          onMoveSfx={(key, value) => updateSfxClip(key, { startFromSeconds: value })}
          onSelectBgm={selectBgm}
          onScrub={(seconds) => playerRef.current?.seekTo(Math.round(seconds * VIDEO_FPS))}
          // 2026-12-22 Premiere Pro 風: トラックはタブで隠さず、全部いつも出す(V2 オブジェクト・V1 映像・C1 字幕・A2 効果音・A3 BGM)
          tracks={{ video: true, sfx: true, bgm: true }}
          sfxTrackLabel="効果音・AI音声"
          aboveVideo={(pixelsPerSecond) => (
            <ObjectTrack
              items={objectItems}
              pixelsPerSecond={pixelsPerSecond}
              totalDurationSeconds={stats.totalSeconds}
              selectedId={selectedObjectId}
              onSelect={(id) => {
                setSelectedObjectId(id);
                if (activeTab !== "objects") handleSelectTab("objects");
                const item = objectItems.find((entry) => entry.id === id);
                const seconds = previewFrame / VIDEO_FPS;
                if (item && (seconds < item.startSeconds || (item.endSeconds !== null && seconds >= item.endSeconds))) previewAtSeconds(item.startSeconds);
              }}
            />
          )}
          belowVideo={(pixelsPerSecond) => (
            <CaptionTrack
              segments={form.segments}
              pixelsPerSecond={pixelsPerSecond}
              totalDurationSeconds={stats.totalSeconds}
              selectedKeys={selectedKeys}
              onSelect={(key) => {
                selectOnly(key);
                if (activeTab !== "caption") handleSelectTab("caption");
              }}
            />
          )}
          markers={markers.map((marker) => marker.seconds)}
        />
      </div>

      <div className="editor-area-tools">
        {activeTab === "cut" ? (
          <ToolGrid items={cutToolsWithSettings} />
        ) : settingsInline ? null : (
          <div className="editor-tools-single">
            <button type="button" className="editor-open-settings-btn" onClick={openSettings}>
              {EDITOR_TAB_LABELS[activeTab]}の設定を開く{settingsTargetLabel ? `(${settingsTargetLabel})` : ""}
            </button>
          </div>
        )}
      </div>

      <SettingsPanel
        className="editor-area-settings"
        title={settingsView === "ai" ? "AIに頼む" : settingsView === "list" ? "字幕・素材・マーカー" : EDITOR_TAB_LABELS[activeTab]}
        subtitle={settingsView === "tab" ? settingsTargetLabel : undefined}
        clipNav={clipNav}
        onClose={closeSettings}
      >
        {/*
          「こういう演出を足して」「この文字を大きく」のような文章の依頼でAIに編集を直してもらう欄。
          自動編集の後に、手で1つずつ直す以外の方法でも演出を足せるようにするため(AiRevisePanel.tsx)。
        */}
        {/* 依頼文や処理中・完了した修正案を失わないよう、閉じても外さずに隠すだけにする */}
        <div hidden={settingsView !== "ai"}>
            <AiRevisePanel
              buildState={buildAiEditableState}
              videoDurationInSeconds={videoDurationInSeconds}
              selectedClip={
                selectedSegmentIndex >= 0
                  ? {
                      id: selectedSegmentIndex,
                      label: form.segments[selectedSegmentIndex].caption.trim().slice(0, 12) || "字幕なし",
                    }
                  : null
              }
              onApply={applyAiRevision}
              canUndo={aiUndoSnapshots.length > 0}
              undoCount={aiUndoSnapshots.length}
              onUndo={undoAiRevision}
              referencePath={project?.styleReferences?.[0]?.path ?? null}
            />
        </div>
        {settingsView === "tab" ? tabSettings : null}
        {settingsView === "list" ? <LeftPanel {...leftPanelProps} /> : null}
      </SettingsPanel>

      {bulkEditOpen ? (
        <div className="modal-backdrop" onClick={() => setBulkEditOpen(false)}>
          <div
            className="modal-panel flex flex-col gap-3 p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-sm font-semibold">字幕を一括編集</h2>
            <p className="text-xs" style={{ color: "var(--muted-2)" }}>
              1行=1場面です。行を増減すると適用できません(現在{bulkEditLines.length}行 / 場面
              {form.segments.length}個)。
            </p>
            <textarea
              value={bulkEditText}
              onChange={(e) => setBulkEditText(e.target.value)}
              className="field-input flex-1"
              style={{ minHeight: 280, resize: "vertical", fontFamily: "inherit" }}
            />
            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={() => setBulkEditOpen(false)} className="btn-ghost text-xs">
                キャンセル
              </button>
              <button
                type="button"
                onClick={applyBulkEdit}
                disabled={!canApplyBulkEdit}
                className="btn-primary px-4 py-1.5 text-sm"
              >
                適用
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
