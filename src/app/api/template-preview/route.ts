import { NextResponse } from "next/server";
import { z } from "zod";
import { REFERENCE_VIDEO_REQUIRED_MESSAGE } from "@/lib/referenceVideo";
import { isStyleReferencePath, resolveStyleReference } from "@/lib/styleReference";
import { findReferenceTemplate, referenceIdOf } from "@/lib/editSteps/templateStore";
import { ReproMismatchError, remainingDifferences, reproNoteOf } from "@/lib/exactCopy/reproGate";
import { hashOf, previewMaterial } from "@/lib/exactCopy/reproTest";
import { readEditedTemplate, saveEditedTemplate } from "@/lib/exactCopy/editedTemplate";
import { explainStepError } from "@/lib/editSteps/stepErrors";
import type { ReferenceTemplate } from "@/lib/editSteps/template";
import { markUsage } from "@/lib/gemini/usageLog";

export const runtime = "nodejs";
// 型が無い時は、ここで測って再現テストまでするので数分かかる
export const maxDuration = 300;

const pathSchema = z.string().min(1).max(300).refine(isStyleReferencePath, "見た目の手本の場所が正しくありません");

/** 自動で測った型(再現テスト済み)を用意する。直した型があれば一緒に返す。 */
const load = async (referencePath: string) => {
  const file = await resolveStyleReference(referencePath);
  if (!file || file.kind !== "video") return null;
  // 2026-12-29 ピース「型を見る・直す」: 再現テストが合っていなくても、直す画面は出す。門が止めた型(テストで一番違いの少なかった型)を見せ、
  // テストの文章は画面の上に短く出すだけにする(前は 409 で文章だけが出て、型を見ることも直すこともできなかった)。門と承知の印の動きは変えない
  let mismatch: { count: number; rounds: number; list: string[] } | null = null;
  const base = await findReferenceTemplate([file], [referencePath], { edits: false }).catch((error: unknown) => {
    if (!(error instanceof ReproMismatchError)) throw error;
    const list = remainingDifferences(error.result);
    mismatch = { count: list.length, rounds: error.result.rounds.length, list };
    return error.result.template;
  });
  if (!base) return { file, base: null, edited: null, material: null, mismatch };
  const edited = await readEditedTemplate(referenceIdOf(referencePath));
  const material = await previewMaterial(base, file, referencePath).catch((error: unknown) => {
    console.warn("[型のプレビュー] 手本の文言を読めませんでした", error);
    return null;
  });
  return { file, base, edited, material, mismatch };
};

const failure = (error: unknown) => {
  console.error("[型のプレビュー]", error);
  if (error instanceof ReproMismatchError) return NextResponse.json({ error: `${error.message}`, code: error.code }, { status: 409 });
  const info = explainStepError(error);
  return NextResponse.json({ error: info.cause, ...info }, { status: 500 });
};

/**
 * 型のプレビュー画面(2026-12-16 内藤さん)。POST: 型を見る(直す前の型・直した型・手本の場面の文言)。
 * PUT: 直した型を保存する(この後の生成で使う)。DELETE: 直した型をやめて、自動で測った型に戻す。
 */
export async function POST(request: Request) {
  markUsage({ step: "型の見本" }); // Geminiの記録に処理の名前を付ける(記録だけ)
  const parsed = z.object({ referencePath: pathSchema }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: REFERENCE_VIDEO_REQUIRED_MESSAGE }, { status: 400 });
  try {
    const loaded = await load(parsed.data.referencePath);
    if (!loaded) return NextResponse.json({ error: "見た目の手本の動画が見つかりません" }, { status: 404 });
    if (!loaded.base) return NextResponse.json({ error: "手本から型を読み取れませんでした" }, { status: 422 });
    return NextResponse.json({
      ok: true,
      base: loaded.base,
      edited: loaded.edited?.template ? { template: loaded.edited.template, savedAt: loaded.edited.savedAt, baseChanged: loaded.edited.baseHash !== hashOf(loaded.base) } : null,
      material: loaded.material,
      note: reproNoteOf(parsed.data.referencePath) ?? "",
      mismatch: loaded.mismatch,
    });
  } catch (error) {
    return failure(error);
  }
}

const templateSchema = z
  .object({ kind: z.string(), caption: z.object({ fontFamily: z.string(), textColor: z.string() }).passthrough() })
  .passthrough();

export async function PUT(request: Request) {
  const parsed = z.object({ referencePath: pathSchema, template: templateSchema }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "保存する型の中身が正しくありません" }, { status: 400 });
  try {
    const loaded = await load(parsed.data.referencePath);
    if (!loaded?.base) return NextResponse.json({ error: "手本の型がまだありません" }, { status: 404 });
    const saved = await saveEditedTemplate(referenceIdOf(parsed.data.referencePath), parsed.data.template as unknown as ReferenceTemplate, hashOf(loaded.base));
    return NextResponse.json({ ok: true, savedAt: saved.savedAt });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  const parsed = z.object({ referencePath: pathSchema }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: REFERENCE_VIDEO_REQUIRED_MESSAGE }, { status: 400 });
  try {
    const loaded = await load(parsed.data.referencePath);
    if (!loaded?.base) return NextResponse.json({ error: "手本の型がまだありません" }, { status: 404 });
    await saveEditedTemplate(referenceIdOf(parsed.data.referencePath), null, hashOf(loaded.base));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
