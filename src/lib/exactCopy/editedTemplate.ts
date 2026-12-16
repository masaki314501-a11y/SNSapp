import path from "node:path";
import type { ReferenceTemplate } from "@/lib/editSteps/template";
import { REFERENCE_STORE_DIR, readStoredText, writeStoredText } from "@/lib/referenceStore";

/**
 * 人が型のプレビュー画面で直した型(2026-12-16 内藤さん「ユーザーが求める型のほうがいい」。手で直した型も生成に使う)。
 * 手本ごとに1つ。自動で測った型(と再現テストの結果)はそのまま残し、直した型があればそちらを使う。
 * 置き場は型と同じ(手元 → リポジトリの data/reference-saved → R2)。「元に戻す」は template を null にして残す。
 */
export type EditedTemplate = { template: ReferenceTemplate | null; savedAt: string; /** 直す前の、自動で測った型の印(作り方が変わったかを見るため)。 */ baseHash: string };

const fileOf = (referenceId: string) => path.join(REFERENCE_STORE_DIR, "edited-templates", `${referenceId.replace(/[^0-9a-zA-Z_-]/g, "_")}.json`);

export const readEditedTemplate = async (referenceId: string): Promise<EditedTemplate | null> => {
  const text = await readStoredText(fileOf(referenceId));
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as EditedTemplate;
    return parsed && typeof parsed === "object" && "template" in parsed ? parsed : null;
  } catch {
    return null;
  }
};

export const saveEditedTemplate = async (referenceId: string, template: ReferenceTemplate | null, baseHash: string): Promise<EditedTemplate> => {
  const edited: EditedTemplate = { template, savedAt: new Date().toISOString(), baseHash };
  await writeStoredText(fileOf(referenceId), JSON.stringify(edited, null, 1));
  return edited;
};
