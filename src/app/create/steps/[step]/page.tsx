import { AppTopBar } from "@/components/AppTopBar";
import { AUTO_STEPS, EDIT_STEPS, isAutoStep } from "@/lib/editSteps/steps";
import { StepsScreen } from "../StepsScreen";

/** 工程ごとに編集の、1工程ぶんのページ(/create/steps/<工程の番号>)。 */
export default async function CreateStepPage({ params }: { params: Promise<{ step: string }> }) {
  const { step } = await params;
  const number = Math.min(EDIT_STEPS.length, Math.max(1, Math.round(Number(step)) || 1));
  // 設定も選ぶ物も無い工程(工程1〜7)は、画面を出さずに続けて自動で実行する(2026-12-15 内藤さん)
  const title = isAutoStep(number)
    ? `工程ごとに編集(工程${AUTO_STEPS[0]}〜${AUTO_STEPS[AUTO_STEPS.length - 1]}は自動)`
    : `工程ごとに編集(工程${number} / ${EDIT_STEPS.length})`;
  return (
    <div className="flow-page">
      {/* 自動の工程(1〜7)は「作る」、画面で決める工程(8〜10)からは「確かめて書き出す」 */}
      <AppTopBar
        backHref="/"
        backLabel="入れる画面へ戻る"
        backIcon="home"
        title={title}
        phase={isAutoStep(number) ? "作る" : "確かめて書き出す"}
      />
      <StepsScreen step={number} />
    </div>
  );
}
