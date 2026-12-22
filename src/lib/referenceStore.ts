import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { r2Store } from "./r2";

/**
 * 手本の型・再現テストの結果・顔や寄りの測り値・Geminiの使用量を残しておく所。
 * 2026-12-14: 一時フォルダーに置いていたので、パソコンの再起動で6つの型が全部消えた。手元では data/reference-templates/ に残す
 * (gitには入れない)。本番(Render)はディスクに残せないので、今まで通り一時フォルダー。テストの時も一時フォルダー。
 */
export const REFERENCE_STORE_DIR =
  // 2026-12-22 型づくりの時間を測る時だけ、別の置き場にする(保存した型・テストの結果と混ぜない。scripts/measure-template-timing.ts)
  process.env.SNS_REFERENCE_STORE_DIR?.trim() ||
  (process.env.NODE_ENV === "production" || process.env.VITEST === "true" ? os.tmpdir() : path.join(process.cwd(), "data", "reference-templates"));

/**
 * リポジトリに入れて本番へ持っていく型の置き場(2026-12-16 本番の一時フォルダーは再起動で消えるので)。
 * REFERENCE_STORE_DIR の中と同じ並びで置く(例: sns-exact-copy-templates/<鍵>.json、tests/<手本>_<型>/結果.json)。
 */
export const REFERENCE_SEED_DIR = path.join(process.cwd(), "data", "reference-saved");

const R2_PREFIX = "reference-templates/";
const outside = () => process.env.VITEST !== "true";

const relativeOf = (file: string): string | null => {
  const rel = path.relative(REFERENCE_STORE_DIR, file);
  return rel.startsWith("..") || path.isAbsolute(rel) ? null : rel.split(path.sep).join("/");
};

/**
 * 型の置き場から文字を読む。手元(REFERENCE_STORE_DIR)→ リポジトリに入れた型 → 外部の置き場(R2。鍵がある時だけ)の順。
 * 手元に無くて他で見つかった時は、手元にも写す(次からは手元で読める)。無ければ null。
 */
export const readStoredText = async (file: string): Promise<string | null> => {
  const local = await readFile(file, "utf8").catch(() => null);
  if (local !== null) return local;
  const rel = relativeOf(file);
  if (!rel || !outside()) return null;
  let found = await readFile(path.join(REFERENCE_SEED_DIR, rel), "utf8").catch(() => null);
  if (found === null && r2Store) {
    found = await r2Store
      .get(R2_PREFIX + rel)
      .then((buffer) => buffer?.toString("utf8") ?? null)
      .catch((error: unknown) => {
        console.warn("[型の置き場] R2から読めませんでした", error);
        return null;
      });
  }
  if (found !== null) {
    await mkdir(path.dirname(file), { recursive: true }).catch(() => undefined);
    await writeFile(file, found).catch(() => undefined);
  }
  return found;
};

/** 型の置き場に文字を書く。手元に書き、R2の鍵があれば R2 にも書く(R2に書けなくても止めない)。 */
export const writeStoredText = async (file: string, text: string): Promise<void> => {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
  const rel = relativeOf(file);
  if (!rel || !outside() || !r2Store) return;
  await r2Store.put(R2_PREFIX + rel, text, "application/json; charset=utf-8").catch((error: unknown) => console.warn("[型の置き場] R2に書けませんでした", error));
};
