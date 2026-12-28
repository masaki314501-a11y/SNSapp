/**
 * 各ジャンルのカット動画に、同じジャンルの「動画食わせた」(手本)を渡し、工程ごとの画面で工程を1から順に1つずつ実行して書き出す(2026-12-04 から工程は10個。2026-12-15 からトップの入れる画面で手本動画とカット動画を入れて「作る」を押す。工程1〜7は画面が無く、続けて自動で実行されるので、結果ができるのを待つだけ)。
 * 確かめ役の判断は待たない(工程8・10・14と書き出し後の様子は review/ に残すだけ)。
 * 動かす物: localhost:3000 のアプリと、確かめ用のブラウザ(CDP 127.0.0.1:9333)。
 *
 * 使い方: [環境変数] npx vite-node --config vitest.config.ts scripts/regenerate-steps.ts -- <素材のフォルダー> <記録の出力先.json>
 *   GEN_STAGE  … 段階の名前。あれば docs/generation-log.md に1本1行を足す
 *   EC_TAG     … 出力の名前の後ろに付ける印
 *   ONLY       … 名前にこの文字を含むジャンルだけ作る
 *   FROM_STEP / FROM_PROJECT … 費用を下げる作り直し(2026-12-02 内藤さん)。前の回のプロジェクト(書き出しと一緒に保存した .json。
 *     ジャンル名が入った物)を読み込み、工程 FROM_STEP から作り直す。工程 FROM_STEP より前は、前の回の結果をそのまま使う。
 *     FROM_STEP=(工程の数+1。今は11) は、工程を実行せず(AIを使わず)、前の回のプロジェクトを書き出しだけし直す(描き方だけを直した時)。
 *     FROM_PROJECT はファイルかフォルダー(フォルダーなら、中からジャンル名を含む .json を選ぶ)。
 *     どこを直したらどの工程から作り直すかは docs/regenerate-from-step.md の表を見る(直しが効く、いちばん前の工程から始める)。
 * 途中の工程で失敗した時は、5分おいて、止まった工程から続ける(はじめからは作り直さない)。
 */
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import sharp from "sharp";
import { buildStandardVideoProps, type VideoProject } from "@/lib/videoProject";
import { EDIT_STEPS, isAutoStep, stepOfKind } from "@/lib/editSteps/steps";
import { dropResultsFrom } from "@/lib/editSteps/client";

const args = process.argv.filter((a) => a !== "--");
const ROOT = args[args.length - 2];
const LOG = args[args.length - 1];
const DIR = path.dirname(LOG);
const REV = path.join(DIR, "review");
const BASE = "http://localhost:3000";
const LAST = EDIT_STEPS.length;
const REVIEW_STEPS = [stepOfKind(8), stepOfKind(10), stepOfKind(14)];
const MAX_REDO = 2;
/** ローカルだけの生成で書き出しを止めた時の文(src/lib/local/localMode.ts の localExportBlock) */
const LOCAL_BLOCK = "書き出しを止めました(ローカルだけの生成";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const C = "/Users/naito/SNSapp/node_modules/@remotion/compositor-darwin-arm64";
const fenv = { ...process.env, DYLD_LIBRARY_PATH: C };

const MEDIA = /\.(mp4|mov|png|jpe?g|webp)$/i;
const listMedia = async (dir: string) =>
  (await readdir(dir).catch(() => [] as string[])).filter((f) => MEDIA.test(f) && !f.startsWith(".")).sort().map((f) => path.join(dir, f));

// ---- 確かめ用ブラウザ(CDP) ----
const list = (await (await fetch("http://127.0.0.1:9333/json")).json()) as { type: string; webSocketDebuggerUrl: string }[];
const ws = new WebSocket(list.find((t) => t.type === "page")!.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const wait = new Map<number, (d: unknown) => void>();
ws.onmessage = (m) => {
  const d = JSON.parse(String(m.data));
  if (d.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: true });
  if (d.id && wait.has(d.id)) { wait.get(d.id)!(d); wait.delete(d.id); }
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const send = (method: string, params: object = {}): Promise<any> =>
  new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ev = async (e: string): Promise<any> => (await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true })).result?.result?.value;
