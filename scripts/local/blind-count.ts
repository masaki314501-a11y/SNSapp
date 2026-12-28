/**
 * 大事な言葉の誤りを、版を伏せて数える(2026-12-28 決め5)。
 * - 直しに使ったのとは別の新しいセッション(claude -p を新しく起動。会話は残さない)で数える
 * - ローカル版(回1の lines)と Gemini 版(プロジェクトの speechText)を、時刻で同じ行にそろえ、X・Y のどちらにするかは素材ごとに決めた並びで入れ替える(答え合わせの表は別のファイル)
 * - 文字だけで数える(音は聞いていない)
 * 使い方: npx vite-node --config vitest.config.ts scripts/local/blind-count.ts -- <id> [...]
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { runRound } from "@/lib/local/claudeCall";

const root = process.cwd();
const read = async (file: string) => JSON.parse(await readFile(path.join(root, file), "utf8"));

const schema = z.object({
  X: z.array(z.object({ row: z.number().int(), word: z.string(), kind: z.enum(["抜けた", "別の言葉になった", "言っていないのに入った"]), note: z.string() })),
  Y: z.array(z.object({ row: z.number().int(), word: z.string(), kind: z.enum(["抜けた", "別の言葉になった", "言っていないのに入った"]), note: z.string() })),
  undecided: z.array(z.object({ row: z.number().int(), note: z.string() })),
});

for (const id of process.argv.slice(2).filter((a) => a !== "--")) {
  const item = (await read("data/local-gen/baseline.json")).items.find((i: { id: string }) => i.id === id);
  const A = (await read(`data/local-gen/transcripts/${id}_A.json`)).segments as { start: number }[];
  const local = (await read(`data/local-gen/rounds/${id}/round1_words.answer.json`)).lines as { index: number; text: string }[];
  const gemini = (await read(item.project)).segments as { startFromSeconds: number; durationInSeconds: number; speechText?: string }[];
  const rows = A.map((seg, i) => {
    const end = A[i + 1]?.start ?? Number.POSITIVE_INFINITY;
    const g = gemini.filter((s) => seg.start <= s.startFromSeconds + s.durationInSeconds / 2 && s.startFromSeconds + s.durationInSeconds / 2 < end).map((s) => s.speechText ?? "").join(" ");
    return { local: local.find((l) => l.index === i + 1)?.text ?? "", gemini: g };
  });
  // X・Y の入れ替え: 素材ごとに決めた並び(ranking: X=ローカル、ng: X=Gemini、word: X=ローカル、celeb: X=Gemini)
  const localIsX = ({ ranking: true, ng: false, word: true, celeb: false } as Record<string, boolean>)[id] ?? true;
  const table = rows.map((r, i) => `${i + 1}. X「${localIsX ? r.local : r.gemini}」 / Y「${localIsX ? r.gemini : r.local}」`).join("\n");
  const prompt = `歯科医院のショート動画の話し言葉を、2つの方法(X と Y)で書き起こした物です。同じ時間の所を同じ行に並べています(行の区切りは目安で、言葉が隣の行にずれていることがあります)。
音は付いていません。文字と話の流れだけで判断してください。

大事な言葉(題・症状や項目の名前・歯科の言葉・順位などの数)について、X と Y それぞれの誤りを数えてください。
- 抜けた: 話しているはずの大事な言葉が無い
- 別の言葉になった: 大事な言葉が、別の言葉・誤った字になっている
- 言っていないのに入った: 話していないはずの大事な言葉が入っている
ふつうの言葉(つなぎ言葉・語尾・言い回しの違い)は数えません。行のずれで隣の行にある物は、抜けとしません。
どちらが正しいか文字だけでは決められない所は、X・Y に入れず undecided に書いてください。

${table}`;
  const result = await runRound({ name: "blind_count", prompt, schema, workDir: path.join(root, "data/local-gen/blind", id) });
  await writeFile(path.join(root, "data/local-gen/blind", id, "key.json"), JSON.stringify({ X: localIsX ? "ローカル" : "Gemini", Y: localIsX ? "Gemini" : "ローカル" }, null, 1));
  const a = result.answer!;
  const count = (list: z.infer<typeof schema>["X"]) => ({ 合計: list.length, 抜けた: list.filter((e) => e.kind === "抜けた").length, 別の言葉: list.filter((e) => e.kind === "別の言葉になった").length, 入った: list.filter((e) => e.kind === "言っていないのに入った").length });
  const localErrors = localIsX ? a.X : a.Y;
  const geminiErrors = localIsX ? a.Y : a.X;
  console.log(JSON.stringify({ id, seconds: result.seconds, ローカル: count(localErrors), Gemini: count(geminiErrors), 決められない: a.undecided.length }));
}
