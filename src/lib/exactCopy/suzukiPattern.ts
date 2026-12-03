import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * 鈴木さんの2パターン(2026-12-03 内藤さん「①と②は混ぜない。別々の版を作る」)を切り替える印。
 * - "1": パターン①だけ。テロップの色を手本の画素から直接測る(手本の色だけを使う)。②の決めは入れない
 * - "2": パターン②だけ。ふつうの字幕は2色・強調は型の見た目だけ(まとめる・ジャンル分け・黄色に逃げない・縁を作らない)。①の決めは入れない
 * - "both": ①と②の両方(12/3 朝までの版)
 * 一時ファイルの場所の sns-suzuki-pattern に書く(色の段階の sns-color-stage と同じ。アプリを止めずに切り替えられる)。無ければ "both"。
 */
export type SuzukiPattern = "1" | "2" | "both";

export const SUZUKI_PATTERN_FILE = path.join(os.tmpdir(), "sns-suzuki-pattern");

export const suzukiPattern = (): SuzukiPattern => {
  // 型だけを作る道具などで、1つの動きの中だけ切り替える時は環境変数 SUZUKI_PATTERN(印より先に見る)
  const env = process.env.SUZUKI_PATTERN?.trim();
  if (env === "1" || env === "2" || env === "both") return env;
  try {
    const value = readFileSync(SUZUKI_PATTERN_FILE, "utf8").trim();
    return value === "1" || value === "2" ? value : "both";
  } catch {
    return "both";
  }
};

/** パターン①(テロップの色を画素から直接測る)を入れるか。 */
export const usesDirectColors = (pattern: SuzukiPattern = suzukiPattern()) => pattern !== "2";

/** パターン②(ふつうの字幕は2色・強調は型の見た目だけ)を入れるか。 */
export const usesTemplateEmphasisOnly = (pattern: SuzukiPattern = suzukiPattern()) => pattern !== "1";

/** 型の保存の名前に付ける印(両方入りは今までの名前のまま)。 */
export const patternKeySuffix = (pattern: SuzukiPattern = suzukiPattern()) => (pattern === "both" ? "" : `_p${pattern}`);
