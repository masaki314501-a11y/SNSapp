import type { StyleReferenceFile } from "./ai";
import type { ReferenceTemplate } from "./template";
import { extractReferenceTemplate, referenceIdOf } from "@/lib/exactCopy/extract";
import { addReproNote, passReproduction } from "@/lib/exactCopy/reproGate";
import { openTemplateIssues } from "@/lib/exactCopy/templateIssues";
import { readEditedTemplate } from "@/lib/exactCopy/editedTemplate";
import { noTemplate } from "@/lib/exactCopy/experimentSwitch";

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
export const findReferenceTemplate = async (
  references: StyleReferenceFile[],
  referencePaths: string[],
  options: { fresh?: boolean; /** 人が直した型があればそれを使う(省くと使う)。プレビュー画面は、直す前の型も見るので false。 */ edits?: boolean } = {}
): Promise<ReferenceTemplate | null> => {
  if (references.length === 0 || referencePaths.length === 0) return null;
  // 2026-12-04 実験「型を作らないver」: 印があれば型を使わない(今まで通りAIが手本を見て決める)
  if (noTemplate()) return null;
  const template = await extractReferenceTemplate(references, referencePaths, options);
  // 2026-12-14 ピースさん・MASAKIさん: 型を作った後、本番の生成に入る前に、必ず手本の再現テストを通す(合わなければ ReproMismatchError で止まる)
  const passed = template && (await passReproduction(template, references[0], referencePaths[0]));
  if (!passed || options.edits === false) return passed;
  // 2026-12-17: この型に、人が見つけた直っていない悪い所があれば、工程の説明に出す(悪い所リスト。templateIssues.ts)
  const issues = await openTemplateIssues(referenceIdOf(referencePaths[0])).catch(() => []);
  if (issues.length > 0)
    addReproNote(referencePaths[0], `この型には、直っていない悪い所が${issues.length}件あります(${issues.slice(0, 3).map((issue) => issue.text.replace(/。/g, "、")).join(" / ")}${issues.length > 3 ? " ほか" : ""})`);
  // 2026-12-16 内藤さん「ユーザーが求める型のほうがいい」: 型のプレビュー画面で人が直して保存した型があれば、そちらを使う
  const edited = await readEditedTemplate(referenceIdOf(referencePaths[0]));
  if (!edited?.template) return passed;
  addReproNote(referencePaths[0], `型のプレビュー画面で直して保存した型を使いました(${edited.savedAt.slice(0, 16).replace("T", " ")} 保存)`);
  return edited.template;
};
