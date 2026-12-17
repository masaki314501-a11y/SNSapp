/**
 * 字幕の文と、その字幕が出ている間の声が合っているかを、音を聞き直して確かめる(2026-12-17 ピース・内藤さん。日韓で字幕と声がずれていた)。
 * 工程9の書き起こしとは別に、字幕ごとにその時間の音だけを切ってAIに聞かせ、聞こえたまま書き起こしてもらう。
 * 字幕の文はAIに渡さない(渡すと、AIが字幕に寄せて「合っている」と答えやすい)。
 * 聞こえた言葉を字幕と文字で比べ、前後の字幕の方に近い時は「時刻のずれ」、どれにも近くない時は「文の違い」とする。
 */
import { Type, type Part } from "@google/genai";
import { z } from "zod";
import { readPcm, SAMPLE_RATE, toWav } from "./speechCaptions";

/** 字幕と聞こえた言葉の近さがこれ以上なら合っている。 */
export const MATCH_OK = 0.5;
/** 前後の字幕の方がこれだけ近ければ、時刻のずれとみる。 */
const NEIGHBOR_MARGIN = 0.2;

export type HeardCaption = {
  /** 完成の動画での出始め(秒)。 */
  at: number;
  caption: string;
  heard: string;
  /** 字幕と聞こえた言葉の近さ(0〜1)。 */
  score: number;
  result: "ok" | "shift" | "different";
  /** ずれの時、聞こえた言葉に近かった字幕(前・次)。 */
  neighbor?: { side: "前" | "次"; caption: string; score: number };
};

const KATAKANA = /[ァ-ヶ]/g;
/** 比べる前に、空白・記号を外し、全角半角とカタカナ・ひらがなをそろえる。 */
export const normalizeSpoken = (text: string): string =>
  text
    .normalize("NFKC")
    .replace(KATAKANA, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s、。,.!?！？「」『』（）()・…ー〜~\-]/g, "")
    .toLowerCase();

/** 2文字ずつの組の重なり(ダイス係数)。1文字の字幕は文字そのもので比べる。 */
export const spokenSimilarity = (a: string, b: string): number => {
  const x = normalizeSpoken(a);
  const y = normalizeSpoken(b);
  if (!x || !y) return x === y ? 1 : 0;
  if (x.length < 2 || y.length < 2) return y.includes(x) || x.includes(y) ? 1 : 0;
  const grams = (s: string) => {
    const map = new Map<string, number>();
    for (let i = 0; i + 1 < s.length; i++) map.set(s.slice(i, i + 2), (map.get(s.slice(i, i + 2)) ?? 0) + 1);
    return map;
  };
  const gx = grams(x);
  const gy = grams(y);
  let both = 0;
  for (const [g, n] of gx) both += Math.min(n, gy.get(g) ?? 0);
  return (2 * both) / (x.length - 1 + y.length - 1);
};

/** 聞こえた言葉と字幕を比べて、合っている・ずれ・違うを決める。 */
export const judgeHeard = (items: { at: number; caption: string; heard: string }[]): HeardCaption[] =>
  items.map((item, i) => {
    const score = Math.round(spokenSimilarity(item.caption, item.heard) * 100) / 100;
    const sides = [
      { side: "前" as const, other: items[i - 1] },
      { side: "次" as const, other: items[i + 1] },
    ]
      .filter((s) => s.other)
      .map((s) => ({ side: s.side, caption: s.other!.caption, score: Math.round(spokenSimilarity(s.other!.caption, item.heard) * 100) / 100 }));
    const near = sides.sort((a, b) => b.score - a.score)[0];
    if (near && near.score >= MATCH_OK && near.score >= score + NEIGHBOR_MARGIN) return { ...item, score, result: "shift", neighbor: near };
    // 声が聞こえない(AIが空と答えた)字幕は、声の無い所に出ている字幕(工程10の「話す言葉とタイミング」で見る)なので、ここでは違いにする
    return { ...item, score, result: score >= MATCH_OK ? "ok" : "different" };
  });

export const LISTEN_PROMPT = `
上の音は、動画の話し声の一部です。この音の中で話している言葉を、聞こえたまま書き起こしてください。
- 聞こえた言葉だけを書く。内容を足さない。
- 「えー」「あの」などの言い淀みは外す。
- 音の頭や終わりで、言葉が途中で切れている時は、聞こえた所までを書く。
- 話していない・聞き取れない時は、空の文字("")にする。
`.trim();

/** 聞き直しに使うAI(書き起こしと同じ速いモデル)。 */
const LISTEN_MODEL = process.env.GEMINI_LISTEN_MODEL || "gemini-flash-latest";

/**
 * 字幕ごとに音を切って聞き直す。runs は元の動画の秒(start〜end)と、完成の動画での出始め(at)と字幕。
 * 音は1つずつ別に聞かせる(2026-12-17: 40個をまとめて聞かせると、AIが音を1本につなげて言葉を割り振り直し、
 * 3秒の音に40字が入るなど、確かめる側がずれた)。
 * AIに頼めなかった字幕が3割を超えた時は null(工程10では「確かめられなかった」にする)。
 */
export const listenToCaptions = async (
  absoluteVideoPath: string,
  runs: { at: number; start: number; end: number; caption: string }[]
): Promise<HeardCaption[] | null> => {
  if (runs.length === 0) return [];
  const pcm = await readPcm(absoluteVideoPath);
  const { askJson } = await import("./ai");
  let failed = 0;
  const heard = await Promise.all(
    runs.map(async (run) => {
      const a = Math.max(0, Math.floor(run.start * SAMPLE_RATE));
      const b = Math.min(pcm.length, Math.ceil(run.end * SAMPLE_RATE));
      const parts: Part[] = [{ inlineData: { mimeType: "audio/wav", data: toWav(pcm.subarray(a, Math.max(a + 1, b))).toString("base64") } }, { text: LISTEN_PROMPT }];
      const answer = await askJson({
        model: LISTEN_MODEL,
        label: "字幕ごとの聞き直し",
        parts,
        timeoutMs: 120_000,
        schema: { type: Type.OBJECT, properties: { heard: { type: Type.STRING } }, required: ["heard"] },
        parse: z.object({ heard: z.string().catch("") }),
      }).catch((error: unknown) => {
        console.warn("[聞き直し] AIに頼めませんでした", error);
        failed++;
        return null;
      });
      return answer?.heard.trim() ?? null;
    })
  );
  if (failed > runs.length * 0.3) return null;
  return judgeHeard(runs.flatMap((run, i) => (heard[i] === null ? [] : [{ at: run.at, caption: run.caption, heard: heard[i]! }])));
};
