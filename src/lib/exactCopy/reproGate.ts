import { appendFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { readStoredText, writeStoredText } from "@/lib/referenceStore";
import type { ReferenceTemplate } from "@/lib/editSteps/template";
import type { StyleReferenceFile } from "@/lib/editSteps/ai";
import { referenceIdOf } from "./extract";
import { REPRO_VERSION, TESTS_DIR, describeFinding, hashOf, runReproductionTest, type Finding, type ReproResult } from "./reproTest";

/**
 * 手本の再現テストの門(2026-12-14)。型を使う工程は、必ずここを通った型だけを使う。
 * - 同じ型のテスト結果が残っていれば、それを使う(手本と合っていれば、直した後の型を返す)
 * - 無ければテストする。合わなければ ReproMismatchError を出し、本番の生成に進ませない
 * - 違いを見たうえで進むと決めた時だけ、「違いを承知で進む」の印(acceptMismatch)を付けると進める
 */
export class ReproMismatchError extends Error {
  readonly code = "repro-mismatch";
  constructor(readonly referenceId: string, readonly result: ReproResult) {
    super(mismatchMessage(result));
  }
}

const lastFindings = (result: ReproResult): Finding[] => {
  // 違いが一番少なかった回(その回の型を使う)
  const counts = result.rounds.map((round) => round.findings.filter((f) => f.result === "different").length);
  return result.rounds[counts.lastIndexOf(Math.min(...counts))]?.findings ?? [];
};
export const remainingDifferences = (result: ReproResult): string[] =>
  lastFindings(result).filter((f) => f.result === "different").map(describeFinding);

const mismatchMessage = (result: ReproResult) => {
  const list = remainingDifferences(result);
  return `手本の再現テストが合っていないので、ここで止めました(${result.rounds.length}回試して、違う所が${list.length}つ残っています)。${list.slice(0, 6).join("。")}${list.length > 6 ? `。ほか${list.length - 6}つ` : ""}。「違いを承知で進む」を押すと、この型のまま進めます`;
};

const resultFile = (referenceId: string, hash: string) => path.join(TESTS_DIR, `${referenceId}_${hash}`, "結果.json");
const acceptFile = (referenceId: string, hash: string) => path.join(TESTS_DIR, `${referenceId}_${hash}`, "承知で進む.txt");

export const readResult = async (referenceId: string, hash: string): Promise<ReproResult | null> => {
  try {
    const text = await readStoredText(resultFile(referenceId, hash));
    if (text === null) return null;
    const result = JSON.parse(text) as ReproResult;
    return result.version === REPRO_VERSION ? result : null;
  } catch {
    return null;
  }
};

/** 手本ごとの、最後に止めた型(「違いを承知で進む」を押した時に、どの型の話かを決める)。 */
// 2026-12-22 内藤さん「先行けんて」: 開発中のサーバーでは、画面の道(route)ごとにこのファイルが別々に読まれることがあり、
// 「型を用意する」で止めた型を「違いを承知で進む」の道から見つけられなかった。プロセスで1つに持つ(templateProgress.ts と同じ)。
const shared = globalThis as { __reproStopped?: Map<string, string>; __reproRunning?: Map<string, Promise<ReproResult>>; __reproNotes?: Map<string, string>; __reproRetry?: Set<string> };
const stopped = (shared.__reproStopped ??= new Map<string, string>());
/** 「もう一度直す」を押した型(保存したテストの結果を使わずに、直す流れをもう一度回す)。 */
const retrying = (shared.__reproRetry ??= new Set<string>());
const running = (shared.__reproRunning ??= new Map<string, Promise<ReproResult>>());
const notes = (shared.__reproNotes ??= new Map<string, string>());

/** 工程の説明に書く、再現テストの結果(この手本のテストを通っていなければ無し)。 */
export const reproNoteOf = (referencePath: string): string | undefined => notes.get(referenceIdOf(referencePath));

/** 工程の説明に書く型の話を足す(手で直した型を使う時など)。 */
export const addReproNote = (referencePath: string, text: string): void => {
  const id = referenceIdOf(referencePath);
  const had = notes.get(id);
  // 同じ文は2度足さない(型は工程ごとに読み直すので、同じ説明が何度も付いていた)
  if (had?.split("。").includes(text)) return;
  notes.set(id, had ? `${had}。${text}` : text);
};

/** 再現テストの記録(人が読む物)。1回のテストの組につき1行。 */
/** 仕組みのテスト(vitest)の時は、本物の記録に書かない。 */
const LOG_DIR = process.env.VITEST === "true" ? TESTS_DIR : path.join(process.cwd(), "docs");
export const REPRO_LOG = path.join(LOG_DIR, "reference-test-log.md");
const GENERATION_LOG = path.join(LOG_DIR, "generation-log.md");

const two = (n: number) => String(n).padStart(2, "0");
const clean = (text: string) => text.replace(/\|/g, "/").replace(/\n/g, " ");

const writeLogs = async (result: ReproResult) => {
  const at = new Date(result.at);
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  const left = remainingDifferences(result);
  const fixes = result.rounds.flatMap((round) => round.fixes.map((fix) => `${round.test}回目の後: ${fix}`));
  const rules = [...new Set(lastFindings(result).filter((f) => f.result === "rule").map((f) => `${f.part}の${f.what}(手本 ${f.reference} / 再現 ${f.drawn}。${f.note ?? ""})`))];
  const counts = result.rounds.map((round) => `${round.findings.filter((f) => f.result !== "info").length}か所のうち${round.findings.filter((f) => f.result === "different").length}`);
  const text = [
    `### ${day} ${time} 手本 ${result.referenceId}`,
    "",
    `- テストの回数: ${result.rounds.length}回(違った数: ${counts.map((c, i) => `${i + 1}回目 ${c}`).join("、")})`,
    `- 結果: ${result.status === "match" ? "違う所0" : `違う所${left.length}が残った`}`,
    `- はじめに違った所: ${result.rounds[0].findings.filter((f) => f.result === "different").map(describeFinding).join("、") || "無し"}`,
    `- 直した所: ${fixes.join("、") || "無し"}`,
    `- 残った違い: ${left.join("、") || "無し"}`,
    `- 決まりで手本と違う所: ${rules.join("、") || "無し"}`,
    `- 手本にあって型に無い物: ${result.notInTemplate.join("、") || "無し"}`,
    `- Gemini ${result.usage.calls}回・約${result.usage.yen}円、${result.seconds}秒`,
    "",
  ].map((line) => line.replace(/\n/g, " ")).join("\n");
  const had = await readFile(REPRO_LOG, "utf8").catch(() => "");
  if (!had) await writeFile(REPRO_LOG, "# 手本の再現テストの記録\n\n型を作った後、本番の生成に入る前のテスト(手本の動画を素材に、手本と同じ物を描いて比べる)の結果。アプリが自動で足す。\n\n");
  await appendFile(REPRO_LOG, `${text}\n`);
  // 生成の記録の「本数に数えない作業」に1行(表は1本1行なので、表には足さない)
  const log = await readFile(GENERATION_LOG, "utf8").catch(() => "");
  const heading = "\n## 記録\n";
  const index = log.indexOf(heading);
  if (index < 0) return;
  const line = `- ${day} ${time}: 手本の再現テスト(手本 ${result.referenceId}) ${result.rounds.length}回。${result.status === "match" ? "違う所0" : `違う所${left.length}が残った`}・直した所${fixes.length}。Gemini ${result.usage.calls}回・約${result.usage.yen}円・${result.seconds}秒。中身は [reference-test-log.md](reference-test-log.md)`;
  await writeFile(GENERATION_LOG, `${log.slice(0, index).replace(/\n*$/, "\n")}${clean(line)}\n${log.slice(index)}`);
};

/** サーバーで絵を描けるか(本番のサーバーにはブラウザが入っていないので、テストできない)。 */
const canDraw = () => process.env.NODE_ENV !== "production";

/** 再現テストの結果と、「違いを承知で進む」の印があるか(テストできない時は result が null)。止めない。 */
export type ReproOutcome = { result: ReproResult | null; accepted: boolean; hash: string };

export const testReproduction = async (template: ReferenceTemplate, file: StyleReferenceFile, referencePath: string): Promise<ReproOutcome> => {
  const id = referenceIdOf(referencePath);
  const hash = hashOf(template);
  if (file.kind !== "video") {
    notes.set(id, "再現テストは、動画ファイルの手本だけ(この手本ではしていません)");
    return { result: null, accepted: false, hash };
  }
  const key = `${id}_${hash}`;
  let result = retrying.has(key) ? null : await readResult(id, hash);
  // 本番のサーバーは絵を描けないので、保存してある結果(手元・リポジトリ・R2)だけ使う(2026-12-16)
  if (!result && !canDraw()) {
    notes.set(id, "この環境では絵を描けないので、再現テストをしていません(保存した結果もありません)");
    return { result: null, accepted: false, hash };
  }
  if (!result) {
    const task =
      running.get(key) ??
      (async () => {
        const made = await runReproductionTest({ template, file, referencePath });
        await writeLogs(made).catch((error: unknown) => console.warn("[再現テスト] 記録を書けませんでした", error));
        return made;
      })().finally(() => {
        running.delete(key);
        retrying.delete(key);
      });
    running.set(key, task);
    result = await task;
  }
  const accepted = result.status !== "match" && (await readStoredText(acceptFile(id, hash))) !== null;
  return { result, accepted, hash };
};

/** テストの結果から、通った型を返す。合わず、承知の印も無ければ ReproMismatchError。 */
export const gateOf = (outcome: ReproOutcome, template: ReferenceTemplate, referencePath: string): ReferenceTemplate => {
  const id = referenceIdOf(referencePath);
  const { result, accepted, hash } = outcome;
  if (!result) return template;
  const left = remainingDifferences(result);
  if (result.status === "match") {
    notes.set(id, `手本の再現テスト: ${result.rounds.length}回で、手本と違う所が0になりました`);
    return result.template;
  }
  if (accepted) {
    notes.set(id, `手本の再現テスト: 違う所が${left.length}つ残ったまま、承知のうえで進めました(${left.join("、")})`);
    return result.template;
  }
  stopped.set(id, hash);
  throw new ReproMismatchError(id, result);
};

/** 再現テストを通った型を返す。合わなければ ReproMismatchError。 */
export const passReproduction = async (template: ReferenceTemplate, file: StyleReferenceFile, referencePath: string): Promise<ReferenceTemplate> =>
  gateOf(await testReproduction(template, file, referencePath), template, referencePath);

/**
 * 再現テストで直した型を、次の土台として使う時(2026-12-21 型を育てる形)。直した型にもテストの結果を引き継ぐ
 * (同じ型をもう一度テストしない)。直す前の型に「違いを承知で進む」の印があれば、残った違いが増えていない時だけ引き継ぐ。
 */
export const adoptResult = async (referenceId: string, template: ReferenceTemplate, from: ReproResult, fromAccepted: boolean): Promise<void> => {
  const hash = hashOf(template);
  if (await readResult(referenceId, hash)) return;
  const counts = from.rounds.map((round) => round.findings.filter((f) => f.result === "different").length);
  const best = from.rounds[counts.lastIndexOf(Math.min(...counts))];
  const adopted: ReproResult = { ...from, rounds: best ? [best] : [], template };
  await writeStoredText(resultFile(referenceId, hash), JSON.stringify(adopted, null, 1));
  if (fromAccepted && from.status !== "match")
    await writeStoredText(acceptFile(referenceId, hash), `${new Date().toISOString()}\n(直す前の型の印を引き継いだ)\n${remainingDifferences(adopted).join("\n")}\n`);
};

/** 「違いを承知で進む」の印を付ける。テストで止まっている型だけ。 */
export const acceptMismatch = async (referencePath: string): Promise<boolean> => {
  const id = referenceIdOf(referencePath);
  const hash = stopped.get(id);
  const result = hash ? await readResult(id, hash) : null;
  if (!hash || !result) return false;
  await writeStoredText(acceptFile(id, hash), `${new Date().toISOString()}\n${remainingDifferences(result).join("\n")}\n`);
  const at = new Date();
  await appendFile(REPRO_LOG, `- ${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} 手本 ${id}: 残った違い${remainingDifferences(result).length}つを承知で、本番に進めた\n\n`).catch(() => undefined);
  return true;
};

/**
 * 「もう一度直す」(2026-12-29 内藤さん「全く治せない」): 止まった型の保存したテストの結果を使わず、次に型を用意する時に
 * 直す流れ(描いて比べる→直す、最大6回)をもう一度回す。前の結果は「結果.前.<日時>.json」に残す。絵を描けない環境では使えない。
 */
export const retryReproduction = async (referencePath: string): Promise<boolean> => {
  const id = referenceIdOf(referencePath);
  const hash = stopped.get(id);
  if (!hash || !canDraw()) return false;
  const before = await readStoredText(resultFile(id, hash));
  if (before !== null) await writeFile(path.join(TESTS_DIR, `${id}_${hash}`, `結果.前.${new Date().toISOString().replace(/[:.]/g, "-")}.json`), before);
  retrying.add(`${id}_${hash}`);
  stopped.delete(id);
  return true;
};