/** ボタンの文字がちょうど label の物を押す(「実行」と「工程9からやり直す」等を取り違えないように)。 */
const clickExact = (label: string) =>
  ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(label)}&&!b.disabled);if(!b)return 'なし';b.click();return 'ok'})()`);
const waitFor = async (cond: string, ms: number) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(cond)) return true; await sleep(2000); } return false; };
await send("Page.enable");
await send("DOM.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 416, height: 900, deviceScaleFactor: 1, mobile: true });
const loadProject = async () => JSON.parse(await ev(`localStorage.getItem('sns-app:video-project:v1')`)) as VideoProject;

/**
 * 入れる画面(トップ)の2つの枠に手本動画とカット動画を入れ、「作る」で工程1のページまで進める
 * (2026-12-15 から、前の「動画を選ぶ」「見た目の手本を選ぶ」「工程を始める前に」の3画面は1画面になった)。
 */
const prepare = async (cutVideo: string, reference: string) => {
  await send("Page.navigate", { url: `${BASE}/` }); await sleep(5000);
  await ev(`localStorage.removeItem('sns-app:video-project:v1')`);
  await send("Page.reload"); await sleep(5000);
  // 枠は 手本動画・作る動画 の順
  const doc = await send("DOM.getDocument", { depth: -1, pierce: true });
  const q = await send("DOM.querySelectorAll", { nodeId: doc.result.root.nodeId, selector: "input[type=file]" });
  const [referenceInput, sourceInput] = q.result.nodeIds;
  await send("DOM.setFileInputFiles", { nodeId: referenceInput, files: [reference] });
  await send("DOM.setFileInputFiles", { nodeId: sourceInput, files: [cutVideo] });
  if (!(await waitFor(`[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='作る'&&!b.disabled)`, 900000)))
    throw new Error("動画か手本を読み込めませんでした");
  await sleep(2000);
  await clickExact("作る");
  if (!(await waitFor(`location.pathname==='/create/steps/1'`, 60000))) throw new Error(`工程ごとの画面に進めませんでした(${await ev("location.pathname")})`);
  const refCount = await ev(`JSON.parse(localStorage.getItem('sns-app:video-project:v1')).styleReferences?.length ?? 0`);
  if (refCount !== 1) throw new Error(`手本の数が合いません(入った${refCount})`);
};

const TRANSIENT = /時間がかかりすぎ|時間切れ|timeout|ECONNRESET|fetch failed|40分で終わりません|混み合|UNAVAILABLE|503|チャージ|残高|quota|RESOURCE_EXHAUSTED/i;

/**
 * 自動の工程(工程1〜7。2026-12-15 から画面が無く、/create/steps/<番号> を開くと続けて自動で実行される)の、step の結果ができるまで待つ。
 * AIの不調で止まった時は、5分おいてページを開き直す(止まった工程から続きを実行する)。
 */
const waitAutoStep = async (step: number) => {
  const hasResult = `!!JSON.parse(localStorage.getItem('sns-app:video-project:v1')||'{}').editSteps?.results?.[${step}]`;
  for (let attempt = 0; ; attempt++) {
    const path = String(await ev("location.pathname"));
    const onAutoPage = /^\/create\/steps\/(\d+)$/.test(path) && isAutoStep(Number(path.split("/").pop()));
    if (!(await ev(hasResult)) && !onAutoPage) {
      await send("Page.navigate", { url: `${BASE}/create/steps/${step}` }); await sleep(5000);
    }
    const ok = await waitFor(`${hasResult}||!!document.querySelector('.badge-pill.danger')`, 40 * 60 * 1000);
    await sleep(1500);
    if (ok && (await ev(hasResult))) return;
    const message = String(await ev(`document.querySelector('.badge-pill.danger')?.innerText||''`)) || `工程${step}が40分で終わりませんでした`;
    if (!TRANSIENT.test(message) || attempt >= 11) throw new Error(`工程${step}で止まりました: ${message}`);
    console.log(`  工程${step}: ${message.slice(0, 80)} → 5分待って開き直します(${attempt + 1}回目)`);
    await sleep(5 * 60 * 1000);
    await send("Page.navigate", { url: `${BASE}/create/steps/${step}` }); await sleep(5000);
  }
};

/** 工程 step のページで「実行」(結果がある時は「やり直す」)を押し、終わるまで待つ。AIの不調は5分おいて3回まで押し直す。 */
const runStep = async (step: number) => {
  if (isAutoStep(step)) return waitAutoStep(step);
  for (let attempt = 0; ; attempt++) {
    if (String(await ev("location.pathname")) !== `/create/steps/${step}`) {
      await send("Page.navigate", { url: `${BASE}/create/steps/${step}` }); await sleep(5000);
    }
    if (!(await waitFor(`[...document.querySelectorAll('button')].some(b=>['実行','やり直す'].includes(b.innerText.trim())&&!b.disabled)`, 60000)))
      throw new Error(`工程${step}の「実行」が押せません`);
    const pressed = (await clickExact("実行")) === "ok" || (await clickExact("やり直す")) === "ok";
    if (!pressed) throw new Error(`工程${step}の「実行」が押せません`);
    await sleep(3000);
    const ok = await waitFor(`!document.body.innerText.includes('実行中…')`, 40 * 60 * 1000);
    await sleep(1500);
    const error = String(await ev(`document.querySelector('.badge-pill.danger')?.innerText||''`));
    if (ok && !error) return;
    const message = error || `工程${step}が40分で終わりませんでした`;
    const transient = TRANSIENT.test(message);
    if (!transient || attempt >= 11) throw new Error(`工程${step}で止まりました: ${message}`);
    console.log(`  工程${step}: ${message.slice(0, 80)} → 5分待って押し直します(${attempt + 1}回目)`);
    await sleep(5 * 60 * 1000);
  }
};

// ---- 確かめ役に見せる物 ----
const r1 = (n: unknown) => (typeof n === "number" ? Math.round(n * 10) / 10 : n);
const span = (o: { startOffsetSeconds?: number; durationInSeconds?: number }) =>
  `${r1(o.startOffsetSeconds ?? 0)}〜${o.durationInSeconds ? r1((o.startOffsetSeconds ?? 0) + o.durationInSeconds) : "最後"}秒`;
const summarize = async (project: VideoProject, step: number, rid: string) => {
  const results = project.editSteps?.results ?? {};
  const out: Record<string, unknown> = {
    note: results[step]?.note,
    details: results[step]?.details,
    長さ: r1(project.segments.reduce((s, x) => s + x.durationInSeconds, 0)),
  };
  if (step === stepOfKind(8) || step === stepOfKind(10)) {
    out.文字 = (project.globalOverlays ?? []).map((o) => `「${o.text.replace(/\n/g, "⏎")}」 ${span(o)} 位置(${r1(o.xPercent)},${r1(o.yPercent)}) ${o.fontSizePx}px 文字${o.color ?? ""} 縁${o.strokeColor ?? ""} 背景${o.backgroundColor ?? ""} ${o.fontFamily ?? ""}`);
    out.図形 = (project.globalShapes ?? []).map((s) => `${s.kind} ${span(s)} 中心(${r1(s.xPercent)},${r1(s.yPercent)}) ${r1(s.widthPercent)}x${r1(s.heightPercent)} 塗り${s.fillColor ?? "なし"}(${s.fillOpacity}) 枠${s.borderColor ?? "なし"}`);
    const images = project.globalImages ?? [];
    out.画像 = [] as string[];
    for (const [i, im] of images.entries()) {
      let file = "";
      if (im.src.startsWith("data:image/svg")) {
        const svg = im.src.includes(";base64,") ? Buffer.from(im.src.split(",")[1], "base64") : Buffer.from(decodeURIComponent(im.src.split(",").slice(1).join(",")));
        file = path.join(REV, `${rid}_img${i}.png`);
        await sharp(svg, { density: 96 }).flatten({ background: "#888888" }).resize({ width: 360, fit: "inside" }).png().toFile(file).catch(() => (file = "(描けませんでした)"));
      }
      (out.画像 as string[]).push(`${span(im)} 中心(${r1(im.xPercent)},${r1(im.yPercent)}) ${r1(im.widthPercent)}x${r1(im.heightPercent)} ${file || im.src.slice(0, 60)}`);
    }
    out.場面の文字 = project.segments.flatMap((seg) => (seg.overlays ?? []).map((o) => `「${o.text.replace(/\n/g, "⏎")}」`)).slice(0, 40);
  }
  if (step === stepOfKind(10)) out.字幕 = project.segments.map((s) => s.caption).filter(Boolean).slice(0, 60);
  // 効果音の時刻と音(手本と並べて、合っていない場面を探すため)
  if (step === LAST) out.効果音 = (project.sfx ?? []).map((c) => `${r1(c.startFromSeconds)} ${c.label} ${c.src.split("/").slice(-1)[0]}`);
  if (step === LAST) out.チェック = (results[LAST]?.checks ?? []).filter((c) => c.status !== "ok").map((c) => `[${c.status}] ${c.label}: ${c.detail}`);
  return out;
};
const finalSheet = async (video: string, rid: string) => {
  const d = parseFloat(JSON.parse(String(execFileSync(C + "/ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "json", video], { env: fenv }))).format.duration);
  const times = [0.5, ...Array.from({ length: 11 }, (_, i) => (d * (i + 0.5)) / 11)];
  const W = 240, comps = [];
  let H = 0;
  for (const [i, t] of times.entries()) {
    const buf = execFileSync(C + "/ffmpeg", ["-v", "error", "-ss", String(t), "-i", video, "-frames:v", "1", "-vf", `scale=${W}:-2`, "-f", "image2pipe", "-vcodec", "png", "-"], { env: fenv, maxBuffer: 1e8 });
    H = (await sharp(buf).metadata()).height!;
    comps.push({ input: buf, left: (i % 6) * W, top: Math.floor(i / 6) * H });
  }
  const file = path.join(REV, `${rid}_final.png`);
  await sharp({ create: { width: W * 6, height: H * 2, channels: 3, background: "#000" } }).composite(comps).png().toFile(file);
  return { file, 時刻: times.map((t) => r1(t)) };
};
/** 確かめ役に見せる物を review/ に残す(判断は待たない)。 */
const askReview = async (video: string, stage: string, rid: string, content: unknown): Promise<{ action: string; step?: number; why?: string }> => {
  await writeFile(path.join(REV, `${rid}.json`), JSON.stringify({ video, stage, ...(content as object) }, null, 2));
  return { action: "ok" };
};

const render = async (project: VideoProject): Promise<string> => {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try { return await renderOnce(project); } catch (error) {
      lastError = error;
      // ローカルだけの生成で、確認の済んでいない言葉があって止めた時は、試し直しても同じなので繰り返さない(2026-12-29)
      if (String(error instanceof Error ? error.message : error).includes(LOCAL_BLOCK)) throw error;
      console.log(`  書き出しをやり直します(${attempt}回目): ${error instanceof Error ? error.message : error}`);
    }
  }
  throw lastError;
};
const renderOnce = async (project: VideoProject): Promise<string> => {
  const props = buildStandardVideoProps({
    videoPath: project.videoPath, segments: project.segments, primaryColor: project.primaryColor, captionStyle: project.captionStyle,
    fontFamily: project.fontFamily, captionPosition: project.captionPosition, fontSize: project.fontSize, fadeInOut: project.fadeInOut,
    sfxClips: project.sfx, bgm: project.bgm, hook: project.hook, cta: project.cta, globalOverlays: project.globalOverlays,
    globalImages: project.globalImages, globalShapes: project.globalShapes, framing: project.framing,
    muteOriginalUnderNarration: project.muteOriginalUnderNarration, captionTextStyleId: project.captionTextStyleId,
    captionFontPinned: project.captionFontPinned, captionYPercent: project.captionYPercent, captionLayout: project.captionLayout, videoAdjust: project.videoAdjust,
    keywordHighlights: project.keywordHighlights, speechSpans: project.speechSpans, captionWordSync: project.captionWordSync,
    captionWordHighlightColor: project.captionWordHighlightColor,
  });
  const res = await fetch(`${BASE}/api/render`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ templateId: "standard", props }) });
  const data = (await res.json()) as { jobId?: string; error?: string; issues?: unknown };
  if (!res.ok || !data.jobId) throw new Error(`書き出しを始められませんでした: ${data.error} ${JSON.stringify(data.issues ?? "").slice(0, 300)}`);
  const started = Date.now();
  while (Date.now() - started < 30 * 60 * 1000) {
    await sleep(5000);
    const r = await fetch(`${BASE}/api/render/${data.jobId}`).catch(() => null);
    if (!r) continue;
    if (r.status === 404) throw new Error("書き出しの仕事が見つかりません");
    const job = (await r.json().catch(() => ({}))) as { status?: string; message?: string; error?: string };
    if (job.status === "done") return path.join(process.cwd(), "public", "renders", `${data.jobId}.mp4`);
    if (job.status === "error") throw new Error(`書き出しに失敗しました: ${job.error ?? job.message}`);
  }
  throw new Error("書き出しが30分で終わりませんでした");
};

/** 1本を工程ごとに作り、確かめながら書き出す。 */
/** 前の回のプロジェクトを、確かめ用のブラウザに入れる(工程 from から後ろの結果は消しておく)。 */
const loadSavedProject = async (project: VideoProject, from: number) => {
  const snapshots = project.editSteps?.snapshots ?? {};
  for (let step = 1; step < from; step++) if (!snapshots[step]) throw new Error(`前の回のプロジェクトに工程${step}の結果がありません`);
  for (const file of [project.videoPath, ...(project.styleReferences ?? []).map((reference) => reference.path)])
    if (file && !(await stat(path.join(process.cwd(), "public", file)).catch(() => null))) throw new Error(`前の回の素材がアプリにありません: ${file}`);
  // 工程 from から後ろの結果は消して入れる(自動の工程は、結果の無い工程から実行されるため)
  const trimmed = from <= LAST ? dropResultsFrom(project, from) : project;
  await send("Page.navigate", { url: `${BASE}/` }); await sleep(5000);
  await ev(`localStorage.setItem('sns-app:video-project:v1', ${JSON.stringify(JSON.stringify(trimmed))})`);
  await send("Page.navigate", { url: `${BASE}/create/steps/${Math.min(from, LAST)}` }); await sleep(5000);
};

/** 工程で止まった時の印(どの工程で止まったか)。 */
class StepFailure extends Error {
  constructor(readonly step: number, message: string) { super(message); }
}

type Start = { kind: "fresh" } | { kind: "saved"; project: VideoProject; step: number } | { kind: "resume"; step: number };

const makeOne = async (name: string, cut: string, reference: string, output: string, start: Start) => {
  const history: { stage: string; action: string; step?: number; why?: string }[] = [];
  const redoCount: Record<number, number> = {};
  // 工程ごとにかかった秒数(速くする手の前後を比べるため。12/15 内藤さん「工程ごとに何分かかるか内訳を測る」)
  const timings: { stage: string; seconds: number }[] = [];
  const timed = async <T>(stage: string, work: () => Promise<T>): Promise<T> => {
    const t = Date.now();
    try { return await work(); } finally {
      const seconds = Math.round((Date.now() - t) / 100) / 10;
      timings.push({ stage, seconds });
      console.log(`  ${stage}: ${seconds}秒`);
    }
  };
  if (start.kind === "fresh") await timed("準備(素材と手本を入れる)", () => prepare(cut, reference));
  if (start.kind === "saved") await loadSavedProject(start.project, start.step);
  let step = start.kind === "fresh" ? 1 : start.step;
  let reviewNo = 0;
  for (;;) {
    while (step <= LAST) {
      try { await timed(`工程${step}`, () => runStep(step)); } catch (error) { throw new StepFailure(step, error instanceof Error ? error.message : String(error)); }
      if (REVIEW_STEPS.includes(step)) {
        const rid = `${name}_${++reviewNo}_工程${step}`;
        const decision = await askReview(name, `工程${step}`, rid, await summarize(await loadProject(), step, rid));
        history.push({ stage: `工程${step}`, ...decision });
        if (decision.action === "redo" && decision.step && decision.step <= step && (redoCount[decision.step] ?? 0) < MAX_REDO) {
          redoCount[decision.step] = (redoCount[decision.step] ?? 0) + 1;
          console.log(`  工程${step}を見て、工程${decision.step}からやり直します: ${decision.why ?? ""}`);
          step = decision.step;
          continue;
        }
      }
      step++;
    }
    const project = await loadProject();
    // 書き出しが止まっても、工程を作り直さずに書き出しだけし直せるよう、先にプロジェクトを残す(FROM_STEP=工程の数+1 で使う)
    await writeFile(path.join(DIR, path.basename(output).replace(/\.mp4$/, ".json")), JSON.stringify(project, null, 1));
    const rendered = await timed("書き出し", () => render(project));
    const rid = `${name}_${++reviewNo}_書き出し`;
    const decision = await askReview(name, "書き出し後", rid, { ...(await finalSheet(rendered, rid)), 動画: rendered });
    history.push({ stage: "書き出し後", ...decision });
    if (decision.action === "redo" && decision.step && (redoCount[decision.step] ?? 0) < MAX_REDO) {
      redoCount[decision.step] = (redoCount[decision.step] ?? 0) + 1;
      console.log(`  書き出しを見て、工程${decision.step}からやり直します: ${decision.why ?? ""}`);
      step = decision.step;
      continue;
    }
    await copyFile(rendered, output);
    await writeFile(path.join(DIR, path.basename(output).replace(/\.mp4$/, ".json")), JSON.stringify(project, null, 1));
    return { project, history, timings };
  }
};

type LogEntry = { genre: string; pattern: string; status: "ok" | "skip" | "error"; seconds?: number; output?: string; error?: string };
const log: LogEntry[] = [];
const save = () => writeFile(LOG, JSON.stringify(log, null, 2));
await mkdir(REV, { recursive: true });


/** 生成の記録(docs/generation-log.md)に1行足す。GEN_STAGE(段階の名前)がある時だけ。 */
const GEN_LOG = "/Users/naito/SNSapp/docs/generation-log.md";
const genLog = async (genre: string, label: string, started: Date, result: string, seconds: number | null) => {
  const stage = process.env.GEN_STAGE;
  if (!stage) return;
  const src = await readFile("/Users/naito/SNSapp/src/lib/exactCopy/extract.ts", "utf8");
  const version = src.match(/EXTRACT_VERSION = (\d+)/)?.[1] ?? "?";
  const ver = version;
  const ref = label.includes("正解") ? "正解" : "いつもの";
  const text = await readFile(GEN_LOG, "utf8");
  const same = text.split("\n").filter((l) => { const c = l.split("|").map((x) => x.trim()); return c[2] === genre && c[3] === ref && c[4] === stage; }).length;
  const kind = same === 0 ? "新規" : `作り直し${same}回目`;
  const p2 = (n: number) => String(n).padStart(2, "0");
  const at = `${started.getFullYear()}-${p2(started.getMonth() + 1)}-${p2(started.getDate())} ${p2(started.getHours())}:${p2(started.getMinutes())}`;
  await writeFile(GEN_LOG, text.replace(/\n*$/, "\n") + `| ${at} | ${genre} | ${ref} | ${stage} | ${ver} | ${kind} | ${result} | ${seconds ?? "-"} |\n`);
};
/** 工程 FROM_STEP から作り直す時の、前の回のプロジェクト。 */
const FROM_STEP = Number(process.env.FROM_STEP ?? 1);
if (!Number.isInteger(FROM_STEP) || FROM_STEP < 1 || FROM_STEP > LAST + 1) throw new Error(`FROM_STEP は1〜${LAST + 1}の数にしてください(${LAST + 1}は、AIを使わず書き出しだけやり直す)`);
if (FROM_STEP > 1 && !process.env.FROM_PROJECT) throw new Error("FROM_STEP を使う時は、FROM_PROJECT に前の回のプロジェクト(.json)を書いてください");
const savedProjectFor = async (genre: string): Promise<VideoProject | null> => {
  const from = process.env.FROM_PROJECT!;
  const info = await stat(from).catch(() => null);
  if (!info) return null;
  const files = info.isDirectory()
    ? (await readdir(from)).filter((f) => f.endsWith(".json") && f.normalize("NFC").startsWith(genre.normalize("NFC"))).map((f) => path.join(from, f))
    : [from];
  if (files.length !== 1) {
    if (files.length > 1) console.log(`[${genre}] FROM_PROJECT の中に、このジャンルのプロジェクトが${files.length}つあります。ファイルを1つ指定してください`);
    return null;
  }
  const project = JSON.parse(await readFile(files[0], "utf8")) as VideoProject;
  console.log(`[${genre}] 前の回のプロジェクト: ${files[0]}`);
  return project;
};

const genres = (await readdir(ROOT, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).filter((n) => !process.env.ONLY || n.normalize("NFC").includes(process.env.ONLY.normalize("NFC"))).sort();
// 手本・カットのフォルダー名は、タイトルによって違う(2026-12-16 「手本動画が違う動画」の新しい2タイトルは「手本動画」「手本」「カット」)
const firstVideoIn = async (dir: string, names: string[]) => {
  for (const name of names) {
    const found = (await listMedia(path.join(dir, name))).filter((f) => /\.(mp4|mov)$/i.test(f))[0];
    if (found) return found;
  }
  return undefined;
};
const finished = (dir: string) => firstVideoIn(path.join(ROOT, dir), ["動画食わせた", "手本動画", "手本"]);
for (const genre of genres) {
  const dir = path.join(ROOT, genre);
  // 2026-12-24 「住宅」は、カット動画(サンプル動画_カット.mp4)が「完成動画」フォルダーに入っている。名前に「カット」を含む動画だけ、カット動画として読む
  const cut =
    (await firstVideoIn(dir, ["カット動画", "カット"])) ??
    (await listMedia(path.join(dir, "完成動画"))).find((file) => /\.(mp4|mov)$/i.test(file) && path.basename(file).normalize("NFC").includes("カット"));
  if (!cut) { console.log(`[${genre}] カット動画がありません`); continue; }
  if (!(await finished(genre))) { console.log(`[${genre}] 手本(動画食わせた・手本動画・手本)が無いのでとばします`); continue; }
  for (const other of [genre]) {
    const ref = await finished(other);
    if (!ref) continue;
    const label = `手本＝${path.basename(ref).replace(/\.[^.]+$/, "")}`;
    const name = `${genre}_${label}`;
    const output = path.join(dir, "生成動画", `${name}_工程順${process.env.EC_TAG ?? ""}.mp4`);
    await mkdir(path.dirname(output), { recursive: true });
    if (await stat(output).catch(() => null)) { log.push({ genre, pattern: label, status: "skip", output }); await save(); continue; }
    let start: Start = { kind: "fresh" };
    if (FROM_STEP > 1) {
      const saved = await savedProjectFor(genre);
      if (!saved) { console.log(`[${genre}] FROM_PROJECT に、このジャンルの前の回のプロジェクトがありません`); continue; }
      start = { kind: "saved", project: saved, step: FROM_STEP };
    }
    for (let tries = 0; ; tries++) {
      const t0 = Date.now();
      const from = start.kind === "fresh" ? 1 : start.step;
      console.log(`[${new Date().toLocaleTimeString("ja-JP")}] ${genre} ${label} 開始(工程${from}から)`);
      const fromText = from > LAST ? "書き出しだけ・" : from > 1 ? `工程${from}から・` : "";
      try {
        const { project, history, timings } = await makeOne(name, cut, ref, output, start);
        const seconds = Math.round((Date.now() - t0) / 1000);
        const checks = (project.editSteps?.results[LAST]?.checks ?? []).filter((c) => c.status !== "ok").map((c) => ({ label: c.label, status: c.status, detail: c.detail }));
        log.push({ genre, pattern: label, status: "ok", seconds, output });
        await writeFile(path.join(DIR, `rec1122_${name}.json`), JSON.stringify({ genre, pattern: label, seconds, output, history, timings, checks }, null, 2));
        console.log(`  → できました(${seconds}秒) ${output}`);
        // 手本の再現テストの結果(工程3の説明の先頭)も、生成の記録に書く(2026-12-14)
        const repro = (project.editSteps?.results[stepOfKind(8)]?.details ?? []).find((d) => d.startsWith("手本の再現テスト"))?.replace(/\|/g, "/").slice(0, 160);
        await genLog(genre, label, new Date(t0), `${from > 1 ? `できた(${fromText.replace(/・$/, "")}作り直し)` : "できた"}${repro ? `。${repro}` : ""}`, seconds);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.log(`  → 失敗: ${message}`);
        await genLog(genre, label, new Date(t0), `失敗(${fromText}${message.slice(0, 40)})`, null);
        // 手本の再現テストで止まった時は、押し直しても同じなので繰り返さない
        if (tries < 2 && !message.includes("手本の再現テストが合っていない") && !message.includes(LOCAL_BLOCK)) {
          if (error instanceof StepFailure) {
            console.log(`  5分待って、止まった工程${error.step}から続けます(前の工程の結果はそのまま使う)`);
            start = { kind: "resume", step: error.step };
          } else console.log("  5分待って、この動画をはじめから作り直します");
          await sleep(5 * 60 * 1000);
          continue;
        }
        log.push({ genre, pattern: label, status: "error", seconds: Math.round((Date.now() - t0) / 1000), error: message });
      }
      await save();
      break;
    }
  }
}
console.log("全部終わりました");
ws.close();
process.exit(0);
