import { NextResponse, after } from "next/server";
import { z } from "zod";
import { editableStateSchema, reviseEdit } from "@/lib/gemini/reviseEdit";
import { createReviseEditJob, updateReviseEditJob } from "@/lib/gemini/reviseEditJobs";
import { toFriendlyErrorMessage } from "@/lib/friendlyError";
import { isStyleReferencePath, resolveStyleReference } from "@/lib/styleReference";
import { markUsage } from "@/lib/gemini/usageLog";
import { isLocalMode } from "@/lib/local/localMode";
import { reviseEditLocal } from "@/lib/local/reviseLocal";

export const runtime = "nodejs";

const requestSchema = z.object({
  instruction: z.string().trim().min(1).max(1000),
  selectedClipId: z.number().int().nullable(),
  videoDurationInSeconds: z.number().positive(),
  state: editableStateSchema,
  /** 見た目の手本の場所(編集中のプロジェクトの手本)。AIに手本の動画も見せる。 */
  referencePath: z.string().max(300).nullable().optional(),
  /** カット動画の場所(ローカルモードで、確認待ちの言葉を見つけるためだけに使う)。 */
  videoPath: z.string().max(300).nullable().optional(),
});

/**
 * 編集画面の「AIに修正を頼む」。今の編集内容と修正依頼(文章)を受け取り、Geminiに依頼どおり
 * 直した編集内容を作らせる。反映するかは利用者が画面で決める。Geminiの応答待ちで
 * 数十秒かかりうるため、他のGemini系エンドポイントと同じくジョブ化してポーリングする。
 */
export async function POST(request: Request) {
  markUsage({ step: "直しの依頼" }); // Geminiの記録に処理の名前を付ける(記録だけ)
  const json = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "リクエスト内容が不正です", issues: parsed.error.issues }, { status: 400 });
  }

  const jobId = createReviseEditJob();
  after(async () => {
    try {
      const referencePath = parsed.data.referencePath;
      // ローカルモード(LOCAL_GEN=1)は claude -p で直す(2026-12-30 MASAKIさん)。失敗しても Gemini には切り替えない。通常モードは今までどおり
      if (isLocalMode()) {
        const result = await reviseEditLocal({ ...parsed.data, referencePath: referencePath && isStyleReferencePath(referencePath) ? referencePath : null });
        updateReviseEditJob(jobId, { status: "done", ...result });
        return;
      }
      const reference = referencePath && isStyleReferencePath(referencePath) ? await resolveStyleReference(referencePath) : null;
      const result = await reviseEdit({ ...parsed.data, reference });
      updateReviseEditJob(jobId, { status: "done", ...result });
    } catch (error) {
      console.error("[revise-edit] AI修正に失敗しました", error);
      updateReviseEditJob(jobId, {
        status: "error",
        message: toFriendlyErrorMessage(error, "AI修正に失敗しました"),
      });
    }
  });

  return NextResponse.json({ jobId });
}
