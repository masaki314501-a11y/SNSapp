/**
 * 1つの型だけ、手本の再現テストを流す(2026-12-29 ピース: ローカルの型の違う所を分ける・直しは2回まで)。
 * 使い方: LOCAL_GEN=1 LOCAL_TEMPLATE=1 npx vite-node --config vitest.config.ts scripts/local/run-repro.ts -- <型 .json(current.json か型そのもの)> <手本の動画(public/videos/<名前>.mp4)> <結果の写しのフォルダー>
 * 結果は写しのフォルダーに書く。テストは TESTS_DIR/<手本>_<型の印>/ にも書くので、同じ型の前の結果があれば、流した後に元へ戻す
 * (12/29: Gemini の型を流し直した時に、生成の門が使う結果を上書きした。門は結果の中の型を使うので、生成が変わってしまう)。
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { hashOf, runReproductionTest, TESTS_DIR } from "@/lib/exactCopy/reproTest";
import { referenceIdOf } from "@/lib/exactCopy/extract";
import type { ReferenceTemplate } from "@/lib/editSteps/template";

const [templateFile, referencePath, outDir] = process.argv.slice(2).filter((a) => a !== "--");
const raw = JSON.parse(await readFile(templateFile, "utf8"));
const template = (raw.template ?? raw) as ReferenceTemplate;
const stored = path.join(TESTS_DIR, `${referenceIdOf(referencePath)}_${hashOf(template)}`);
const keep = existsSync(stored) ? path.join(os.tmpdir(), `repro-keep-${Date.now()}`) : null;
if (keep) await cp(stored, keep, { recursive: true });
const started = Date.now();
const result = await runReproductionTest({ template, file: { absolutePath: path.resolve(referencePath), mimeType: "video/mp4", kind: "video" }, referencePath: path.resolve(referencePath) });
if (keep) {
  await cp(stored, path.join(outDir, "テストの書いた物"), { recursive: true });
  await rm(stored, { recursive: true, force: true });
  await cp(keep, stored, { recursive: true });
  await rm(keep, { recursive: true, force: true });
}
await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, "結果.json"), JSON.stringify(result, null, 1));
const counts = result.rounds.map((round) => round.findings.filter((f) => f.result === "different").length);
const last = result.rounds[result.rounds.length - 1]?.findings ?? [];
console.log(JSON.stringify({ hash: hashOf(template), status: result.status, counts, seconds: Math.round((Date.now() - started) / 1000), different: last.filter((f) => f.result === "different").map((f) => `${f.part} ${f.what}(手本 ${f.reference} / 描いた ${f.drawn})`), strays: last.filter((f) => f.note?.startsWith("測る誤差: ほかの枠と離れた")).map((f) => `${f.part} ${f.what}`) }));
