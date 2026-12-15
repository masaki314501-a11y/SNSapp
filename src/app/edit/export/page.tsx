import { AppTopBar } from "@/components/AppTopBar";
import { ExportScreen } from "@/components/editor/ExportScreen";
import "@/components/editor/editor-theme.css";

export default function ExportPage() {
  return (
    <div className="flow-page">
      <AppTopBar backHref="/edit" backLabel="編集に戻る" title="書き出し" phase="確かめて書き出す" />
      <main className="flow-main">
        <ExportScreen />
      </main>
    </div>
  );
}
