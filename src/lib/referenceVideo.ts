/**
 * 見た目の手本の動画を必須にする決まり(2026-12-15 内藤さん。型がない動画は出来が悪いため)。
 * 工程は、ファイルで入れた手本の動画が1本以上ある時だけ進められる。スクショ(画像)だけでは進めない。
 * (YouTubeのURLで足す機能は 2026-12-15 に外した。前のプロジェクトに残っていても、手本に数えない)。
 * 画面(ブラウザ)とサーバーの両方から使うので、node専用の物は読み込まない。
 */

/** 手本の動画が無い時に出す文言。初めての人にも理由が分かるように。 */
export const REFERENCE_VIDEO_REQUIRED_MESSAGE = "手本動画を入れてください。手本がないと仕上がりの精度が大きく落ちます";

/** アップロードした動画の置き場所(public/videos/)。uploadedVideo.ts の VIDEO_PATH_PATTERN と同じ形。 */
const UPLOADED_VIDEO_PATH = /^videos\/[0-9a-f-]+\.(mp4|mov|webm|m4v)$/i;

/** 手本の一覧に、ファイルで入れた手本の動画があるか(画面で持っている形: パスと種類)。 */
export const hasReferenceVideo = (references: readonly { path: string; mimeType: string }[] | null | undefined): boolean =>
  (references ?? []).some((reference) => reference.mimeType.startsWith("video/") && UPLOADED_VIDEO_PATH.test(reference.path));

/** 手本のパスの一覧に、ファイルで入れた手本の動画があるか(サーバーが受け取る形: パスだけ)。 */
export const hasReferenceVideoPath = (paths: readonly string[] | null | undefined): boolean =>
  (paths ?? []).some((referencePath) => UPLOADED_VIDEO_PATH.test(referencePath));
