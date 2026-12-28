/**
 * 手順2の見極め用(2026-12-28): Whisper の書き起こし2種を Claude に渡し、誤字だけを直してもらう(回1の「誤字直し」の部分だけ)。
 * 使い方: npx vite-node --config vitest.config.ts scripts/local/probe-round1-fix.ts -- <id> [A] [B]
 * 出力: data/local-gen/rounds/<id>/probe_fix.answer.json
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { runRound } from "@/lib/local/claudeCall";

const [id, first = "A", second = "B"] = process.argv.slice(2).filter((arg) => arg !== "--");
const root = process.cwd();
type Seg = { start: number; end: number; text: string; words: { start: number; end: number; word: string }[] };
const load = async (setting: string) => JSON.parse(await readFile(path.join(root, `data/local-gen/transcripts/${id}_${setting}.json`), "utf8")).segments as Seg[];
const a = await load(first);
const b = await load(second);
const other = (seg: Seg, i: number) => {
  const end = a[i + 1]?.start ?? 1e9;
  return b.flatMap((s) => s.words).filter((w) => seg.start <= (w.start + w.end) / 2 && (w.start + w.end) / 2 < end).map((w) => w.word).join("");
};
const lines = a.map((seg, i) => `${i + 1}. 聞き取り1「${seg.text}」 / 聞き取り2「${other(seg, i)}」`).join("\n");
const prompt = `歯科医院のショート動画の、話し言葉の書き起こしです。同じ音声を2通りの設定で機械が聞き取りました。
機械の聞き取りには、同じ音の別の言葉(例: 矯正→強制、開咬→開口)や、聞き違いが混ざります。
番号ごとに、話した言葉として正しい文を書いてください。
- 話し言葉のまま(「ね」「ちょっと」などのつなぎ言葉も消さない)。言い換え・要約はしない
- 直すのは、聞き違い・同じ音の別の言葉・字の誤りだけ。歯科の言葉は正しい書き方にする
- 2つの聞き取りが食い違う所は、文の意味が通る方にする
- 自信が無い所は sure を false にし、note に何が分からないかを書く

${lines}`;
const schema = z.object({
  lines: z.array(z.object({ index: z.number().int(), text: z.string(), sure: z.boolean(), note: z.string() })),
});
const result = await runRound({
  name: "probe_fix",
  prompt,
  schema,
  workDir: path.join(root, "data/local-gen/rounds", id),
  check: (answer) => {
    const problems: string[] = [];
    const seen = new Set(answer.lines.map((line) => line.index));
    for (let i = 1; i <= a.length; i++) if (!seen.has(i)) problems.push(`番号 ${i} の答えがありません`);
    if (answer.lines.length !== a.length) problems.push(`答えの数が ${answer.lines.length} です(${a.length} 必要)`);
    return problems;
  },
});
console.log(JSON.stringify({ id, tries: result.tries, seconds: result.seconds, costUsd: result.costUsd, needsHuman: result.needsHuman, fromSaved: result.fromSaved }));
