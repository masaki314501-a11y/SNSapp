import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Part } from "@google/genai";

/**
 * ローカルだけの生成(2026-12-28 MASAKIさんの決め。Gemini は一切使わない)の切り替え。
 * - 環境変数 LOCAL_GEN=1 の時だけ働く。無い時は今までどおり(何もしない)
 * - 工程の AI の呼び出し(askJson)には、Gemini の代わりに、準備で作った回の答え・カルテ・無料の測りから同じ形の答えを返す
 * - 答えを用意していない呼び出しは、Gemini を使わずに止める(assertGeminiAllowed)
 */
export const isLocalMode = () => process.env.LOCAL_GEN === "1";

export const assertGeminiAllowed = (where: string) => {
  if (isLocalMode()) throw new Error(`ローカルだけの生成: Gemini は使いません(${where})`);
};

const ROOT = process.cwd();
const LOCAL_DIR = path.join(ROOT, "data", "local-gen");

/** 今作っている動画(カット動画のファイル名 → 準備で作った物の名前)。 */
let currentVideo: string | null = null;
export const setLocalVideo = (absolutePath: string) => {
  currentVideo = path.basename(absolutePath, path.extname(absolutePath));
};
const currentId = (): string => {
  if (!currentVideo) throw new Error("ローカルだけの生成: 今の動画が分かりません");
  const index = JSON.parse(readFileSync(path.join(LOCAL_DIR, "index.json"), "utf8")) as Record<string, string>;
  return index[currentVideo] ?? currentVideo;
};
const readRound = <T>(name: string): T => JSON.parse(readFileSync(path.join(LOCAL_DIR, "rounds", currentId(), name), "utf8")) as T;

/** 呼び出しの前に、答えに使う中身(字幕の一覧など)を覚えておく。 */
const context = new Map<string, unknown>();
export const setLocalContext = (label: string, value: unknown) => {
  if (isLocalMode()) context.set(label, value);
};

type Round1 = import("./round1").Round1;
type Round2 = import("./round2").Round2;
type Phrase = { start: number; end: number; text: string; line: number };

/** 工程9の字幕(声のかたまりごとの字幕の代わり): 回1の表示用の字幕と、カルテの秒。 */
export const localCaptionPhrases = (): { start: number; end: number; text: string }[] =>
  readRound<Phrase[]>("round1_phrases.json").map(({ start, end, text }) => ({ start, end, text }));

type Face = { found: boolean; xPercent?: number; yPercent?: number; widthPercent?: number; heightPercent?: number; count?: number; others?: unknown[] };

/** 顔が2つ以上の絵があれば、人が選ぶ印を data/local-gen/rounds/<id>/face_marks.json に足す(いちばん大きい顔を使うのは今まで通り)。 */
const markTwoFaces = (label: string, faces: Face[]) => {
  const many = faces.flatMap((face, image) => ((face.count ?? 0) >= 2 ? [{ image: image + 1, count: face.count, chosen: { x: face.xPercent, y: face.yPercent }, others: face.others }] : []));
  if (many.length === 0) return;
  const file = path.join(LOCAL_DIR, "rounds", currentId(), "face_marks.json");
  const marks = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as unknown[]) : [];
  marks.push({ at: new Date().toISOString(), label, images: many, note: "いちばん大きい顔を使った。どの顔を避ける・追うかは人が選ぶ" });
  writeFileSync(file, JSON.stringify(marks, null, 1));
};

