import { existsSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { RenderInternals } from "@remotion/renderer";
import { z } from "zod";
import type { EditableState, ReviseEditInput, ReviseEditResult } from "@/lib/gemini/reviseEdit";
import { REFERENCE_STORE_DIR } from "@/lib/referenceStore";
import { SFX_PRESETS } from "@/components/editor/audioPresets";
import { runRound } from "./claudeCall";
import { FIELDS_OF, TARGETS, answerSchema, applyPatches, describeChanges, type ReviseAnswer } from "./revisePatch";

/**
 * ローカルモード(LOCAL_GEN=1)の「AIに修正を頼む」(2026-12-30 MASAKIさんの指示・ピース経由)。
 * - 生成の工程と同じ共通部品(claude -p。claudeCall.ts)で直す。失敗しても Gemini には切り替えない
 * - クロードには「どの番号の、どの項目を、何に変えるか」だけを答えさせ、当てはめはプログラム(revisePatch.ts)
 * - 変えた点の一覧は、直す前と後の実際の差から作る。出来ない依頼は変えずに「この修正は出来ません」と理由を返す
 * - 手本は動画の代わりに、型の数字と、型作りの時の手本の場面(再現テストの文言の時刻)の静止画を渡す。無ければ手本なしで直す
 * - 答えの形が崩れた・時間切れ・未ログイン・利用枠切れの時は、例外で返す(画面は編集内容を変えずに、次にすることを出す)
 */

const ROOT = process.cwd();
const LOCAL_DIR = path.join(ROOT, "data", "local-gen");
const TIMEOUT_MS = 5 * 60 * 1000;

const SYSTEM_PROMPT =
  "あなたはショート動画の編集者です。今の編集内容の一覧と直しの依頼を読み、決められた答えの形(JSON)だけで答えてください。" +
  "答えるのは「どの物の何番の、どの項目を、何に変えるか」だけです。編集内容の全部を書き直さないでください。" +
  "道具は読み取り(Read・Glob・Grep)だけ使えます。手本の静止画は同じフォルダーの画像ファイルで、Read で見られます。";

export type ReviseLocalInput = ReviseEditInput & { referencePath?: string | null; videoPath?: string | null; runner?: Parameters<typeof runRound>[0]["runner"] };

const idOf = (file: string) => path.basename(file.split("?")[0], path.extname(file.split("?")[0]));

/** カット動画に付いた、まだ確認が済んでいない言葉(書き出しを止める印と同じ物)。ここでは直さない・消さない。 */
export const heldWordsOf = (videoPath: string | null | undefined): string[] => {
  if (!videoPath) return [];
  const indexFile = path.join(LOCAL_DIR, "index.json");
  const index = existsSync(indexFile) ? (JSON.parse(readFileSync(indexFile, "utf8")) as Record<string, string>) : {};
  const id = index[idOf(videoPath)] ?? idOf(videoPath);
  const marksFile = path.join(LOCAL_DIR, "rounds", id, "round2_marks.json");
  if (!existsSync(marksFile)) return [];
  const marks = JSON.parse(readFileSync(marksFile, "utf8")) as { blocked?: string[] };
  const confirmedFile = path.join(LOCAL_DIR, "rounds", id, "confirmed.json");
  const confirmed = existsSync(confirmedFile) ? ((JSON.parse(readFileSync(confirmedFile, "utf8")) as { words?: string[] }).words ?? []) : [];
  const words = (marks.blocked ?? []).flatMap((mark) => [...mark.matchAll(/「([^」]+)」/g)].map((m) => m[1]));
  return [...new Set(words)].filter((word) => !confirmed.includes(word));
};

/** 型の数字(ローカルで作った今の型)。無ければ null。 */
const templateOf = (referencePath: string): unknown | null => {
  const file = path.join(REFERENCE_STORE_DIR, "grown-templates", `local_${idOf(referencePath)}`, "current.json");
  if (!existsSync(file)) return null;
  return (JSON.parse(readFileSync(file, "utf8")) as { template?: unknown }).template ?? null;
};

/** 型作りの時の手本の場面(再現テストの文言の時刻)を静止画にして、workDir に置く。無ければ空。 */
const referenceStills = async (referencePath: string, workDir: string): Promise<{ file: string; seconds: number; text: string }[]> => {
  const wordsFile = path.join(REFERENCE_STORE_DIR, "tests", `local_${idOf(referencePath)}_文言_v1.json`);
  const video = path.join(ROOT, "public", referencePath);
  if (!existsSync(wordsFile) || !existsSync(video)) return [];
  const items = JSON.parse(readFileSync(wordsFile, "utf8")) as { seconds: number; part?: string; text?: string }[];
  const bySecond = new Map<number, string[]>();
  for (const item of items) bySecond.set(item.seconds, [...(bySecond.get(item.seconds) ?? []), `${item.part ?? ""}:${(item.text ?? "").replace(/\n/g, "/")}`]);
  const seconds = [...bySecond.keys()].sort((a, b) => a - b);
  const step = Math.max(1, Math.ceil(seconds.length / 8));
  const chosen = seconds.filter((_, i) => i % step === 0).slice(0, 8);
  const out: { file: string; seconds: number; text: string }[] = [];
  for (const [i, at] of chosen.entries()) {
    const file = `手本${i + 1}.jpg`;
    await RenderInternals.callFf({
      bin: "ffmpeg",
      args: ["-v", "error", "-y", "-ss", String(at), "-i", video, "-frames:v", "1", "-vf", "scale=540:-2", path.join(workDir, file)],
      indent: false,
      logLevel: "error",
      binariesDirectory: null,
      cancelSignal: undefined,
    }).catch(() => null);
    if (existsSync(path.join(workDir, file))) out.push({ file, seconds: at, text: (bySecond.get(at) ?? []).join(" / ").slice(0, 120) });
  }
  return out;
};

const r = (n: unknown) => (typeof n === "number" ? Math.round(n * 100) / 100 : n);
const brief = (item: Record<string, unknown>, keys: string[]) =>
  keys.flatMap((key) => (item[key] === undefined ? [] : [`${key}=${typeof item[key] === "string" ? JSON.stringify(item[key]) : JSON.stringify(r(item[key]))}`])).join(" ");

/** 今の編集内容を、番号付きの一覧にする(クロードはこの番号で指す)。 */
export const listingOf = (state: EditableState): string => {
  const lines: string[] = [];
  lines.push("【字幕】(target=字幕。番号=場面の番号。秒は元の動画の秒)");
  state.clips.forEach((clip, i) => {
    lines.push(`字幕${i + 1}: ${brief(clip as Record<string, unknown>, ["caption", "startFromSeconds", "durationInSeconds", "captionAnimation", "emphasisWords", "zoom"])}`);
    (clip.overlays as Record<string, unknown>[] | undefined)?.forEach((o, j) => lines.push(`  場面の文字 ${i + 1}-${j + 1}: ${brief(o, ["text", "startOffsetSeconds", "durationInSeconds", "xPercent", "yPercent", "fontSizePx", "color"])}`));
    (clip.images as Record<string, unknown>[] | undefined)?.forEach((o, j) => lines.push(`  場面の画像 ${i + 1}-${j + 1}: ${brief(o, ["startOffsetSeconds", "durationInSeconds", "xPercent", "yPercent", "widthPercent"])}`));
  });
  lines.push("", "【画面の文字】(target=画面の文字。題・サブタイトル・番号・項目の名前・締めの文など、動画全体に出す文字。秒は動画の先頭から)");
  (state.globalOverlays as Record<string, unknown>[]).forEach((o, i) =>
    lines.push(`画面の文字${i + 1}: ${brief(o, ["text", "startOffsetSeconds", "durationInSeconds", "xPercent", "yPercent", "fontSizePx", "color", "strokeColor", "backgroundColor", "fontFamily", "tag"])}`)
  );
  lines.push("", "【画像】(target=画像)");
  (state.globalImages as Record<string, unknown>[]).forEach((o, i) => lines.push(`画像${i + 1}: ${brief(o, ["startOffsetSeconds", "durationInSeconds", "xPercent", "yPercent", "widthPercent", "heightPercent"])}`));
  lines.push("", "【枠】(target=枠。ランキングの枠・カード・帯・丸)");
  ((state.globalShapes ?? []) as Record<string, unknown>[]).forEach((o, i) =>
    lines.push(`枠${i + 1}: ${brief(o, ["kind", "startOffsetSeconds", "durationInSeconds", "xPercent", "yPercent", "widthPercent", "heightPercent", "borderColor", "fillColor", "decorative"])}`)
  );
  lines.push("", "【効果音】(target=効果音。秒は動画の先頭から)");
  state.sfx.forEach((s, i) => lines.push(`効果音${i + 1}: ${brief(s as Record<string, unknown>, ["label", "startFromSeconds", "volume", "isNarration"])}`));
  lines.push("", `【冒頭の見出し】${state.hook ? JSON.stringify(state.hook) : "なし"}`, `【締め】${state.cta ? JSON.stringify(state.cta) : "なし"}`, `【全体】${JSON.stringify({ ...state.theme, primaryColor: undefined })}`);
  return lines.join("\n");
};

const promptOf = (input: ReviseLocalInput, extras: { template: unknown | null; stills: { file: string; seconds: number; text: string }[]; heldWords: string[] }) =>
  `
## これは「直し」です(作り直しではありません)
今の編集内容は、もうできあがっている動画です。依頼に書かれた所だけを直してください。依頼に無い所は1つも変えないでください。
依頼が曖昧な時(「テンポを良くして」など)は、一番自然な読み方で、少しだけ直してください。

## 直しの依頼
${input.instruction}
${input.selectedClipId !== null ? `(利用者は今、字幕${input.selectedClipId + 1}(場面${input.selectedClipId + 1})を選んでいます。「この場面」「ここ」はこの場面です)` : ""}

## 答え方
- patches に、1つの直しを1行ずつ書く: target(物の種類)・number(何番か。1から)・op・field(項目)・value(新しい値)
  - op=set: 項目を変える。op=remove: 物を消す(field を書くと、その項目だけ消す。寄りをやめる時は target=字幕・field=zoom)
  - op=add: 新しく足す。効果音は value=用意した音の名前・seconds=鳴らす秒。画面の文字・枠は number=1 にして、item に中身を書く
    (画面の文字: text・startOffsetSeconds・durationInSeconds・xPercent・yPercent・fontSizePx・color・strokeColor・backgroundColor。
     枠: kind(rect=角の丸い四角 / circle=丸)・startOffsetSeconds・durationInSeconds・xPercent・yPercent・widthPercent・heightPercent・borderColor・borderWidthPx・fillColor・fillOpacity。
     丸(circle)は widthPercent が直径(画面の幅に対する%)で、heightPercent は使わない。秒は動画の先頭から。位置は物の中心。手本の型の数字があれば、似た物の位置・大きさ・色に合わせる。1回で足すのは12個まで)
  - 場面の文字・場面の画像は number=場面の番号、subNumber=その場面の中の何番目か
  - 変えてよい項目: ${TARGETS.map((target) => `${target}(${FIELDS_OF[target].join("・")})`).join(" / ")}
  - 数の項目は数で。xPercent・yPercent は 0〜100(物の中心)、fontSizePx は 20〜220。色は #RRGGBB。emphasisWords は言葉を「、」でつなぐ
  - 足せるのは効果音・画面の文字・枠(四角・丸)だけ。新しい絵・写真・場面は足さない。画像の中身(src)は変えない。依頼に無い物は足さない
- cannot に、出来ない依頼を書く(request=依頼のその部分・reason=理由)。例: 声の調子・話し方を変える、BGMを聞き分ける・選ぶ、新しい絵や写真を作る、
  映っている物を動かす・消す、元の動画に無い場面を足す。出来ない依頼は、patches に何も書かない
- 字幕の色は話す人ごとに決まっているので変えない(全体の primaryColor は項目に無い)
${extras.heldWords.length > 0 ? `- 次の言葉は人の確認待ちなので、この言葉を含む字幕・文字は変えない・消さない: ${extras.heldWords.join("、")}` : ""}
- 用意した効果音の名前: ${SFX_PRESETS.slice(0, 60).map((p) => `${p.id}(${p.label})`).join(", ")}

## 手本
${
  extras.template || extras.stills.length > 0
    ? `${extras.template ? `手本から作った型の数字(位置・大きさは % と px。手本が全て。依頼された所を直す時の見本にする。依頼に無い所を型に合わせて変えない):\n${JSON.stringify(extras.template).slice(0, 8000)}\n` : ""}${
        extras.stills.length > 0 ? `手本の場面の静止画(同じフォルダー):\n${extras.stills.map((still) => `[絵: ${still.file}] 手本の${still.seconds}秒 ${still.text}`).join("\n")}` : ""
      }`
    : "手本はありません。"
}

## 今の編集内容
${listingOf(input.state)}
`.trim();

/** claude -p の失敗の文から、画面に出す「何が起きたか・次にすること」を作る。 */
export const friendlyFailure = (problems: string[]): string => {
  const text = problems.join(" ");
  if (/時間切れ/.test(text)) return "AIの答えが時間内に返りませんでした(5分)。編集内容は変えていません。依頼を短く分けて、もう一度「頼む」を押してください";
  if (/not logged in|log ?in|login|authenticat|invalid api key|\/login|ログイン/i.test(text))
    return "Claude Code にログインしていません。編集内容は変えていません。ターミナルで claude を開いてログインしてから、もう一度「頼む」を押してください";
  if (/usage limit|limit reached|rate limit|quota|上限|利用枠|5-hour|weekly limit/i.test(text))
    return "Claude Code の利用枠が切れています。編集内容は変えていません。枠が戻る時刻(Claude Code に出ます)の後に、もう一度「頼む」を押してください";
  if (/答えの形/.test(text)) return "AIの答えの形が崩れていたので、当てはめませんでした。編集内容は変えていません。もう一度「頼む」を押してください(続く時は、依頼を短く分けてください)";
  if (/claude が見つかりません/.test(text)) return "Claude Code が見つかりません。編集内容は変えていません。Claude Code を入れてから、もう一度「頼む」を押してください";
  return `AIに直しを頼めませんでした。編集内容は変えていません。もう一度「頼む」を押してください(${text.slice(0, 120)})`;
};

export const reviseEditLocal = async (input: ReviseLocalInput): Promise<ReviseEditResult> => {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "");
  const workDir = path.join(LOCAL_DIR, "revise", `${stamp}_${Math.random().toString(36).slice(2, 8)}`);
  await mkdir(workDir, { recursive: true });
  const heldWords = heldWordsOf(input.videoPath);
  const template = input.referencePath ? templateOf(input.referencePath) : null;
  const stills = input.referencePath ? await referenceStills(input.referencePath, workDir).catch(() => []) : [];
  const result = await runRound<ReviseAnswer>({
    name: "revise",
    prompt: promptOf(input, { template, stills, heldWords }),
    schema: answerSchema,
    jsonSchema: z.toJSONSchema(answerSchema, { target: "draft-7" }),
    systemPrompt: SYSTEM_PROMPT,
    workDir,
    maxTries: 1,
    timeoutMs: TIMEOUT_MS,
    runner: input.runner,
  });
  console.info(`[ローカル] AIに修正を頼む: claude -p ${result.tries}回・${result.seconds}秒・${workDir}`);
  if (!result.answer) throw new Error(friendlyFailure(result.problems));
  const applied = applyPatches(input.state, result.answer, { heldWords, videoDurationInSeconds: input.videoDurationInSeconds });
  const diff = describeChanges(input.state, applied.state);
  const head = template || stills.length > 0 ? [] : ["(手本は見せずに直しました)"];
  const cannot = result.answer.cannot.map((item) => `この修正は出来ません: ${item.request}(${item.reason})`);
  const skipped = applied.rejected.map((line) => `当てはめなかった所: ${line}`);
  return {
    changes: [...head, ...diff, ...cannot, ...skipped, ...(diff.length === 0 && cannot.length === 0 ? ["変わる物はありません"] : [])],
    state: applied.state,
  };
};
