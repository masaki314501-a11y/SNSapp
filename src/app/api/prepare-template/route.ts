import { NextResponse } from "next/server";
import { z } from "zod";
import { REFERENCE_VIDEO_REQUIRED_MESSAGE, hasReferenceVideoPath } from "@/lib/referenceVideo";
import { isStyleReferencePath, resolveStyleReference } from "@/lib/styleReference";
import { findReferenceTemplate } from "@/lib/editSteps/templateStore";
import { ReproMismatchError, reproNoteOf } from "@/lib/exactCopy/reproGate";
import { explainStepError } from "@/lib/editSteps/stepErrors";
import { markUsage } from "@/lib/gemini/usageLog";

export const runtime = "nodejs";
// 型を新しく測る時と再現テストは数分かかる
export const maxDuration = 300;

const requestSchema = z.object({ styleReferences: z.array(z.string()).max(10) });

/**
 * 工程1〜7を始める前に、見た目の手本の型を用意する(2026-12-15 内藤さん。前は工程1で読み始め、工程2で待っていた)。
 * 保存があるか確かめる → あれば読み直す → 作り方が変わっていたら測り直す → 無ければ新しく測る → 再現テスト。
 * 合わない時は、工程と同じ形(code: repro-mismatch)で返し、画面に「違いを承知で進む」を出す。
 */
export async function POST(request: Request) {
  markUsage({ step: "型づくり" }); // Geminiの記録に処理の名前を付ける(記録だけ)
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "リクエスト内容が不正です" }, { status: 400 });
  if (!hasReferenceVideoPath(parsed.data.styleReferences)) return NextResponse.json({ error: REFERENCE_VIDEO_REQUIRED_MESSAGE }, { status: 400 });
  const pairs = (
    await Promise.all(
      parsed.data.styleReferences.filter(isStyleReferencePath).map(async (referencePath) => ({ referencePath, file: await resolveStyleReference(referencePath) }))
    )
  ).flatMap((pair) => (pair.file ? [{ referencePath: pair.referencePath, file: pair.file }] : []));
  if (pairs.length === 0) {
    const info = explainStepError(new Error("ENOENT 見た目の手本のファイルがありません"));
    return NextResponse.json({ error: info.cause, ...info }, { status: 404 });
  }
  try {
    // fresh: アプリの中で覚えている型を捨てて、保存(無ければ手本)から読み直す
    const template = await findReferenceTemplate(
      pairs.map((pair) => pair.file),
      pairs.map((pair) => pair.referencePath),
      { fresh: true }
    );
    const note = template ? (reproNoteOf(pairs[0].referencePath) ?? "手本の型を用意しました") : "手本から型を読み取れませんでした(手本を見て決めます)";
    return NextResponse.json({ ok: true, note });
  } catch (error) {
    console.error("[prepare-template] 型を用意できません", error);
    if (error instanceof ReproMismatchError) {
      return NextResponse.json({ error: error.message, code: error.code, referencePath: pairs[0].referencePath }, { status: 409 });
    }
    const info = explainStepError(error);
    return NextResponse.json({ error: info.cause, ...info }, { status: 500 });
  }
}