/** 画像(inlineData)の顔を、無料の顔検出(YuNet)で測る。 */
const facesOnImages = (parts: Part[], label: string) => {
  const images = parts.filter((part) => part.inlineData?.data);
  if (images.length === 0) return [];
  const dir = mkdtempSync(path.join(os.tmpdir(), "local-face-"));
  try {
    const files = images.map((part, i) => {
      const file = path.join(dir, `${i}.${part.inlineData!.mimeType?.includes("png") ? "png" : "jpg"}`);
      writeFileSync(file, Buffer.from(part.inlineData!.data!, "base64"));
      return file;
    });
    const python = path.join(ROOT, ".local-tools", "venv", "bin", "python");
    const run = spawnSync(python, [path.join(ROOT, "scripts", "local", "faces_on_images.py"), ...files], { encoding: "utf8" });
    if (run.status !== 0) throw new Error(`顔の測りに失敗しました: ${run.stderr.slice(-300)}`);
    const faces = JSON.parse(run.stdout.trim().split("\n").pop() ?? "[]") as Face[];
    markTwoFaces(label, faces);
    return faces;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** 回2の強調の字幕番号(回1の表示用の字幕の番号)を、工程の字幕の番号(1から)に当てる。字幕の文の順に照らす。 */
const mapCaptions = (phrases: Phrase[], captions: string[]) => {
  const map = new Map<number, number>();
  const clean = (text: string) => text.replace(/[\s　]/g, "");
  let from = 0;
  phrases.forEach((phrase, i) => {
    const target = clean(phrase.text);
    for (let k = from; k < captions.length; k++) {
      const caption = clean(captions[k]);
      if (caption === target || caption.includes(target)) {
        map.set(i + 1, k + 1);
        from = caption === target ? k + 1 : k;
        return;
      }
    }
  });
  return map;
};

const SPEECH_FORMAT = (round1: Round1) => {
  const ranked = round1.items.filter((item) => item.rank !== null);
  const format = ranked.length >= 2 ? "ranking" : round1.items.length >= 2 ? "list" : "other";
  const ranks = ranked.map((item) => item.rank!);
  const order =
    format !== "ranking" ? "none" : round1.order === "順不同" ? "unordered" : ranks.every((r, i) => i === 0 || r > ranks[i - 1]) ? "highToLow" : ranks.every((r, i) => i === 0 || r < ranks[i - 1]) ? "lowToHigh" : "unordered";
  return { format, order };
};

/** 工程8に渡した型の説明(TEMPLATE_OBJECTS_NOTE)から、手本の出し方を読む。 */
const templateKindOf = (parts: Part[]): "ranking" | "compare" | "none" | null => {
  const text = parts.map((part) => (typeof part === "object" && part && "text" in part ? String(part.text ?? "") : "")).join("\n");
  const found = text.match(/手本の出し方は「(ranking|compare|none)/);
  return found ? (found[1] as "ranking" | "compare" | "none") : null;
};

/** askJson の代わりに答える。答えの形は、その呼び出しの元の形(Gemini に頼んでいた形)のまま。 */
export const localAnswer = (label: string, parts: Part[]): unknown => {
  switch (label) {
    case "言い間違いの検出":
      return { cuts: [] };
    case "顔の位置(目盛り付きの場面)":
      return { faces: facesOnImages(parts, label) };
    case "クリップごとの顔": {
      const face = facesOnImages(parts, label)[0];
      if (!face?.found) return { found: false };
      const box = [face.yPercent! - face.heightPercent! / 2, face.xPercent! - face.widthPercent! / 2, face.yPercent! + face.heightPercent! / 2, face.xPercent! + face.widthPercent! / 2];
      return { found: true, box_2d: box.map((v) => Math.round(v * 10)) };
    }
    case "音声の把握": {
      const round1 = readRound<Round1>("round1_words.answer.json");
      return { summary: round1.summary, ...SPEECH_FORMAT(round1), items: round1.items.map((item) => ({ name: item.name, rank: item.rank })) };
    }
    case "タイトルと枠": {
      const round2 = readRound<Round2>("round2_final.json");
      return {
        title: round2.title,
        titleLook: { fontFamily: "Noto Sans JP", textColor: "#FFFFFF", strokeColor: "#000000", bandColor: null, animation: "none" },
        // 2027-01-01: 手本の出し方が比べるカードなら compare と答える(前は必ず ranking と答え、比べる手本でカードが出ず空の枠が出た)
        layout: round2.frameCount >= 2 ? (templateKindOf(parts) === "compare" ? "compare" : "ranking") : "none",
        frameCount: round2.frameCount,
        frameLook: { borderColor: "#FFFFFF", borderWidthPx: 4, fillColor: null, cornerRadiusPx: 8, numberColor: "#FFFFFF", animation: "none" },
        figure: null,
        cta: round2.cta,
        reason: `ローカル(回2): ${round2.reason}`,
      };
    }
    case "話す人の見分け": {
      const round1 = readRound<Round1>("round1_words.answer.json");
      const lines = (context.get(label) as { index: number; start: number; end: number }[] | undefined) ?? [];
      const A = JSON.parse(readFileSync(path.join(LOCAL_DIR, "transcripts", `${currentId()}_A.json`), "utf8")).segments as { start: number; end: number }[];
      const role = (who: string) => (/聞き手|カメラ/.test(who) ? "camera" : /司会/.test(who) ? "host" : "performer");
      return {
        speakers: round1.speakers.map((s) => ({ id: String(s.id), gender: "unknown", role: role(s.who), how: s.who })),
        lines: lines.map((line) => {
          const mid = (line.start + line.end) / 2;
          const k = A.findIndex((seg, i) => mid >= seg.start && mid < (A[i + 1]?.start ?? Number.POSITIVE_INFINITY));
          const speaker = round1.lines.find((l) => l.index === k + 1)?.speaker ?? round1.speakers[0]?.id ?? 1;
          return { index: line.index, speaker: String(speaker) };
        }),
      };
    }
    case "強調テロップ": {
      const round2 = readRound<Round2>("round2_final.json");
      const phrases = readRound<Phrase[]>("round1_phrases.json");
      const captions = (context.get(label) as string[] | undefined) ?? [];
      const map = mapCaptions(phrases, captions);
      const picks = round2.emphasis.flatMap((pick) => (map.has(pick.caption) ? [{ ...pick, index: map.get(pick.caption)! }] : []));
      return {
        picks: picks.map((pick) => pick.index),
        reasons: picks.map((pick) => pick.reason),
        styles: picks.map((pick) => pick.style),
        tones: picks.map((pick) => pick.tone),
        accents: [],
        marks: [],
        baseLook: round2.baseLook,
        emphasisLook: round2.emphasisLook,
        lookReason: round2.lookReason,
        // 字幕を出さない区切り(冒頭の問いかけなど)に付けた項目は、次にある字幕へ付ける(2027-01-01 日韓: 比べるカードの名前が消えた)
        frameItems: round2.frameItems.flatMap((item) => {
          const at = map.has(item.caption) ? item.caption : [...map.keys()].filter((k) => k > item.caption).sort((a, b) => a - b)[0];
          return at !== undefined ? [{ frame: item.frame, index: map.get(at)!, label: item.label }] : [];
        }),
        figureItems: [],
        plateItems: [],
      };
    }
    case "枠に入れる画像": {
      const round2 = readRound<Round2>("round2_final.json");
      const catalog = JSON.parse(readFileSync(path.join(ROOT, "data", "image-library", "catalog.json"), "utf8")) as { name: string; description: string }[];
      const { items, library } = (context.get(label) as { items: string[]; library: { name: string; description: string }[] } | undefined) ?? { items: [], library: [] };
      return {
        picks: items.map((label) => {
          const chosen = round2.frameItems.find((item) => item.label === label)?.image;
          if (!chosen) return 0;
          const entry = catalog[chosen - 1];
          return library.findIndex((l) => l.name === entry?.name && l.description === entry?.description) + 1;
        }),
      };
    }
    case "長さを収める":
      return { removes: [], reasons: [] };
    default:
      throw new Error(`ローカルだけの生成: 「${label}」は Gemini を使わず、答えも用意していません`);
  }
};

/** 準備で作った物がそろっているか(工程を始める前に確かめる)。 */
export const localReady = (absolutePath: string): string[] => {
  setLocalVideo(absolutePath);
  const id = currentId();
  return ["round1_words.answer.json", "round1_phrases.json", "round2_final.json"].filter((name) => !existsSync(path.join(LOCAL_DIR, "rounds", id, name)));
};

/**
 * 決め6(2026-12-28): 題・項目名・強調に使う言葉に「自信が無い」の印があれば、確認が済むまで書き出しを止める(ふつうの字幕の印では止めない)。
 * 確認が済んだ印は data/local-gen/rounds/<名前>/confirmed.json(確かめた言葉の一覧 { "words": [...] })。
 * 止める時は、止めた理由の文を返す。止めない時は null。
 */
export const localExportBlock = (videoSrcs: string[]): string | null => {
  if (!isLocalMode()) return null;
  const index = JSON.parse(readFileSync(path.join(LOCAL_DIR, "index.json"), "utf8")) as Record<string, string>;
  for (const src of videoSrcs) {
    const base = path.basename(src.split("?")[0], path.extname(src.split("?")[0]));
    const id = index[base] ?? base;
    const marksFile = path.join(LOCAL_DIR, "rounds", id, "round2_marks.json");
    if (!existsSync(marksFile)) continue;
    const marks = JSON.parse(readFileSync(marksFile, "utf8")) as { blocked: string[] };
    const confirmedFile = path.join(LOCAL_DIR, "rounds", id, "confirmed.json");
    const confirmed = existsSync(confirmedFile) ? (JSON.parse(readFileSync(confirmedFile, "utf8")) as { words: string[] }).words : [];
    const open = marks.blocked.filter((mark) => !confirmed.some((word) => mark.includes(`「${word}」`)));
    if (open.length > 0) return `確認が済んでいない言葉があるので、書き出しを止めました(ローカルだけの生成・決め6): ${open.join(" / ")}`;
  }
  return null;
};

/**
 * 書き出し直前のデータ比べ(2026-12-29 ピース)。字幕の文字・時刻・読み(A・B)・色・形・題・枠の言葉を、確認済みの字幕と型のデータに比べる
 * (scripts/local/precheck.py。AI は使わない)。結果は data/local-gen/rounds/<名前>/precheck.json。
 * 今は書き出しを止めない(誤りでない物がどれだけ出るかを見てから決める)。回4 がこの結果を「プログラムが見つけた所」として出す。
 */
export const localPrecheck = (props: { clips?: { src?: string }[] }): string | null => {
  if (!isLocalMode()) return null;
  const index = JSON.parse(readFileSync(path.join(LOCAL_DIR, "index.json"), "utf8")) as Record<string, string>;
  const src = (props.clips ?? []).find((clip) => clip.src)?.src;
  if (!src) return null;
  const base = path.basename(src.split("?")[0], path.extname(src.split("?")[0]));
  const id = index[base] ?? base;
  if (!existsSync(path.join(LOCAL_DIR, "rounds", id, "round1_phrases.json"))) return null;
  const dir = mkdtempSync(path.join(os.tmpdir(), "local-precheck-"));
  try {
    const propsFile = path.join(dir, "props.json");
    writeFileSync(propsFile, JSON.stringify(props));
    const python = path.join(ROOT, ".local-tools", "venv", "bin", "python");
    const out = path.join(LOCAL_DIR, "rounds", id, "precheck.json");
    const run = spawnSync(python, [path.join(ROOT, "scripts", "local", "precheck.py"), id, propsFile, "auto", out], { encoding: "utf8", env: process.env });
    if (run.status !== 0) return `データ比べに失敗しました: ${run.stderr.slice(-300)}`;
    return run.stdout.trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

