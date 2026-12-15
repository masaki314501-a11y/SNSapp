import type { Metadata, Viewport } from "next";
import { PrototypeHome } from "./PrototypeHome";

export const metadata: Metadata = { title: "試作: 入れる画面" };

/** iPhone の切り欠き・ホームバーの所まで画面を使い、中身は安全な範囲(safe area)の内側に置く(Apple HIG)。 */
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

/**
 * 2026-12-15 見た目の試作(トップ=「入れる」画面だけ)。内藤さんが見て決めるまで、今の流れにはつながない。
 * 土台は内藤さんがOKした「UI実例と画面案」(画面は 入れる・作ってる・確かめて書き出す の3つ)。
 */
export default function PrototypePage() {
  return <PrototypeHome />;
}
