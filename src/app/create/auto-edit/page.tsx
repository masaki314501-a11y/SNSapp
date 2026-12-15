import { redirect } from "next/navigation";

/**
 * 前の「工程を始める前に」画面(タイトル・長さ・出す場所)。2026-12-15 から流れに無い
 * (長さ・出す場所は工程8・10の画面で、タイトルは編集画面で決める。空ならAIが決める)。工程の画面へ移す。
 */
export default function CreateAutoEditPage() {
  redirect("/create/steps");
}
