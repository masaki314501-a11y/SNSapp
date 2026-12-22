/**
 * 保存してある手本の型を、全部一から作り直す(2026-12-22 内藤さん「22時から全部の型作り直して」→「一から測り直す」)。
 * 手本ごとに、今の型(育てた型)と保存した測りの型を使わずに手本から測り直し、再現テストまでやって、今の型にする
 * (前の型は grown-templates/<手本>/history.json に残る)。人が型のプレビュー画面で直した型は消さない。
 * 1本ずつ順に作る。再現テストで違いが残った手本は、型を保存したうえで「違いが残った」と出す(承知の印は付けない)。
 * 型づくりの時間の内訳は data/reference-templates/template-timing/ に1本ずつ残る(templateTiming.ts)。
 *
 * 使い方:
 *   REFERENCE_REMEASURE=1 REFERENCE_FROM_SCRATCH=1 node --env-file=.env.local node_modules/.bin/vite-node --config vitest.config.ts \
 *     scripts/rebuild-templates.ts -- <手本のID> [<手本のID> …]
 * 手本のIDは public/videos/<ID>.mp4(.mov)の名前。
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { findReferenceTemplate } from "@/lib/editSteps/templateStore";
import { ReproMismatchError, remainingDifferences } from "@/lib/exactCopy/reproGate";

const main = async () => {
  if (process.env.REFERENCE_REMEASURE !== "1" || process.env.REFERENCE_FROM_SCRATCH !== "1")
    throw new Error("一から作り直す時は REFERENCE_REMEASURE=1 と REFERENCE_FROM_SCRATCH=1 を付けてください");
  const ids = process.argv.slice(2).filter((arg) => arg !== "--");
  const results: string[] = [];
  for (const id of ids) {
    const ext = [".mp4", ".mov"].find((e) => existsSync(path.join(process.cwd(), "public", "videos", `${id}${e}`)));
    if (!ext) {
      results.push(`${id}: 手本の動画が public/videos に無い`);
      continue;
    }
    const absolutePath = path.join(process.cwd(), "public", "videos", `${id}${ext}`);
    const started = Date.now();
    console.info(`[作り直し] ${id} 開始 ${new Date().toLocaleTimeString("ja-JP")}`);
    let line: string;
    try {
      const template = await findReferenceTemplate(
        [{ absolutePath, mimeType: ext === ".mov" ? "video/quicktime" : "video/mp4", kind: "video" }],
        [`videos/${id}${ext}`],
        { fresh: true }
      );
      line = template ? `型ができた(${template.kind}・再現テストの違い0、または承知の印あり)` : "型を作れなかった";
    } catch (error) {
      line =
        error instanceof ReproMismatchError
          ? `型を保存した。再現テストの違いが${remainingDifferences(error.result).length}つ残った(${remainingDifferences(error.result).join("・")})`
          : `失敗: ${error instanceof Error ? error.message : String(error)}`;
    }
    const seconds = Math.round((Date.now() - started) / 1000);
    results.push(`${id}: ${line}(${seconds}秒)`);
    console.info(`[作り直し] ${id} 終わり ${seconds}秒: ${line}`);
  }
  console.info(`[作り直し] まとめ\n${results.join("\n")}`);
};

void main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  }
);
