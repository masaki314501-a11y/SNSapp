import type { ReferenceTemplate } from "@/lib/editSteps/template";

/** 型の項目と、再現テストの違いの所の結び付け(2026-12-21 型を育てる形。grownTemplate.ts・reproTest.ts から使う)。 */

/** 再現テストの違いの所(「タイトル1行目」「枠2の番号」など)が、型のどの項目か。 */
export const templateKeyOfPart = (part: string): keyof ReferenceTemplate | null => {
  if (/^(冒頭の)?タイトル/.test(part)) return "title";
  if (/^字幕/.test(part)) return "caption";
  if (/^枠/.test(part)) return "frames";
  if (/^(カード|箱)/.test(part)) return "compare";
  if (/^最後の一言/.test(part)) return "cta";
  if (/^強調/.test(part)) return "emphasisStyles";
  if (/^(顔|写真の入れ物)/.test(part)) return "face";
  return null;
};

/** 違いの説明(「タイトル1行目の字の形(書体)(手本 … / 再現 …)」)から、型の項目を拾う。 */
export const templateKeysOfDifferences = (differences: string[]): (keyof ReferenceTemplate)[] => [
  ...new Set(differences.flatMap((text) => {
    const key = templateKeyOfPart(text);
    return key ? [key] : [];
  })),
];

/** 今の型のうち、違いの残る項目だけを、新しく測った型の物に入れ替える(合っていた項目は今の型のまま)。 */
export const mergeMeasured = (current: ReferenceTemplate, measured: ReferenceTemplate, keys: (keyof ReferenceTemplate)[]): ReferenceTemplate => {
  const merged = structuredClone(current) as Record<string, unknown>;
  for (const key of keys) {
    const value = (measured as Record<string, unknown>)[key];
    if (value === undefined) delete merged[key];
    else merged[key] = structuredClone(value);
  }
  return merged as ReferenceTemplate;
};
