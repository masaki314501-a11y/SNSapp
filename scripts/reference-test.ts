/**
 * 手本の再現テストだけを動かす(画面やカット動画を使わない。2026-12-14)。型が無ければ先に手本から測る。
 * 使い方: node --env-file=.env.local node_modules/.bin/vite-node --config vitest.config.ts scripts/reference-test.ts -- videos/<手本のファイル名>
 * 結果は docs/reference-test-log.md・docs/generation-log.md に足され、見比べる絵は data/reference-templates/tests/ に残る。
 */
import { resolveStyleReference } from "@/lib/styleReference";
import { extractReferenceTemplate, referenceIdOf } from "@/lib/exactCopy/extract";
import { passReproduction, reproNoteOf } from "@/lib/exactCopy/reproGate";
import { usageBetween } from "@/lib/exactCopy/reproUsage";

const referencePath = process.argv.slice(-1)[0];
const file = await resolveStyleReference(referencePath);
if (!file) throw new Error(`手本がありません: ${referencePath}`);
const start = new Date();
const template = await extractReferenceTemplate([file], [referencePath]);
if (!template) throw new Error("手本の型を読み取れませんでした");
const measured = new Date();
const making = await usageBetween(start, measured);
console.log(`型: ${Math.round((measured.getTime() - start.getTime()) / 1000)}秒・Gemini ${making.calls}回・約${making.yen}円`);
try {
  await passReproduction(template, file, referencePath);
  console.log(reproNoteOf(referencePath));
} catch (error) {
  console.log(error instanceof Error ? error.message : error);
}
const test = await usageBetween(measured, new Date(), { tag: `再現テスト_${referenceIdOf(referencePath)}` });
console.log(`再現テスト: ${Math.round((Date.now() - measured.getTime()) / 1000)}秒・Gemini ${test.calls}回・約${test.yen}円`);
process.exit(0);
