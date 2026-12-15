import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";

/**
 * 画面の文字は端末の書体(iPhone・Macはヒラギノ・SF。globals.css の --font-sans)。端末に無い時だけ、
 * 字幕用に同梱している Noto Sans JP(public/fonts)を使う。明朝は使わない(2026-12-15 画面案)。
 */
const notoSansJp = localFont({
  variable: "--font-noto-sans-jp",
  src: [
    { path: "../../public/fonts/noto-sans-jp/noto-sans-jp-japanese-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../../public/fonts/noto-sans-jp/noto-sans-jp-japanese-700-normal.woff2", weight: "700", style: "normal" },
  ],
  display: "swap",
  fallback: ["Hiragino Sans", "Hiragino Kaku Gothic ProN", "Meiryo", "sans-serif"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Clipcraft | 縦型ショート動画エディター",
  description:
    "動画をアップロードして字幕を自動生成、タイムラインでトリム・並べ替え・効果音・BGMの追加までできる縦型ショート動画編集ツール",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ja"
      className={`${notoSansJp.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
