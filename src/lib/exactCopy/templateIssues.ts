import path from "node:path";
import { randomUUID } from "node:crypto";
import { REFERENCE_STORE_DIR, readStoredText, writeStoredText } from "@/lib/referenceStore";

/**
 * 型ごとの悪い所リスト(2026-12-17 MASAKIさんの決定・ピースさん経由)。
 * 人が見つけた悪い所を手本(型)ごとに持ち、直るまで消えないようにする。直った物も「直った」として残す(消さない)。
 * 型のプレビュー画面に出し、生成の前(入れる画面・工程の説明)にも、残っている物があれば出す。
 * 置き場は型と同じ(手元 → リポジトリの data/reference-saved → R2)。
 */
export type TemplateIssue = {
  id: string;
  /** 何が悪いか(人が読む1文)。 */
  text: string;
  /** どこの悪い所か(タイトル・字幕・枠・カード・絵・顔・声 など)。 */
  part?: string;
  /** 見つけた日と、見つけた場(例「12/17 再送の見比べ」)。 */
  foundAt: string;
  source?: string;
  status: "open" | "fixed";
  fixedAt?: string;
  /** どう直したか(コミット・変更の説明)。 */
  fixNote?: string;
};

export type TemplateIssueList = { referenceId: string; items: TemplateIssue[] };

const fileOf = (referenceId: string) => path.join(REFERENCE_STORE_DIR, "template-issues", `${referenceId.replace(/[^0-9a-zA-Z_-]/g, "_")}.json`);

export const readTemplateIssues = async (referenceId: string): Promise<TemplateIssueList> => {
  const text = await readStoredText(fileOf(referenceId));
  if (!text) return { referenceId, items: [] };
  try {
    const parsed = JSON.parse(text) as TemplateIssueList;
    return { referenceId, items: Array.isArray(parsed?.items) ? parsed.items : [] };
  } catch {
    return { referenceId, items: [] };
  }
};

const save = async (list: TemplateIssueList) => {
  await writeStoredText(fileOf(list.referenceId), JSON.stringify(list, null, 1));
  return list;
};

/** 悪い所を足す(同じ文の、直っていない物が既にあれば足さない)。 */
export const addTemplateIssue = async (referenceId: string, issue: { text: string; part?: string; source?: string; foundAt?: string }): Promise<TemplateIssueList> => {
  const list = await readTemplateIssues(referenceId);
  const text = issue.text.trim();
  if (!text || list.items.some((item) => item.status === "open" && item.text === text)) return list;
  list.items.push({ id: randomUUID().slice(0, 8), text, ...(issue.part ? { part: issue.part } : {}), foundAt: issue.foundAt ?? new Date().toISOString().slice(0, 10), ...(issue.source ? { source: issue.source } : {}), status: "open" });
  return save(list);
};

/** 直った・まだ、を付け替える(項目は消さない)。 */
export const setTemplateIssueStatus = async (referenceId: string, id: string, status: TemplateIssue["status"], fixNote?: string): Promise<TemplateIssueList> => {
  const list = await readTemplateIssues(referenceId);
  list.items = list.items.map((item) =>
    item.id !== id ? item : status === "fixed" ? { ...item, status, fixedAt: new Date().toISOString().slice(0, 10), ...(fixNote ? { fixNote } : {}) } : { ...item, status, fixedAt: undefined, fixNote: undefined }
  );
  return save(list);
};

/** 直っていない悪い所。 */
export const openTemplateIssues = async (referenceId: string): Promise<TemplateIssue[]> => (await readTemplateIssues(referenceId)).items.filter((item) => item.status === "open");
