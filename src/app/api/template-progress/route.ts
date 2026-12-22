import { NextResponse } from "next/server";
import { referenceIdOf } from "@/lib/exactCopy/extract";
import { describeTemplateProgress } from "@/lib/editSteps/templateProgress";

export const runtime = "nodejs";

/**
 * 型づくりの進み具合(2026-12-22 内藤さん「型作り直しで型として保存が、後どんくらいかわかりにくい」)。
 * GET ?ref=<手本の置き場所>。画面が2秒ごとに聞く。今どの段階か・経った秒・あと何秒くらいか(前の型づくりの中央値から)。
 */
export async function GET(request: Request) {
  const ref = new URL(request.url).searchParams.get("ref");
  if (!ref) return NextResponse.json({ running: false });
  return NextResponse.json(await describeTemplateProgress(referenceIdOf(ref)));
}
