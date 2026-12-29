import { NextResponse } from "next/server";
import { z } from "zod";
import { acceptMismatch, retryReproduction } from "@/lib/exactCopy/reproGate";
import { markUsage } from "@/lib/gemini/usageLog";

export const runtime = "nodejs";

const requestSchema = z.object({ referencePath: z.string().min(1).max(300), action: z.enum(["accept", "retry"]).optional() });

/** 手本の再現テストで残った違いを見たうえで、「違いを承知で進む」と決めた時の印を付ける(reproGate.ts)。 */
export async function POST(request: Request) {
  markUsage({ step: "再現テスト" }); // Geminiの記録に処理の名前を付ける(記録だけ)
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "リクエスト内容が不正です" }, { status: 400 });
  // 「もう一度直す」: 次に型を用意する時に、保存した結果を使わず直す流れをもう一度回す
  if (parsed.data.action === "retry") {
    if (!(await retryReproduction(parsed.data.referencePath))) return NextResponse.json({ error: "もう一度直せる型がありません(止まった型が無いか、この環境では絵を描けません)" }, { status: 409 });
    return NextResponse.json({ ok: true });
  }
  if (!(await acceptMismatch(parsed.data.referencePath))) return NextResponse.json({ error: "再現テストで止まっている型がありません。工程をもう一度実行してください" }, { status: 409 });
  return NextResponse.json({ ok: true });
}
