import { NextResponse } from "next/server";
import { z } from "zod";
import { isStyleReferencePath } from "@/lib/styleReference";
import { referenceIdOf } from "@/lib/editSteps/templateStore";
import { addTemplateIssue, readTemplateIssues, setTemplateIssueStatus } from "@/lib/exactCopy/templateIssues";
import { markUsage } from "@/lib/gemini/usageLog";

export const runtime = "nodejs";

const pathSchema = z.string().min(1).max(300).refine(isStyleReferencePath, "見た目の手本の場所が正しくありません");

/**
 * 型ごとの悪い所リスト(2026-12-17)。GET ?ref=<手本>: 一覧。POST: 足す。PATCH: 直った・まだ を付け替える(消さない)。
 */
export async function GET(request: Request) {
  const ref = new URL(request.url).searchParams.get("ref") ?? "";
  if (!pathSchema.safeParse(ref).success) return NextResponse.json({ error: "見た目の手本の場所が正しくありません" }, { status: 400 });
  return NextResponse.json({ ok: true, ...(await readTemplateIssues(referenceIdOf(ref))) });
}

export async function POST(request: Request) {
  markUsage({ step: "型の悪い所" }); // Geminiの記録に処理の名前を付ける(記録だけ)
  const parsed = z
    .object({ referencePath: pathSchema, text: z.string().trim().min(1).max(500), part: z.string().max(30).optional() })
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "悪い所の文を入れてください" }, { status: 400 });
  const list = await addTemplateIssue(referenceIdOf(parsed.data.referencePath), { text: parsed.data.text, part: parsed.data.part, source: "型のプレビュー画面" });
  return NextResponse.json({ ok: true, ...list });
}

export async function PATCH(request: Request) {
  const parsed = z
    .object({ referencePath: pathSchema, id: z.string().min(1).max(40), status: z.enum(["open", "fixed"]), fixNote: z.string().max(500).optional() })
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "直った・まだ の付け替えの中身が正しくありません" }, { status: 400 });
  const list = await setTemplateIssueStatus(referenceIdOf(parsed.data.referencePath), parsed.data.id, parsed.data.status, parsed.data.fixNote);
  return NextResponse.json({ ok: true, ...list });
}
