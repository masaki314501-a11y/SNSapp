import Link from "next/link";
import { REFERENCE_VIDEO_REQUIRED_MESSAGE } from "@/lib/referenceVideo";

/** 手本動画が無い時の案内。工程は始められない(2026-12-15 内藤さん)。 */
export const ReferenceVideoRequired: React.FC = () => (
  <div className="notice-block" role="alert">
    <span className="notice-block-title">{REFERENCE_VIDEO_REQUIRED_MESSAGE}</span>
    <p>
      このアプリは、手本の動画から字幕・タイトル・色・出し方の「型」を読み取って作ります。スクショだけでは型を測れないため、
      まねしたい投稿の動画ファイルを入れてから進めてください。
    </p>
    <Link href="/" className="btn-primary self-start px-5">
      手本動画を入れる
    </Link>
  </div>
);
