import { AppTopBar } from "@/components/AppTopBar";
import { TemplateEditor } from "./TemplateEditor";

/** 型のプレビューと、手で直す画面(2026-12-16 内藤さん)。?ref= に見た目の手本の場所を入れて開く。 */
export default async function TemplatePage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { ref } = await searchParams;
  const referencePath = typeof ref === "string" ? ref : "";
  return (
    <div className="flow-page">
      <AppTopBar backHref="/" backLabel="3 型を作る に戻る" backIcon="home" title="型を見る・直す" phase="入れる" />
      <TemplateEditor referencePath={referencePath} />
    </div>
  );
}
