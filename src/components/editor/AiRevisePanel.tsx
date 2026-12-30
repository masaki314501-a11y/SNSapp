"use client";

import { useEffect, useRef, useState } from "react";
import { WaitTime } from "@/components/WaitTime";
import type { EditableState, ReviseEditResult } from "@/lib/gemini/reviseEdit";
import { toFriendlyErrorMessage } from "@/lib/friendlyError";
import { countRevision, describeRevision } from "./reviseDiff";

const POLL_INTERVAL_MS = 1000;

type ReviseState =
  | { status: "idle" }
  | { status: "processing" }
  | ({ status: "done" } & ReviseEditResult)
  | { status: "error"; message: string };

type Props = {
  /** 見た目の手本の場所。あればAIに手本の動画も見せる。 */
  referencePath?: string | null;
  /** カット動画の場所(ローカルモードで、確認待ちの言葉を見つけるため)。 */
  videoPath?: string | null;
  /** 送信時点の編集内容。場面・効果音のidは今の並び順の番号。 */
  buildState: () => EditableState;
  videoDurationInSeconds: number;
  /** 選択中場面の番号(0始まり)と、その字幕の一部(依頼欄に表示する)。 */
  selectedClip: { id: number; label: string } | null;
  onApply: (result: ReviseEditResult) => void;
  canUndo: boolean;
  /** AIの直しを戻せる回数(新しい順に1つずつ戻す)。 */
  undoCount?: number;
  onUndo: () => void;
};

/**
 * 編集画面の「AIに修正を頼む」欄。「3つ目の画面に出す文字をもっと大きく」「冒頭をもっと煽って」の
 * ような文章の依頼をGeminiに渡し、直した編集内容と変更点の一覧を受け取る。勝手に書き換えず、
 * 変更点を見てから「反映する」を押した時だけ反映する(反映後も1回ぶん元に戻せる)。
 */
export const AiRevisePanel: React.FC<Props> = ({
  buildState,
  videoDurationInSeconds,
  selectedClip,
  onApply,
  canUndo,
  onUndo,
  referencePath,
  videoPath,
  undoCount = 0,
}) => {
  const [instruction, setInstruction] = useState("");
  const [aboutSelected, setAboutSelected] = useState(true);
  const [state, setState] = useState<ReviseState>({ status: "idle" });
  /** 頼んだ時の編集内容(修正案と比べて、実際に変わる物を数えるため)。 */
  const [sent, setSent] = useState<EditableState | null>(null);
  // 画面を離れた後も問い合わせ続けないよう、動いているタイマーを覚えておいて外れる時に止める。
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
  }, []);

  const poll = (jobId: string) => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/revise-edit/${jobId}`);
        const data = await res.json().catch(() => null);
        if (!res.ok || !data) throw new Error(data?.error ?? "状態の取得に失敗しました");
        if (data.status === "processing") return;
        clearInterval(timer);
        setState(data as ReviseState);
      } catch (error) {
        clearInterval(timer);
        setState({ status: "error", message: toFriendlyErrorMessage(error, "状態の取得に失敗しました") });
      }
    }, POLL_INTERVAL_MS);
    pollTimerRef.current = timer;
  };

  const submit = async () => {
    if (!instruction.trim()) return;
    setState({ status: "processing" });
    const current = buildState();
    setSent(current);
    try {
      const res = await fetch("/api/revise-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instruction: instruction.trim(),
          selectedClipId: aboutSelected && selectedClip ? selectedClip.id : null,
          videoDurationInSeconds,
          state: current,
          // 渡す物: 指示文・編集中の中身・手本の動画(2026-12-22 内藤さん)
          referencePath: referencePath ?? null,
          videoPath: videoPath ?? null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.jobId) throw new Error(data?.error ?? "AIへの依頼に失敗しました");
      poll(data.jobId);
    } catch (error) {
      setState({ status: "error", message: toFriendlyErrorMessage(error, "AIへの依頼に失敗しました") });
    }
  };

  return (
    <div className="flex flex-col gap-2 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs" style={{ color: "var(--muted)" }}>
          演出を足す・直すお願いを、文章で書いてください。AIには、この文章・今の編集の中身(字幕・文字・画像・枠やカード・効果音)・手本の動画を渡します
        </p>
        {canUndo ? (
          <button type="button" className="editor-toolbar-btn" onClick={onUndo}>
            AIの直しを1つ戻す{undoCount > 1 ? `(あと${undoCount}回戻せます)` : ""}
          </button>
        ) : null}
      </div>
      <textarea
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        rows={2}
        placeholder="例: 2つ目の場面に「ここ重要!」って大きく出して / 3つ目の画面に出す文字をもっと大きく赤に / 冒頭の見出しをもっと煽って / 効果音を半分に減らして"
        className="w-full rounded-lg p-2 text-sm"
        style={{ border: "1.5px solid var(--border-strong)", background: "var(--background-elevated-2)" }}
      />
      <div className="flex flex-wrap items-center gap-3">
        {selectedClip ? (
          <label className="flex items-center gap-1.5 text-xs" style={{ color: "var(--muted)" }}>
            <input type="checkbox" checked={aboutSelected} onChange={(e) => setAboutSelected(e.target.checked)} />
            選択中の場面{selectedClip.id + 1}({selectedClip.label})についての依頼として送る
          </label>
        ) : null}
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!instruction.trim() || state.status === "processing"}
          className="btn-primary px-4 py-1.5 text-sm"
        >
          {state.status === "processing" ? "AIが修正中..." : "頼む"}
        </button>
      </div>

      <WaitTime task="revise-edit" units={1} active={state.status === "processing"} failed={state.status === "error"} />

      {state.status === "error" ? <p className="badge-pill danger w-fit">{state.message}</p> : null}

      {state.status === "done" ? (
        <div className="flex flex-col gap-2 rounded-lg p-3" style={{ border: "1px solid var(--border)" }}>
          <p className="text-xs font-semibold">AIの修正案</p>
          {sent
            ? (() => {
                const lines = describeRevision(countRevision(sent, state.state));
                return (
                  <div className="text-xs" style={{ borderLeft: "3px solid var(--accent)", paddingLeft: 8 }}>
                    <p className="font-semibold">実際に変わる物(頼んでいない所が変わっていないか確かめてください)</p>
                    {lines.length > 0 ? lines.map((line) => <p key={line}>・{line}</p>) : <p>・変わる物はありません</p>}
                  </div>
                );
              })()
            : null}
          <ul className="flex list-disc flex-col gap-0.5 pl-5 text-xs" style={{ color: "var(--muted)" }}>
            {state.changes.length > 0 ? state.changes.map((change, i) => <li key={i}>{change}</li>) : <li>(変更点の説明なし)</li>}
          </ul>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-primary px-4 py-1.5 text-sm"
              onClick={() => {
                onApply(state);
                setState({ status: "idle" });
                setInstruction("");
              }}
            >
              反映する
            </button>
            <button type="button" className="btn-outline px-4 py-1.5 text-sm" onClick={() => setState({ status: "idle" })}>
              やめる
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};
