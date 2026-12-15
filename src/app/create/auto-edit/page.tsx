import { AppTopBar } from "@/components/AppTopBar";
import { AutoEditScreen } from "./AutoEditScreen";

export default function CreateAutoEditPage() {
  return (
    <div className="flow-page">
      <AppTopBar backHref="/create/style" title="工程を始める前に" step={{ current: 4, total: 6 }} />
      <AutoEditScreen />
    </div>
  );
}
