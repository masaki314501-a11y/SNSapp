import type { Metadata } from "next";
import { AppTopBar } from "@/components/AppTopBar";
import { TextStyleList } from "./TextStyleList";

export const metadata: Metadata = { title: "Clipcraft | テロップスタイルの一覧" };

/**
 * テロップスタイル(Premiereの文字スタイルから作った170個)の一覧を、見本付きで並べるページ(2026-12-15 内藤さん「テキストスタイルの一覧みたい」)。
 * 工程6の強調で、AIはこの中から字幕の言葉に合う物を選ぶ。
 */
export default function TextStylesPage() {
  return (
    <div className="flow-page">
      <AppTopBar backHref="/" backLabel="入れる画面へ戻る" backIcon="home" title="テロップスタイルの一覧" />
      <TextStyleList />
    </div>
  );
}
