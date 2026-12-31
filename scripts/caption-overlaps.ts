/**
 * プロジェクトのふつうのテロップが、画面の物(題・枠・番号・絵・名前の文字)と重なる場面を一覧にする(2026-12-31)。
 * 字幕の占める所は工程の確かめと同じ見積もり(captionArea)。縮める倍率(captionFitScale)も入れる。
 * 使い方: npx vite-node --config vitest.config.ts scripts/caption-overlaps.ts -- <プロジェクト.json>
 */
import { readFileSync } from "node:fs";
import { captionArea } from "../src/lib/editSteps/captionClear";
import { estimateOverlayBox, type BoxPercent } from "../remotion/shared/textWrap";
import type { ProjectSegment } from "../src/lib/videoProject";

const file = process.argv.slice(2).filter((arg) => arg !== "--")[0];
let raw: unknown = JSON.parse(readFileSync(file, "utf8"));
while (typeof raw === "string") raw = JSON.parse(raw);
const p = raw as any;
const end = (p.segments as ProjectSegment[]).reduce((sum, s) => sum + s.durationInSeconds, 0);
const box = (o: { xPercent: number; yPercent: number; widthPercent: number; heightPercent?: number }): BoxPercent => {
  const h = o.heightPercent ?? (o.widthPercent * 1080) / 1920;
  return { left: o.xPercent - o.widthPercent / 2, right: o.xPercent + o.widthPercent / 2, top: o.yPercent - h / 2, bottom: o.yPercent + h / 2 };
};
const span = (o: { startOffsetSeconds?: number; durationInSeconds?: number }) => ({ from: o.startOffsetSeconds ?? 0, to: o.durationInSeconds !== undefined ? (o.startOffsetSeconds ?? 0) + o.durationInSeconds : end });
const things = [
  ...p.globalOverlays.map((o: any, i: number) => ({ name: `文字${i + 1}「${o.text}」`, box: estimateOverlayBox(o), ...span(o) })),
  ...p.globalShapes.map((o: any, i: number) => ({ name: `枠${i + 1}(${o.kind})`, box: box(o), ...span(o) })),
  ...p.globalImages.map((o: any, i: number) => ({ name: `絵${i + 1}`, box: box(o), ...span(o) })),
];
const area = (a: BoxPercent, b: BoxPercent) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
let at = 0;
for (const [i, s] of (p.segments as ProjectSegment[]).entries()) {
  const from = at;
  at += s.durationInSeconds;
  if (!s.caption?.trim() || s.captionHidden || s.captionEmphasis) continue;
  const fit = s.captionFitScale ?? 1;
  const layout = { ...(p.captionLayout ?? {}), sizeScale: (p.captionLayout?.sizeScale ?? 1) * fit };
  const c = captionArea(s, { yPercent: p.captionYPercent, layout, fontSize: s.clipFontSize ?? p.fontSize, captionStyle: s.clipCaptionStyle ?? p.captionStyle });
  if (!c) continue;
  const hits = things.filter((t) => t.from < at && t.to > from && area(c, t.box) > 0.6).map((t) => `${t.name}(${area(c, t.box).toFixed(1)})`);
  if (hits.length) console.log(`${i + 1}\t${from.toFixed(2)}〜${at.toFixed(2)}秒\t「${s.caption}」\t縦${c.top.toFixed(1)}〜${c.bottom.toFixed(1)}%・横${c.left.toFixed(1)}〜${c.right.toFixed(1)}%\t${hits.join("・")}`);
}
