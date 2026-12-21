import path from "node:path";
import type { ReferenceTemplate } from "@/lib/editSteps/template";
import { REFERENCE_STORE_DIR, readStoredText, writeStoredText } from "@/lib/referenceStore";
import { hashOf } from "./reproTest";
export { mergeMeasured, templateKeyOfPart, templateKeysOfDifferences } from "./templateParts";

/**
 * 育てる型(2026-12-21 MASAKIさんの決め「作った型を土台に、どんどん改良していく」)。
 * - 手本ごとに「今の型」を1つ持つ。保存の名前に作り方の版を入れないので、版が変わっても今の型を土台に使い続ける
 * - 再現テストで直った時は、残った違いが増えていなければ、直した型を今の型にする(前の型は履歴に残す)
 * - 測り直す時は、今の型で違いが残っている所(項目)だけを新しく測った型から入れ替え、違いが減った時だけ採る
 * - 悪くなった時は、履歴の前の型へ戻せる(rollbackGrownTemplate)
 * 以前(〜12/20)は、作り方の版が変わると型を一から測り直し、再現テストで直した型も次の土台にならなかった
 * (12/20 測り直した4本の違いが 1→2・1→2・2→4・1→1 になり、前の型へ手で戻した)。
 */
export type GrownEntry = {
  template: ReferenceTemplate;
  hash: string;
  /** 手本ファイルの中身の印(手本が替わったら使わない)。 */
  fingerprint: string;
  /** この型の再現テストで残った違い(テストしていなければ null)。 */
  differences: string[] | null;
  /** どうやってできた型か(最初に測った型・再現テストで直した型・測り直しの一部を入れた型・前の型へ戻した型)。 */
  source: string;
  at: string;
};

const dirOf = (referenceId: string) => path.join(REFERENCE_STORE_DIR, "grown-templates", referenceId.replace(/[^0-9a-zA-Z_-]/g, "_"));
const currentFile = (referenceId: string) => path.join(dirOf(referenceId), "current.json");
const historyFile = (referenceId: string) => path.join(dirOf(referenceId), "history.json");

const readJson = async <T>(file: string): Promise<T | null> => {
  const text = await readStoredText(file);
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
};

/** 今の型(手本の中身が同じ時だけ)。 */
export const readGrownTemplate = async (referenceId: string, fingerprint: string): Promise<GrownEntry | null> => {
  const entry = await readJson<GrownEntry>(currentFile(referenceId));
  return entry && entry.fingerprint === fingerprint && entry.template ? entry : null;
};

/** 今の型までの履歴(古い順。最後が今の型)。 */
export const readGrownHistory = async (referenceId: string): Promise<GrownEntry[]> => (await readJson<GrownEntry[]>(historyFile(referenceId))) ?? [];

/** 今の型を替える(履歴に足す)。 */
export const saveGrownTemplate = async (referenceId: string, entry: Omit<GrownEntry, "hash" | "at">): Promise<GrownEntry> => {
  const saved: GrownEntry = { ...entry, hash: hashOf(entry.template), at: new Date().toISOString() };
  const history = await readGrownHistory(referenceId);
  await writeStoredText(historyFile(referenceId), JSON.stringify([...history, saved], null, 1));
  await writeStoredText(currentFile(referenceId), JSON.stringify(saved, null, 1));
  console.info(`[型を育てる] ${referenceId}: ${saved.source}(残った違い ${saved.differences?.length ?? "未テスト"})`);
  return saved;
};

/** 1つ前の型へ戻す(戻したことも履歴に足す)。戻す型が無ければ null。 */
export const rollbackGrownTemplate = async (referenceId: string): Promise<GrownEntry | null> => {
  const history = await readGrownHistory(referenceId);
  const current = history[history.length - 1];
  const before = [...history.slice(0, -1)].reverse().find((entry) => entry.hash !== current?.hash);
  if (!current || !before) return null;
  return saveGrownTemplate(referenceId, { ...before, source: `前の型へ戻した(${before.at.slice(0, 16).replace("T", " ")} の型)` });
};

type Json = unknown;
const isObject = (v: Json): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 2つの型で値の違う所(葉)の道筋の一覧。配列の長さが違う時は、配列ごと1つの道筋にする。 */
export const changedPaths = (before: Json, after: Json, at: (string | number)[] = []): (string | number)[][] => {
  if (Array.isArray(before) && Array.isArray(after) && before.length === after.length)
    return before.flatMap((v, i) => changedPaths(v, after[i], [...at, i]));
  if (isObject(before) && isObject(after))
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((k) => changedPaths(before[k], after[k], [...at, k]));
  return JSON.stringify(before) === JSON.stringify(after) ? [] : [at];
};

/** 道筋の所だけ、source の値を target に写す(source に無ければ消す)。 */
export const copyPaths = <T>(target: T, source: Json, paths: (string | number)[][]): T => {
  const out = structuredClone(target) as Json;
  for (const p of paths) {
    if (p.length === 0) return structuredClone(source) as T;
    let from: Json = source;
    for (const k of p) from = from === undefined || from === null ? undefined : (from as Record<string | number, Json>)[k];
    let to = out as Record<string | number, Json>;
    for (let i = 0; i < p.length - 1; i++) {
      const k = p[i];
      if (to[k] === undefined || to[k] === null || typeof to[k] !== "object") to[k] = typeof p[i + 1] === "number" ? [] : {};
      to = to[k] as Record<string | number, Json>;
    }
    const last = p[p.length - 1];
    if (from === undefined) delete to[last];
    else to[last] = structuredClone(from);
  }
  return out as T;
};

/**
 * 手で直した型を、育った今の型に重ねる(手で直した所だけ。直した時の土台の型が履歴に無ければ、手で直した型をそのまま使う)。
 * 人が直した所は、その後に再現テストや測り直しで型が育っても残る。
 */
export const overlayEdits = (grown: ReferenceTemplate, editBase: ReferenceTemplate | null, edited: ReferenceTemplate): ReferenceTemplate =>
  editBase ? copyPaths(grown, edited, changedPaths(editBase, edited)) : edited;
