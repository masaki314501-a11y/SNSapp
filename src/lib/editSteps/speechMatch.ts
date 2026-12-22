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
  /** 比べた字幕の文(工程5で短くした字幕の、短くする前の文。2026-12-23)。 */
  spoken?: string;
  /** 比べた読み(ひらがな。読みをそろえられた時だけ。2026-12-23)。 */
  reading?: { caption: string; heard: string };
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

/**
 * 聞こえた言葉と字幕を比べて、合っている・ずれ・違うを決める。
 * spoken は比べる字幕の文(工程5で短くした字幕は短くする前の文)。reading は両方をひらがなの読みにそろえた物(あればそれで比べる)。
 * 合っているとみる近さ(MATCH_OK)と、ずれとみる差(NEIGHBOR_MARGIN)は変えない。
 */
export const judgeHeard = (
  items: { at: number; caption: string; heard: string; spoken?: string; reading?: { caption: string; heard: string } }[]
): HeardCaption[] =>
  items.map((item, i) => {
    const said = (x: (typeof items)[number]) => x.reading?.caption ?? x.spoken ?? x.caption;
    const heard = item.reading?.heard ?? item.heard;
    const score = Math.round(spokenSimilarity(said(item), heard) * 100) / 100;
    const sides = [
      { side: "前" as const, other: items[i - 1] },
      { side: "次" as const, other: items[i + 1] },
    ]
      .filter((s) => s.other)
      .map((s) => ({ side: s.side, caption: s.other!.caption, score: Math.round(spokenSimilarity(said(s.other!), heard) * 100) / 100 }));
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
export const LISTEN_MODEL = process.env.GEMINI_LISTEN_MODEL || "gemini-flash-latest";

/**
 * 字幕ごとに音を切って聞き直す。runs は元の動画の秒(start〜end)と、完成の動画での出始め(at)と字幕。
 * 音は1つずつ別に聞かせる(2026-12-17: 40個をまとめて聞かせると、AIが音を1本につなげて言葉を割り振り直し、
 * 3秒の音に40字が入るなど、確かめる側がずれた)。
 * AIに頼めなかった字幕が3割を超えた時は null(工程10では「確かめられなかった」にする)。
 */
export const listenToCaptions = async (
  absoluteVideoPath: string,
  runs: { at: number; start: number; end: number; caption: string; spoken?: string }[]
): Promise<HeardCaption[] | null> => {
  if (runs.length === 0) return [];
  const pcm = await readPcm(absoluteVideoPath);
  const { askJson } = await import("./ai");
  let failed = 0;
  // 字幕の読みは、聞き直しを待たずに頼む(聞こえた言葉の読みだけを後で頼む。2026-12-23 生成の高速化)
  const captionReadings = readAloud(runs.map((run) => run.spoken ?? run.caption)).catch((error: unknown) => {
    console.warn("[聞き直し] 字幕の読みをそろえられませんでした(文字のまま比べます)", error);
    return null;
  });
  const heard = await Promise.all(
    runs.map(async (run) => {
      // 前後に余白を付けて切る(2026-12-23 12/18 案1。音の頭や終わりが欠けて、言葉が途中で切れた書き起こしになっていた)
      const a = Math.max(0, Math.floor((run.start - LISTEN_PAD_SECONDS) * SAMPLE_RATE));
      const b = Math.min(pcm.length, Math.ceil((run.end + LISTEN_PAD_SECONDS) * SAMPLE_RATE));
      const parts: Part[] = [{ inlineData: { mimeType: "audio/wav", data: toWav(pcm.subarray(a, Math.max(a + 1, b))).toString("base64") } }, { text: LISTEN_PROMPT }];
      const answer = await askJson({
        model: LISTEN_MODEL,
        label: "字幕ごとの聞き直し",
        parts,
        // ふだん5秒前後で返る。返らない1回(12/23 に47.6秒)を待たずに頼み直す(2026-12-23 生成の高速化)
        timeoutMs: 25_000,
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
  const kept = runs.flatMap((run, i) => (heard[i] === null ? [] : [i]));
  const items = kept.map((i) => ({ at: runs[i].at, caption: runs[i].caption, heard: heard[i]!, ...(runs[i].spoken ? { spoken: runs[i].spoken } : {}) }));
  // 字幕と聞こえた言葉を、両方ひらがなの読みにそろえてから比べる(「75%」と「75パーセント」・漢字とかなの違いで外れていた)。読めなければ今の比べ方
  const [captionRead, heardRead] = await Promise.all([
    captionReadings,
    readAloud(items.map((item) => item.heard)).catch((error: unknown) => {
      console.warn("[聞き直し] 聞こえた言葉の読みをそろえられませんでした(文字のまま比べます)", error);
      return null;
    }),
  ]);
  const readings = captionRead && heardRead ? kept.map((runIndex, i) => ({ caption: captionRead[runIndex], heard: heardRead[i] })) : null;
  return judgeHeard(items.map((item, i) => (readings ? { ...item, reading: readings[i] } : item)));
};

/** 字幕の音を切る時の前後の余白(秒。2026-12-23 12/18 案1)。 */
export const LISTEN_PAD_SECONDS = 0.3;

export const READING_PROMPT = (texts: string[]) =>
  `
次の文を1つずつ、声に出して読んだ時の読みを、ひらがなで書いてください(番号: 文)。
- 書いてあるとおりに読む。言葉を直したり、足したり、ほかの文に合わせたりしない。
- 数字・記号・英字も読みにする(例: 75% → ななじゅうごぱーせんと、3分の1 → さんぶんのいち、PEG → ぺぐ)。
- 空の文は、空の文字("")にする。
- 答えは、番号の順に同じ数だけ並べる。

${texts.map((text, i) => `${i + 1}: ${text.replace(/\n/g, " ")}`).join("\n")}
`.trim();

/** 文の一覧を、ひらがなの読みにする(1回の呼び出し)。数が合わなければ null。 */
/** 読みを1回に頼む文の数(2026-12-23 82個を1回で頼むと37.9秒かかったので、分けて同時に頼む。1つずつの文の読み方は同じ)。 */
const READING_CHUNK = 20;

export const readAloud = async (texts: string[]): Promise<string[] | null> => {
  if (texts.length === 0) return [];
  const chunks: string[][] = [];
  for (let from = 0; from < texts.length; from += READING_CHUNK) chunks.push(texts.slice(from, from + READING_CHUNK));
  const parts = await Promise.all(chunks.map((chunk) => readAloudOnce(chunk)));
  return parts.some((part) => part === null) ? null : parts.flatMap((part) => part!);
};

const readAloudOnce = async (texts: string[]): Promise<string[] | null> => {
  const { askJson } = await import("./ai");
  const answer = await askJson({
    model: LISTEN_MODEL,
    label: "字幕と聞こえた言葉の読み",
    parts: [{ text: READING_PROMPT(texts) }],
    timeoutMs: 120_000,
    schema: {
      type: Type.OBJECT,
      properties: { items: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { index: { type: Type.NUMBER }, reading: { type: Type.STRING } }, required: ["index", "reading"] } } },
      required: ["items"],
    },
    parse: z.object({ items: z.array(z.object({ index: z.number(), reading: z.string() })) }),
  });
  const byIndex = new Map(answer.items.map((item) => [item.index, item.reading.trim()]));
  const out = texts.map((text, i) => (text.trim() === "" ? "" : byIndex.get(i + 1)));
  if (out.some((reading) => reading === undefined)) {
    console.warn(`[聞き直し] 読みの数が合いませんでした(${byIndex.size}/${texts.length})。文字のまま比べます`);
    return null;
  }
  return out as string[];
};
