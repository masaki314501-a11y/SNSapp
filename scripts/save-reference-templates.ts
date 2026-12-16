/**
 * 手元で合格した手本の型を、本番へ持っていく置き場(data/reference-saved/)へ写す(2026-12-16)。
 * 写す物: 再現テストで違う所が0になった型(または「違いを承知で進む」を押した型)と、その結果・読んだ文言。
 * 型のプレビュー画面で手で直して保存した型(edited-templates/)も写す。
 * 使い方: npx vite-node -c vitest.config.ts scripts/save-reference-templates.ts
 * 写した後は data/reference-saved/ と、型が使う public/audio/exact-sfx/<手本>/ をコミットする(本番はgitの中身で動く)。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { REFERENCE_SEED_DIR, REFERENCE_STORE_DIR } from "@/lib/referenceStore";
import { hashOf } from "@/lib/exactCopy/reproTest";

const templatesDir = path.join(REFERENCE_STORE_DIR, "sns-exact-copy-templates");
const versionOf = (file: string) => Number(file.match(/^v(\d+)_/)?.[1] ?? 0);
const files = existsSync(templatesDir) ? readdirSync(templatesDir).filter((file) => file.endsWith(".json")) : [];
const latest = Math.max(0, ...files.map(versionOf));
const copy = (rel: string) => {
  const to = path.join(REFERENCE_SEED_DIR, rel);
  mkdirSync(path.dirname(to), { recursive: true });
  copyFileSync(path.join(REFERENCE_STORE_DIR, rel), to);
};

for (const file of files.filter((name) => versionOf(name) === latest)) {
  const id = file.match(/_([0-9a-f]{32})_/)?.[1];
  if (!id) continue;
  const template = JSON.parse(readFileSync(path.join(templatesDir, file), "utf8")) as Record<string, unknown>;
  delete template.extractNote;
  const folder = `tests/${id}_${hashOf(template as never)}`;
  const resultRel = `${folder}/結果.json`;
  const result = existsSync(path.join(REFERENCE_STORE_DIR, resultRel)) ? (JSON.parse(readFileSync(path.join(REFERENCE_STORE_DIR, resultRel), "utf8")) as { status?: string }) : null;
  const accepted = existsSync(path.join(REFERENCE_STORE_DIR, folder, "承知で進む.txt"));
  if (!result || (result.status !== "match" && !accepted)) {
    console.log(`写さない ${file}(再現テストを通っていない)`);
    continue;
  }
  copy(`sns-exact-copy-templates/${file}`);
  copy(resultRel);
  if (accepted && result.status !== "match") copy(`${folder}/承知で進む.txt`);
  for (const texts of readdirSync(path.join(REFERENCE_STORE_DIR, "tests")).filter((name) => name.startsWith(`${id}_文言_`))) copy(`tests/${texts}`);
  console.log(`写した ${file}(${result.status === "match" ? "違い0" : "承知で進む"})`);
}

// 型のプレビュー画面で手で直して保存した型(2026-12-16)
const editedDir = path.join(REFERENCE_STORE_DIR, "edited-templates");
for (const file of existsSync(editedDir) ? readdirSync(editedDir).filter((name) => name.endsWith(".json")) : []) {
  copy(`edited-templates/${file}`);
  console.log(`写した 手で直した型 ${file}`);
}
