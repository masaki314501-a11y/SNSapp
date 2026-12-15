import { AppTopBar } from "@/components/AppTopBar";
import { StyleAndTranscribe } from "./StyleAndTranscribe";

export default function CreateStylePage() {
  return (
    <div className="flow-page">
      <AppTopBar backHref="/create" title="見た目の手本を選ぶ" step={{ current: 2, total: 5 }} />
      <StyleAndTranscribe />
    </div>
  );
}
