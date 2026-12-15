import type { Metadata, Viewport } from "next";
import { InputScreen } from "./InputScreen";

export const metadata: Metadata = { title: "Clipcraft | 手本みたいに作る" };

/** iPhone の切り欠き・ホームバーの所まで画面を使い、中身は安全な範囲(safe area)の内側に置く(Apple HIG)。 */
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

/**
 * トップ=「入れる」画面(2026-12-15 内藤さんが試作を見て「いいと思う。進めて」)。
 * 画面は 入れる・作る・確かめて書き出す の3つ。前のトップ(説明と流れの一覧)は無くした(使い方はマニュアルへ)。
 */
export default function Home() {
  return <InputScreen />;
}
