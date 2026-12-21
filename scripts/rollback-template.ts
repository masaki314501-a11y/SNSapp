/**
 * 育てた型を1つ前へ戻す(2026-12-21 型を育てる形。悪くなった時に使う)。戻したことも履歴に残る。
 * 使い方: npx vite-node --config vitest.config.ts scripts/rollback-template.ts -- <手本のパス(例 videos/xxx.mp4)>
 * 履歴を見るだけの時は、2つ目に --list を付ける。
 */
import { readGrownHistory, rollbackGrownTemplate } from "@/lib/exactCopy/grownTemplate";
import { referenceIdOf } from "@/lib/exactCopy/extract";

const args = process.argv.slice(2).filter((a) => a !== "--");
const id = referenceIdOf(args[0] ?? "");
(async () => {
  if (args[1] === "--list") {
    for (const entry of await readGrownHistory(id)) console.log(`${entry.at} ${entry.hash} 残った違い${entry.differences?.length ?? "-"} ${entry.source}`);
    return;
  }
  const back = await rollbackGrownTemplate(id);
  console.log(back ? `戻しました: ${back.source}` : "戻せる前の型がありません");
})();
