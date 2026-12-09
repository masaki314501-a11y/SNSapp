import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * オブジェクト(見出しの札・順位の枠・カード・絵・外側の線のあるタイトル)に影を付けるかの切り替え(2026-12-09 MASAKIさん。2パターンを試す)。
 * - 印が無い・"off": パターン1。オブジェクトに影を付けない(文字の影は通常テロップと同じ順で一番後ろ)
 * - "on": パターン2。オブジェクトにも、通常テロップと同じ影(0 4px 12px rgba(0,0,0,0.5))を一番後ろに付ける
 * 一時ファイルの場所の sns-object-shadow に書く(鈴木さんの①②の sns-suzuki-pattern と同じ。アプリを止めずに切り替えられる)。
 * 環境変数 OBJECT_SHADOW(on/off)があれば、印より先に見る。
 */
export const OBJECT_SHADOW_FILE = path.join(os.tmpdir(), "sns-object-shadow");

export const objectShadowOn = (): boolean => {
  const env = process.env.OBJECT_SHADOW?.trim();
  if (env === "on" || env === "off") return env === "on";
  try {
    return readFileSync(OBJECT_SHADOW_FILE, "utf8").trim() === "on";
  } catch {
    return false;
  }
};
