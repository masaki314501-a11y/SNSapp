import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * ローカルだけの生成の素材の引き方(2026-12-29 手順9)。
 * - 比べる元の一覧(data/local-gen/baseline.json)にある物は、そこから(型は、Gemini 版のプロジェクトの手本の名前で、保存の型を探す)
 * - アプリから入れた物は data/local-gen/sources/<id>.json から(型は、アプリが使った型をそのまま書いておく)
 */
export type LocalSource = { id: string; material: string; reference: string; template: Record<string, unknown> | null };

const ROOT = process.cwd();
const readJson = (file: string) => JSON.parse(readFileSync(path.join(ROOT, file), "utf8"));
const TEMPLATE_DIR = "data/reference-templates/sns-exact-copy-templates";

export const sourceOf = (id: string): LocalSource => {
  const own = path.join("data", "local-gen", "sources", `${id}.json`);
  if (existsSync(path.join(ROOT, own))) return readJson(own) as LocalSource;
  const item = (readJson("data/local-gen/baseline.json").items as { id: string; material: string; reference: string; project: string }[]).find((i) => i.id === id);
  if (!item) throw new Error(`ローカルだけの生成: 素材「${id}」が、比べる元の一覧にも sources にもありません`);
  const project = readJson(item.project);
  const referenceId = path.parse(project.styleReferences?.[0]?.path ?? "").name;
  // Gemini で作って保存した型(名前の頭が v の物。ローカルで作った型 local_ は、アプリから入れた素材の時だけ使う)
  const files = readdirSync(path.join(ROOT, TEMPLATE_DIR)).filter((f) => f.startsWith("v") && f.includes(referenceId)).sort();
  return { id, material: item.material, reference: item.reference, template: files.length ? readJson(path.join(TEMPLATE_DIR, files[files.length - 1])) : null };
};
