import type { StyleReferenceFile } from "./ai";
import type { ReferenceTemplate } from "./template";
import { extractReferenceTemplate, referenceFingerprint, referenceIdOf } from "@/lib/exactCopy/extract";
import { addReproNote, adoptResult, gateOf, remainingDifferences, testReproduction } from "@/lib/exactCopy/reproGate";
import { mergeMeasured, overlayEdits, readGrownHistory, readGrownTemplate, saveGrownTemplate, templateKeysOfDifferences, type GrownEntry } from "@/lib/exactCopy/grownTemplate";
import { hashOf } from "@/lib/exactCopy/reproTest";
import { openTemplateIssues } from "@/lib/exactCopy/templateIssues";
import { readEditedTemplate } from "@/lib/exactCopy/editedTemplate";
import { noTemplate } from "@/lib/exactCopy/experimentSwitch";
import { finishTemplateProgress, setTemplateStage, startTemplateProgress } from "./templateProgress";
import { timed, traceTemplateTiming } from "@/lib/exactCopy/templateTiming";
import { isLocalMode } from "@/lib/local/localMode";

export { referenceIdOf };

/**
 * 選んだ見た目の手本の型。手本から自動で読み取る(src/lib/exactCopy/extract.ts。同じ手本なら2回目からは覚えた物)。
 * 手本が無い・読み取れない時は null(今まで通り、AIが手本を見て決める)。
 * 以前は手本ごとに人が測って書いた型(data/reference-templates)を使っていたが、それではお客様が添付した
 * 新しい手本に使えないため、自動で読み取る形にした(2026-11)。
 * 2026-11-26: 型は、手本の画面から測る作り方(手本の画面から測る・手本と照らして直して凍結した完成型があればそれ)で先に作り、
 * その型で工程を進める。2026-11-30: 凍結した型・前の回に覚えた型は使わず、工程1のたびに手本から測り直す。
 * 以前の読み取り方では、ミニタイトルの位置・書体・色、テロップの書体・色、効果音が手本と違っていた。
 */
