/**
 * 大事な言葉の誤りを、版を伏せて数える(2026-12-28 決め5)。
 * - 直しに使ったのとは別の新しいセッション(claude -p を新しく起動。会話は残さない)で数える
 * - ローカル版(回1の lines)と Gemini 版(プロジェクトの speechText)を、時刻で同じ行にそろえ、X・Y のどちらにするかは素材ごとに決めた並びで入れ替える(答え合わせの表は別のファイル)
 * - 文字だけで数える(音は聞いていない)
 * - 数えるのは大事な言葉だけ(全部の誤りではない)。同じ読みの違いは3つに分ける(2026-12-29 決め1):
 *   意味が同じ表記の違い(時/とき。誤りに数えない)・意味が変わる同じ読み(矯正→強制。別の言葉になった に数える)・固有名の表記の違い(別に数える)
 * - ローカル版の誤りに印(回1の自信が無い言葉・固有名の確認の印)が付いていたかは、数えた後にプログラムで照らす(数える側には印を見せない)
 * 使い方: npx vite-node --config vitest.config.ts scripts/local/blind-count.ts -- <id> [...]
 */
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { runRound } from "@/lib/local/claudeCall";
import { stripPeriods } from "@/lib/local/round1";

const root = process.cwd();
const read = async (file: string) => JSON.parse(await readFile(path.join(root, file), "utf8"));

const KINDS = ["抜けた", "別の言葉になった", "言っていないのに入った", "固有名の表記の違い", "意味が同じ表記の違い"] as const;
const errorList = z.array(z.object({ row: z.number().int(), word: z.string(), kind: z.enum(KINDS), note: z.string() }));
const schema = z.object({
  X: errorList,
  Y: errorList,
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
- 固有名の表記の違い: 人名・グループ名・曲名・商品名などの固有名が、正式な表記と違う(かなと漢字・句点の有無も含む)
- 意味が同じ表記の違い: 固有名ではない言葉で、読みも意味も同じで、表記だけが違う(時/とき など)。これは誤りではないが、見つけたら書く
読みが同じでも意味が変わる物(矯正→強制 など)は「別の言葉になった」です。
ふつうの言葉(つなぎ言葉・語尾・言い回しの違い)は数えません。行のずれで隣の行にある物は、抜けとしません。
どちらが正しいか文字だけでは決められない所は、X・Y に入れず undecided に書いてください。

${table}`;
  const result = await runRound({ name: "blind_count", prompt, schema, workDir: path.join(root, "data/local-gen/blind", id) });
  await writeFile(path.join(root, "data/local-gen/blind", id, "key.json"), JSON.stringify({ X: localIsX ? "ローカル" : "Gemini", Y: localIsX ? "Gemini" : "ローカル" }, null, 1));
  const a = result.answer!;
  type Err = z.infer<typeof errorList>[number];
  const counted = (list: Err[]) => list.filter((e) => e.kind !== "意味が同じ表記の違い");
  const count = (list: Err[]) => ({
    誤り: counted(list).length,
    抜けた: list.filter((e) => e.kind === "抜けた").length,
    別の言葉: list.filter((e) => e.kind === "別の言葉になった").length,
    入った: list.filter((e) => e.kind === "言っていないのに入った").length,
    固有名の表記: list.filter((e) => e.kind === "固有名の表記の違い").length,
    意味が同じ表記_数えない: list.filter((e) => e.kind === "意味が同じ表記の違い").length,
  });
  const localErrors = localIsX ? a.X : a.Y;
  const geminiErrors = localIsX ? a.Y : a.X;
  // ローカルの誤りに印が付いていたか: その行と前後1行の、自信が無い言葉・固有名の確認の印が、誤りの言葉と重なるか、
  // 数える側が書いた説明(ローカルがどう書いたか)の中にあるか(数える側は正しい言葉を word に書くので、間違った所に付いた印は説明の方に出る)
  const marks = await read(`data/local-gen/rounds/${id}/round1_marks.json`);
  // 人の確認の印(後から人が付けた物。data/local-gen/rounds/<id>/human_marks.json)も印として数える
  const humanFile = path.join(root, `data/local-gen/rounds/${id}/human_marks.json`);
  const human = existsSync(humanFile) ? (await read(`data/local-gen/rounds/${id}/human_marks.json`)).marks : [];
  const markWords: { line: number; word: string }[] = [...marks.unsure, ...marks.names, ...human];
  const marked = (e: Err) => markWords.some((m) => Math.abs(m.line - e.row) <= 1 && (stripPeriods(e.word).includes(stripPeriods(m.word)) || stripPeriods(m.word).includes(stripPeriods(e.word)) || stripPeriods(e.note).includes(stripPeriods(m.word))));
  const localDetail = counted(localErrors).map((e) => ({ ...e, 印: marked(e) }));
  const unmarked = localDetail.filter((e) => !e.印);
  const summary = {
    id,
    seconds: result.seconds,
    ローカル: count(localErrors),
    Gemini: count(geminiErrors),
    決められない: a.undecided.length,
    印の無い意味が変わる誤り: unmarked.filter((e) => e.kind === "別の言葉になった").length,
    印の無い固有名の表記違い: unmarked.filter((e) => e.kind === "固有名の表記の違い").length,
    印の無い入った: unmarked.filter((e) => e.kind === "言っていないのに入った").length,
    印の無い抜けた: unmarked.filter((e) => e.kind === "抜けた").length,
    ローカルの誤り: localDetail.map((e) => `${e.row}「${e.word}」${e.kind}${e.印 ? "(印あり)" : "(印なし)"}`),
  };
  await writeFile(path.join(root, "data/local-gen/blind", id, "summary.json"), JSON.stringify(summary, null, 1));
  console.log(JSON.stringify(summary));
}
