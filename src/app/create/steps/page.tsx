import { AppTopBar } from "@/components/AppTopBar";
import { StepsScreen } from "./StepsScreen";

export default function CreateStepsPage() {
  return (
    <div className="flow-page">
      <AppTopBar backHref="/" backLabel="入れる画面へ戻る" backIcon="home" title="工程ごとに編集" phase="作る" />
      <StepsScreen />
    </div>
  );
}