const findReferenceTemplateNow = async (
  references: StyleReferenceFile[],
  referencePaths: string[],
  options: { fresh?: boolean; /** 人が直した型があればそれを使う(省くと使う)。プレビュー画面は、直す前の型も見るので false。 */ edits?: boolean } = {}
): Promise<ReferenceTemplate | null> => {
  if (references.length === 0 || referencePaths.length === 0) return null;
  // 2026-12-04 実験「型を作らないver」: 印があれば型を使わない(今まで通りAIが手本を見て決める)
  if (noTemplate()) return null;
  const file = references[0];
  const referencePath = referencePaths[0];
  const id = referenceIdOf(referencePath);
  // ローカルだけの生成で型もローカルで作る時(LOCAL_GEN=1・LOCAL_TEMPLATE=1。2026-12-29 手順8)は、Gemini で作って育てた型・手で直した型を読まず、
  // 上書きもしないよう、保存の名前の頭に local_ を付ける
  const storeId = isLocalMode() && process.env.LOCAL_TEMPLATE === "1" ? `local_${id}` : id;
  // 2026-12-21 MASAKIさんの決め「作った型を土台に、どんどん改良していく」(grownTemplate.ts):
  // 今の型(育てた型)があれば、作り方の版が変わってもそれを土台にする。測り直す時(REFERENCE_REMEASURE=1)は、違いの残る項目だけ入れ替えて試す
  const fingerprint = await timed("保存した型を確かめる", () => referenceFingerprint(file));
  // 2026-12-22 内藤さん「全部の型作り直して」(一から測り直す): REFERENCE_FROM_SCRATCH=1 なら今の型を土台にしない。
  // 新しく測った型を、再現テストの後に今の型にする(前の型は履歴に残る)。保存した測りの型も読まないよう REFERENCE_REMEASURE=1 と一緒に使う
  let grown: GrownEntry | null = process.env.REFERENCE_FROM_SCRATCH === "1" ? null : await timed("保存した型を確かめる", () => readGrownTemplate(storeId, fingerprint));
  let base: ReferenceTemplate | null = grown?.template ?? null;
  if (!grown || process.env.REFERENCE_REMEASURE === "1") {
    setTemplateStage(id, "measure");
    const measured = await timed("測る", () => extractReferenceTemplate(references, referencePaths, options));
    if (!measured) return null;
    if (!grown) base = measured;
    else {
      const keys = templateKeysOfDifferences(grown.differences ?? []);
      if (keys.length > 0) {
        const merged = mergeMeasured(grown.template, measured, keys);
        setTemplateStage(id, "test", "測り直した所を入れ替えて試しています");
        const tried = await timed("再現テスト(測り直した所を入れ替えた型)", () => testReproduction(merged, file, referencePath));
        const left = tried.result ? remainingDifferences(tried.result) : null;
        if (tried.result && left && left.length < (grown.differences?.length ?? Infinity)) {
          await adoptResult(storeId, tried.result.template, tried.result, tried.accepted);
          grown = await saveGrownTemplate(storeId, { template: tried.result.template, fingerprint, differences: left, source: `測り直した型から ${keys.join("・")} だけを入れ替えた(違い ${grown.differences?.length} → ${left.length})` });
          base = grown.template;
        } else addReproNote(referencePath, `測り直した型から${keys.join("・")}を入れ替えても違いが減らなかった(${grown.differences?.length} → ${left?.length ?? "テストなし"})ので、今の型のままにしました`);
      }
    }
  }
  if (!base) return null;
  // 2026-12-14 ピースさん・MASAKIさん: 型を作った後、本番の生成に入る前に、必ず手本の再現テストを通す(合わなければ ReproMismatchError で止まる)
  setTemplateStage(id, "test");
  let outcome = await timed("再現テスト", () => testReproduction(base, file, referencePath));
  if (outcome.result) {
    // 再現テストは、型の違いの所だけを直す。直した型は、残った違いが増えていなければ次の土台にする(前の型は履歴に残る)
    const left = remainingDifferences(outcome.result);
    const fixed = outcome.result.template;
    const better = !grown || (hashOf(fixed) !== grown.hash && left.length <= (grown.differences?.length ?? Infinity));
    if (better) {
      await adoptResult(storeId, fixed, outcome.result, outcome.accepted);
      grown = await saveGrownTemplate(storeId, { template: fixed, fingerprint, differences: left, source: grown ? "再現テストで違いの所を直した" : "最初に測った型(再現テストで違いの所を直した後)" });
      setTemplateStage(id, "retest");
      outcome = await timed("再現テスト(直した型をもう一度)", () => testReproduction(grown!.template, file, referencePath));
    }
  }
  const passed = gateOf(outcome, base, referencePath);
  if (!passed || options.edits === false) return passed;
  // 2026-12-17: この型に、人が見つけた直っていない悪い所があれば、工程の説明に出す(悪い所リスト。templateIssues.ts)
  const issues = await openTemplateIssues(referenceIdOf(referencePaths[0])).catch(() => []);
  if (issues.length > 0)
    addReproNote(referencePaths[0], `この型には、直っていない悪い所が${issues.length}件あります(${issues.slice(0, 3).map((issue) => issue.text.replace(/。/g, "、")).join(" / ")}${issues.length > 3 ? " ほか" : ""})`);
  // 2026-12-16 内藤さん「ユーザーが求める型のほうがいい」: 型のプレビュー画面で人が直して保存した型があれば、そちらを使う
  const edited = await readEditedTemplate(storeId);
  if (!edited?.template) return passed;
  // 手で直した所だけを、育った今の型に重ねる(直した時の土台の型が履歴に無ければ、手で直した型をそのまま使う)
  const editBase = (await readGrownHistory(storeId)).find((entry) => entry.hash === edited.baseHash)?.template ?? null;
  addReproNote(referencePaths[0], `型のプレビュー画面で直して保存した型を使いました(${edited.savedAt.slice(0, 16).replace("T", " ")} 保存)`);
  return overlayEdits(passed, editBase, edited.template);
};

/**
 * 同じ手本の型づくりを、同時に2つ走らせない(2026-12-22 内藤さん「型を作ってるタイミングもわかりにくい」で、
 * 手本を入れた時に型づくりを始めるようにした。続けて型の画面や工程を開いても、走っている型づくりの終わりを待ってから読む。
 * 2つ目は、1つ目が保存した型を読むので、AIの料金が二重にかからない)。
 */
const lanes = new Map<string, Promise<unknown>>();
export const findReferenceTemplate = async (
  references: StyleReferenceFile[],
  referencePaths: string[],
  options: Parameters<typeof findReferenceTemplateNow>[2] = {}
): Promise<ReferenceTemplate | null> => {
  const id = referencePaths[0] ? referenceIdOf(referencePaths[0]) : "";
  const before = lanes.get(id) ?? Promise.resolve();
  // 2026-12-22 内藤さん「型として保存が、後どんくらいかわかりにくい」: 今どの段階かを覚えておく(templateProgress.ts)
  const run = before.catch(() => undefined).then(async () => {
    if (id) startTemplateProgress(id);
    let ok = false;
    try {
      const template = await traceTemplateTiming(id || "手本なし", () => findReferenceTemplateNow(references, referencePaths, options));
      ok = template !== null;
      return template;
    } finally {
      if (id) await finishTemplateProgress(id, ok);
    }
  });
  const lane = run.catch(() => undefined);
  lanes.set(id, lane);
  void lane.then(() => {
    if (lanes.get(id) === lane) lanes.delete(id);
  });
  return run;
};

/** 今この手本の型を作っている(または読んでいる)最中か。 */
export const isTemplateBusy = (referencePath: string): boolean => lanes.has(referenceIdOf(referencePath));
