import os from "node:os";
import path from "node:path";

/**
 * 手本の型・再現テストの結果・顔や寄りの測り値・Geminiの使用量を残しておく所。
 * 2026-12-14: 一時フォルダーに置いていたので、パソコンの再起動で6つの型が全部消えた。手元では data/reference-templates/ に残す
 * (gitには入れない)。本番(Render)はディスクに残せないので、今まで通り一時フォルダー。テストの時も一時フォルダー。
 */
export const REFERENCE_STORE_DIR =
  process.env.NODE_ENV === "production" || process.env.VITEST === "true" ? os.tmpdir() : path.join(process.cwd(), "data", "reference-templates");
