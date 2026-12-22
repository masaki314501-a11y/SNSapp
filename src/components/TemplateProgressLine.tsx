"use client";

import { useEffect, useState } from "react";
import type { TemplateProgressView } from "@/lib/editSteps/templateProgress";

/** 秒を「3分20秒」の形に。 */
const minutes = (seconds: number) => (seconds >= 60 ? `${Math.floor(seconds / 60)}分${String(seconds % 60).padStart(2, "0")}秒` : `${seconds}秒`);

/**
 * 型づくりの今の段階と、あとどれくらいか(2026-12-22 内藤さん「型作り直しで型として保存が、後どんくらいかわかりにくい」)。
 * サーバー(/api/template-progress)に2秒ごとに聞く。型づくりが走っていない間は何も出さない。
 */
export const TemplateProgressLine: React.FC<{ referencePath: string | null | undefined }> = ({ referencePath }) => {
  const [view, setView] = useState<TemplateProgressView | null>(null);
  useEffect(() => {
    if (!referencePath) return;
    let stopped = false;
    const ask = async () => {
      const next = (await fetch(`/api/template-progress?ref=${encodeURIComponent(referencePath)}`)
        .then((response) => response.json())
        .catch(() => null)) as TemplateProgressView | null;
      if (!stopped) setView(next);
    };
    void ask();
    const timer = window.setInterval(() => void ask(), 2000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [referencePath]);
  if (!referencePath || !view?.running) return null;
  const remaining =
    view.remainingSeconds === null
      ? null
      : view.remainingSeconds > 0
        ? `あと約${minutes(view.remainingSeconds)}`
        : "目安の時間を過ぎています(もう少しかかります)";
  return (
    <span style={{ display: "block", fontSize: "0.8rem", lineHeight: 1.5 }} role="status">
      <strong>
        {view.step}/{view.steps} {view.stage}
      </strong>
      {view.detail ? `・${view.detail}` : ""}
      {remaining ? (
        <span style={{ display: "block" }}>
          {remaining}
          {view.estimateSeconds !== null
            ? `(目安 ${minutes(view.estimateSeconds)}。${view.estimateFrom === "history" ? "前の型づくりにかかった時間の真ん中の値" : "まだ記録が無いので決めた値"})`
            : ""}
        </span>
      ) : null}
    </span>
  );
};
