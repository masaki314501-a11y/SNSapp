/**
 * 型づくりの時間の内訳を測る(2026-12-22 MASAKIさん「型を作るのに時間がかかりすぎる。まずどこに何分かかるかを測って記録する」)。
 * 手本の動画を新しい名前で写して「初めての手本」として型を作り、段階ごとの時間を src/lib/exactCopy/templateTiming.ts で数える。
 * 保存した型・再現テストの結果・Geminiの使用量の記録は、SNS_REFERENCE_STORE_DIR の別の置き場に書く(本物の置き場と混ぜない)。
 * 切り出した効果音は public/audio/exact-sfx/<測る用のID>/ にできるので、見終わったら消す。
 *
 * 使い方:
 *   SNS_REFERENCE_STORE_DIR=<置き場> node --env-file=.env.local node_modules/.bin/vite-node --config vitest.config.ts \
 *     scripts/measure-template-timing.ts -- <手本の動画> <測る用のID>
 */
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { findReferenceTemplate } from "@/lib/editSteps/templateStore";
import { remainingDifferences } from "@/lib/exactCopy/reproGate";
import { ReproMismatchError } from "@/lib/exactCopy/reproGate";

const main = async () => {
  const args = process.argv.slice(2).filter((arg) => arg !== "--");
  const [source, id] = args;
  const store = process.env.SNS_REFERENCE_STORE_DIR;
  if (!source || !id || !store) throw new Error("使い方: SNS_REFERENCE_STORE_DIR=<置き場> … measure-template-timing.ts -- <手本の動画> <測る用のID>");
  const videos = path.join(store, "videos");
  await mkdir(videos, { recursive: true });
  const absolutePath = path.join(videos, `${id}.mp4`);
  await copyFile(source, absolutePath);
  const started = Date.now();
  try {
    const template = await findReferenceTemplate([{ absolutePath, mimeType: "video/mp4", kind: "video" }], [`videos/${id}.mp4`]);
    console.info(`[測る] 型ができました(${template ? template.kind : "なし"})`);
  } catch (error) {
    if (error instanceof ReproMismatchError) console.info(`[測る] 再現テストで違いが残って止まりました: ${remainingDifferences(error.result).join("・")}`);
    else throw error;
  } finally {
    console.info(`[測る] 合わせて${Math.round((Date.now() - started) / 1000)}秒`);
  }
};

void main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  }
);
