/**
 * 作ったプロジェクトの写しで、ふつうのテロップの高さだけを計算し直す(2026-12-31 MASAKIさん)。
 * 書き起こし・題・強調・効果音・行分け・カット・物の位置は変えない。変えるのは captionYPercent と、
 * 字幕の置き方の「下の端・真ん中の固定」(bottomPercent・centerPercent)を外すことだけ。
 * 顎先は工程4と同じ計算(chinCaptionY: 顔の範囲の下の端を拡大の後の画面に移し、4%下)。
 *
 * 使い方: npx vite-node --config vitest.config.ts scripts/recompute-caption-height.ts -- <元のプロジェクト.json> <書き出す写し.json>
 * (元の .json は書き換えない。ブラウザーの localStorage から取り出した、文字列で包まれた形でもよい)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { chinCaptionY, topAnchoredLayout } from "../src/lib/editSteps/logic";
import type { CaptionFontSize, CaptionLayout, CaptionStyle } from "../remotion/shared/schema";

const [from, to] = process.argv.slice(2).filter((arg) => arg !== "--");
if (!from || !to || from === to) throw new Error("使い方: <元のプロジェクト.json> <書き出す写し.json>(別のファイル)");
let project: unknown = JSON.parse(readFileSync(from, "utf8"));
while (typeof project === "string") project = JSON.parse(project);
const p = project as {
  segments: { faceBox?: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number } }[];
  framing: { scale: number; focusXPercent: number; focusYPercent: number } | null;
  captionYPercent?: number;
  captionLayout?: CaptionLayout | null;
  captionStyle: CaptionStyle;
  fontSize: CaptionFontSize;
};
const face = p.segments.find((segment) => segment.faceBox)?.faceBox;
if (!face) throw new Error("顔の範囲(faceBox)が無いので、顎先を出せません");
const y = chinCaptionY(face, p.framing, { style: p.captionStyle, fontSize: p.fontSize, sizeScale: p.captionLayout?.sizeScale });
if (y === null) throw new Error("顎の下にテロップが収まらないので、決めでは型の高さのままです(写しは作りません)");
const before = { captionYPercent: p.captionYPercent, captionLayout: p.captionLayout };
const next = { ...p, captionYPercent: y, captionLayout: p.captionLayout ? topAnchoredLayout(p.captionLayout) : p.captionLayout };
writeFileSync(to, JSON.stringify(next));
const rawChin = face.yPercent + face.heightPercent / 2;
const chin = p.framing ? p.framing.focusYPercent + (rawChin - p.framing.focusYPercent) * p.framing.scale : rawChin;
console.log(JSON.stringify({ face, framing: p.framing, chinPercent: Math.round(chin * 100) / 100, before, after: { captionYPercent: next.captionYPercent, captionLayout: next.captionLayout } }, null, 1));
