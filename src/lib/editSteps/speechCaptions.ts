/**
 * 9. 字幕の書き起こしを、声の出ている所に合わせて作る。
 *
 * 前は動画1本をまるごとAIに渡し、AIが答えた秒数のまま字幕を区切っていた。その秒数は大まかで、
 * 後ろへ行くほど声より遅れた(完成の動画で、終わりの方は10秒近くずれた)。
 * ここでは、秒数は音から測る。音の「話している所」を間(息継ぎ)で短いかたまりに分け、
 * かたまりごとの音だけをAIに聞かせて、言葉を書き起こしてもらう。字幕の出始め・終わりは、そのかたまりの秒数にする。
 * 1つのかたまりに字幕が2つ以上ある時だけ、かたまりの中を文字数で分け、近くの間に寄せる。
 */
import { isLocalMode, localCaptionPhrases } from "@/lib/local/localMode";
import { RenderInternals } from "@remotion/renderer";
import { Type, type Part } from "@google/genai";
import { z } from "zod";
import type { SpeechActivity } from "@/lib/audio/speechActivity";
import { CLIP_CAPTION_MAX_CHARS } from "@/lib/gemini/textUtils";
import { phraseEnds } from "@video/shared/textWrap";
import type { CaptionPhrase } from "./logic";

// 2026-12-19 MASAKIさん(案2): かたまりを細かくし、1つのかたまりの字幕を1〜2個にする。
// 前(0.4・1.2・6秒)は、1つのかたまり(平均4〜5秒)に字幕が平均3〜5個入り、字幕の出始めの74〜81%を文字数の割合で推し量っていた
/** これ以上の間で、かたまりを分ける(秒)。 */
const BREAK_GAP_SECONDS = 0.2;
/** これより短いかたまりは、次とつなげる(1語だけの字幕がぱっと消えないように)。 */
const MIN_CHUNK_SECONDS = 0.6;
/** これより長くなったら、短い間でも分ける(秒)。 */
const MAX_CHUNK_SECONDS = 3;
/** 字幕は声の少し前に出す(秒)。 */
const LEAD_SECONDS = 0.05;
/** 声がこれより短い字幕は、2行に入り、手本の字幕1つの長さを超えなければ、隣とまとめる(秒。2026-12-19 案3)。 */
export const SHORT_VOICE_SECONDS = 0.8;
/** 手本の字幕1つの長さが分からない時の、まとめた字幕の長さの上限(秒)。 */
const DEFAULT_MERGED_SECONDS = 2;
/** 前の字幕の続きの語を次へ移す時、前に残す最短の時間(秒)。 */
const MIN_PHRASE_SECONDS = 0.6;
/** 次の字幕までの間がこれより短ければ、字幕を出したままにする(秒)。 */
const HOLD_GAP_SECONDS = 1;
/** 1回にAIへ聞かせる音の数(2026-12-19 かたまりを細かくしたので40→80。1本の話を分けずに聞かせる)。 */
const CHUNKS_PER_REQUEST = 80;
export const SAMPLE_RATE = 16000;

export type SpeechChunk = { start: number; end: number; spans: [number, number][] };

/** 切れ目なく続く話は、この長さを超えたら、いちばん静かな所で分ける(秒。かたまりの最長に合わせて 4→3)。 */
const MAX_SPAN_SECONDS = 3;

/**
 * 長く続く話している区間を、中のいちばん静かな所(10msごとの音の大きさが一番小さい所)で分ける。
 * 区間の端から1秒以内では分けない。levels が無ければそのまま。
 */
export const splitLongSpans = (spans: [number, number][], levels?: Float32Array, frameSeconds = 0.01): [number, number][] => {
  if (!levels) return spans;
  const out: [number, number][] = [];
  const split = (a: number, b: number) => {
    if (b - a <= MAX_SPAN_SECONDS) {
      out.push([a, b]);
      return;
    }
    const from = Math.ceil((a + 1) / frameSeconds);
    const to = Math.floor((b - 1) / frameSeconds);
    let best = -1;
    // 静かさを優先し、同じくらいなら真ん中に近い所(真ん中から1秒離れるごとに1dB)
    const mid = (a + b) / 2;
    const score = (f: number) => levels[f] + Math.abs(f * frameSeconds - mid);
    for (let f = from; f <= Math.min(to, levels.length - 1); f++) if (best < 0 || score(f) < score(best)) best = f;
    if (best < 0) {
      out.push([a, b]);
      return;
    }
    const at = Math.round(best * frameSeconds * 100) / 100;
    split(a, at);
    split(at, b);
  };
  for (const [a, b] of spans) split(a, b);
  return out;
};

/** 話している区間を、間で短いかたまりに分ける。 */
export const groupSpeechChunks = (spans: [number, number][], levels?: Float32Array): SpeechChunk[] => {
  const chunks: SpeechChunk[] = [];
  for (const span of splitLongSpans(spans, levels)) {
    const last = chunks[chunks.length - 1];
    const gap = last ? span[0] - last.end : Infinity;
    const length = last ? last.end - last.start : 0;
    const join = last && (gap < BREAK_GAP_SECONDS || length < MIN_CHUNK_SECONDS) && span[1] - last.start <= MAX_CHUNK_SECONDS;
    if (last && join) {
      last.end = span[1];
      last.spans.push([span[0], span[1]]);
    } else chunks.push({ start: span[0], end: span[1], spans: [[span[0], span[1]]] });
  }
  return chunks;
};

/**
 * かたまりの中に字幕が2つ以上ある時、話している時間を文字数で分け、分け目を近くの間(0.6秒以内)に寄せる。
 * 返すのは、字幕ごとの出始めの秒。
 */
export const splitChunkStarts = (chunk: SpeechChunk, texts: string[], levels?: Float32Array, frameSeconds = 0.01): number[] => {
  if (texts.length <= 1) return [chunk.start];
  const voiced = chunk.spans.reduce((sum, [a, b]) => sum + (b - a), 0);
  const total = texts.reduce((sum, text) => sum + Math.max(1, [...text].length), 0);
  const atVoiced = (target: number) => {
    let left = target;
    for (const [a, b] of chunk.spans) {
      if (left <= b - a) return a + left;
      left -= b - a;
    }
    return chunk.end;
  };
  const gaps = chunk.spans.slice(1).map((span, i) => (chunk.spans[i][1] + span[0]) / 2);
  const starts = [chunk.start];
  let chars = 0;
  for (let i = 1; i < texts.length; i++) {
    chars += Math.max(1, [...texts[i - 1]].length);
    const guess = atVoiced((voiced * chars) / total);
    const near = gaps.filter((gap) => Math.abs(gap - guess) <= 0.6 && gap > starts[starts.length - 1] + 0.3);
    // 間が無ければ、近く(0.5秒以内)のいちばん静かな所(言葉の切れ目)に寄せる。文字数の割合だけだと、話す速さのむらで0.2〜0.3秒ずれた
    const valley = () => {
      if (!levels) return guess;
      const lowest = Math.max(starts[starts.length - 1] + 0.3, guess - 0.5, chunk.start + 0.2);
      const highest = Math.min(guess + 0.5, chunk.end - 0.2);
      let best = -1;
      let bestScore = Infinity;
      for (let f = Math.ceil(lowest / frameSeconds); f <= Math.floor(highest / frameSeconds) && f < levels.length; f++) {
        // 静かさを優先し、同じくらいなら割合の位置に近い方(0.1秒離れるごとに1dB)
        const score = levels[f] + Math.abs(f * frameSeconds - guess) * 10;
        if (score < bestScore) {
          bestScore = score;
          best = f;
        }
      }
      return best < 0 ? guess : best * frameSeconds;
    };
    const at = near.length > 0 ? near.reduce((best, gap) => (Math.abs(gap - guess) < Math.abs(best - guess) ? gap : best)) : valley();
    starts.push(Math.max(starts[starts.length - 1] + 0.3, at));
  }
  return starts;
};

/** 前の字幕の続きの語で始まる字幕(「しか噛んでないんで」「を見て」)。「はい」は前にくっつけない。 */
const DEPENDENT_START = /^(しか|って|けど|とか|ので|のに|から|まで|より|だけ|ほど|くらい|ぐらい|みたい|が|を|は(?!い)|へ|に)/;

/**
 * 息継ぎの所で切ると、「奥歯で|しか噛んでないんで」のように、意味の途中で字幕が分かれることがある。
 * 次の字幕が前の言葉の続きで始まる時は、前の字幕の最後の文節を次の字幕へ移し、境目の秒もその分だけ前にずらす
 * (移した文節を話している所から、次の字幕を出す)。前の字幕が1文節だけなら、まるごと次の字幕とまとめる。
 */
export const reattachDanglingStarts = (phrases: CaptionPhrase[], maxChars: number): CaptionPhrase[] => {
  const result = phrases.map((phrase) => ({ ...phrase }));
  for (let i = 1; i < result.length; i++) {
    const prev = result[i - 1];
    const cur = result[i];
    if (!DEPENDENT_START.test(cur.text) || cur.start - prev.end > HOLD_GAP_SECONDS) continue;
    const ends = phraseEnds(prev.text);
    const cut = ends.length >= 2 ? ends[ends.length - 2] : 0;
    const head = prev.text.slice(0, cut).trim();
    const tail = prev.text.slice(cut).trim();
    const joined = `${tail}${cur.text}`;
    if ([...joined].length > maxChars) continue;
    if (!head) {
      cur.start = prev.start;
      cur.text = joined;
      result.splice(--i, 1);
      continue;
    }
    const boundary = prev.end - (prev.end - prev.start) * ([...tail].length / [...prev.text].length);
    if (boundary - prev.start < MIN_PHRASE_SECONDS) continue;
    prev.text = head;
    prev.end = boundary;
    cur.start = boundary;
    cur.text = joined;
  }
  return result;
};

/** 字幕が長すぎる時(型の字幕の幅で2行に入らない時)は、真ん中に近い文節の切れ目で分ける。 */
export const splitLongCaption = (text: string, maxChars: number): string[] => {
  const length = [...text].length;
  if (length <= maxChars) return [text];
  const ends = phraseEnds(text).slice(0, -1);
  if (ends.length === 0) return [text];
  const cut = ends.reduce((best, end) => (Math.abs(end - text.length / 2) < Math.abs(best - text.length / 2) ? end : best));
  return [...splitLongCaption(text.slice(0, cut).trim(), maxChars), ...splitLongCaption(text.slice(cut).trim(), maxChars)].filter(Boolean);
};

/**
 * 声が短い(0.8秒未満)字幕を、隣の字幕とまとめる(2026-12-19 MASAKIさん 案3)。
 * まとめるのは、2行に入り(maxChars 以内)、まとめた長さが手本の字幕1つの長さ(mergedMaxSeconds)以内の時だけ。
 * 前と次のどちらともまとめられる時は、まとめた長さが短い方。まとめられない字幕はそのまま
 * (前は0.6秒に引き伸ばし、隣の字幕の言葉がその時間に入っていた)。間に空白を入れる(そのままつなぐと「八重歯八重歯は2位です」のように読めなかった)
 */
export const mergeShortVoiced = (phrases: CaptionPhrase[], spans: [number, number][], maxChars: number, mergedMaxSeconds: number): CaptionPhrase[] => {
  const result = phrases.map((phrase) => ({ ...phrase }));
  const voiced = (phrase: CaptionPhrase) => spans.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, phrase.end) - Math.max(a, phrase.start)), 0);
  const fits = (first: CaptionPhrase, second: CaptionPhrase) =>
    second.start - first.end < HOLD_GAP_SECONDS &&
    [...first.text].length + 1 + [...second.text].length <= maxChars &&
    second.end - first.start <= mergedMaxSeconds;
  for (let i = 0; i < result.length; i++) {
    const phrase = result[i];
    if (voiced(phrase) >= SHORT_VOICE_SECONDS) continue;
    const prev = result[i - 1];
    const next = result[i + 1];
    const withPrev = prev && fits(prev, phrase) ? phrase.end - prev.start : Infinity;
    const withNext = next && fits(phrase, next) ? next.end - phrase.start : Infinity;
    if (withPrev === Infinity && withNext === Infinity) continue;
    if (withNext <= withPrev) {
      next.start = phrase.start;
      next.text = `${phrase.text}　${next.text}`;
      result.splice(i, 1);
      i -= 1;
    } else {
      prev.end = phrase.end;
      prev.text = `${prev.text}　${phrase.text}`;
      result.splice(i, 1);
      i -= 2;
    }
    if (i < -1) i = -1;
  }
  return result;
};

/** かたまりと、かたまりごとの字幕から、字幕のかたまり(元の動画の秒)を作る。 */
export const phrasesFromChunks = (
  chunks: SpeechChunk[],
  textsByChunk: string[][],
  levels?: Float32Array,
  maxChars = CLIP_CAPTION_MAX_CHARS,
  /** まとめた字幕の長さの上限(手本の字幕1つの長さ。秒)。 */
  mergedMaxSeconds = DEFAULT_MERGED_SECONDS
): CaptionPhrase[] => {
  let phrases: CaptionPhrase[] = [];
  chunks.forEach((chunk, i) => {
    const texts = (textsByChunk[i] ?? []).map((text) => text.trim()).filter(Boolean).flatMap((text) => splitLongCaption(text, maxChars));
    if (texts.length === 0) return;
    const starts = splitChunkStarts(chunk, texts, levels);
    texts.forEach((text, k) => {
      phrases.push({ start: Math.max(0, starts[k] - LEAD_SECONDS), end: k + 1 < texts.length ? starts[k + 1] - LEAD_SECONDS : chunk.end, text });
    });
  });
  phrases = reattachDanglingStarts(phrases, maxChars);
  phrases = mergeShortVoiced(phrases, chunks.flatMap((chunk) => chunk.spans), maxChars, mergedMaxSeconds);
  // 次の字幕までの短い間は、字幕を出したままにする
  for (let i = 0; i + 1 < phrases.length; i++) {
    if (phrases[i + 1].start - phrases[i].end < HOLD_GAP_SECONDS) phrases[i].end = phrases[i + 1].start;
  }
  return phrases.map((phrase) => ({ ...phrase, start: Math.round(phrase.start * 100) / 100, end: Math.round(phrase.end * 100) / 100 }));
};

/** 16bitの音の生データを、WAVの形にする。 */
export const toWav = (pcm: Int16Array): Buffer => {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length * 2, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length * 2, 40);
  return Buffer.concat([header, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.length * 2)]);
};

export const readPcm = async (absoluteVideoPath: string): Promise<Int16Array> => {
  const result = await RenderInternals.callFf({
    bin: "ffmpeg",
    args: ["-v", "error", "-i", absoluteVideoPath, "-vn", "-ac", "1", "-ar", String(SAMPLE_RATE), "-c:a", "pcm_s16le", "-f", "wav", "-"],
    indent: false,
    logLevel: "error",
    binariesDirectory: null,
    cancelSignal: undefined,
    options: { encoding: "buffer", maxBuffer: 1024 * 1024 * 1024, stripFinalNewline: false },
  });
  const wav = result.stdout as unknown as Buffer;
  const at = wav.indexOf("data") + 8;
  const bytes = wav.subarray(at, wav.length - ((wav.length - at) % 2));
  return new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
};

/**
 * 切った音を全部、順に聞かせて、音ごとに字幕を作ってもらう。
 * 1つずつ別に聞かせると、前後の話が分からず、聞き間違い・言っていない文が出た。全部を順に聞かせると正確だった。
 * 順番を取り違えないよう、音ごとに長さ(秒)を書き添える。
 */
export const SPEECH_CAPTION_PROMPT = (lengths: number[], maxChars = CLIP_CAPTION_MAX_CHARS) => `
上の【音1】〜【音${lengths.length}】は、1本の動画の話し声を、息継ぎの所で順に短く切った物です(続けて聞くと1つの話になります)。
音ごとに、その音の中で話している言葉だけを、ショート動画の字幕にしてください。
- 聞こえた言葉をもとにし、内容を足したり変えたりしない。前後の音の言葉を入れない。
- 音の長さ(秒)を書き添えています。字幕の量は、その長さで話せる量にしてください(日本語はふつう1秒に5〜8文字ほど)。
- 音の頭が、前の音の言葉の続き(「けど」「て」「かなと」のような語尾だけ)の時は、その語尾は前の音の最後の字幕に付け、この音には書かない。
- 「えー」「あの」などの言い淀みは外し、読みやすい書き言葉に整える(言い直しは、言い直した後の言葉だけ)。字幕の終わりに「。」は付けない。
- 1つの字幕は全角${maxChars}文字以内。長い時は、話した順に2つ以上の字幕に分ける(意味の切れ目で。「奥歯で/しか噛んでない」のように、言葉の続きの途中では分けない)。
- 話していない音・聞き取れない音は、字幕を空の配列にする。
`.trim();

/** 話している1秒あたりの文字数がこの外なら、音と字幕の取り違えを疑って聞き直す。 */
const MIN_CHARS_PER_SECOND = 1.5;
const MAX_CHARS_PER_SECOND = 13;

/** 声のかたまりごとに書き起こして、字幕のかたまり(元の動画の秒)を返す。 */
export const transcribeBySpeech = async (
  absoluteVideoPath: string,
  activity: SpeechActivity,
  /** 字幕にした文(確かめる時用)。 */
  onHeard?: (heard: { start: number; end: number; heard: string }[]) => void,
  /** 1つの字幕の文字数の上限(字幕の幅で1行に入る量。2026-12-24 鈴木さん: テロップは2行以上に改行しない。前は2行に入る量)。 */
  maxChars = CLIP_CAPTION_MAX_CHARS,
  /** まとめた字幕の長さの上限(手本の字幕1つの長さ。秒)。 */
  mergedMaxSeconds = DEFAULT_MERGED_SECONDS
): Promise<CaptionPhrase[]> => {
  // ローカルだけの生成(LOCAL_GEN=1): 回1の表示用の字幕と、カルテ(Whisper の言葉の秒)の秒を使う
  if (isLocalMode()) return localCaptionPhrases();
  const chunks = groupSpeechChunks(activity.spans, activity.levels);
  if (chunks.length === 0) return [];
  const pcm = await readPcm(absoluteVideoPath);
  const { askJson, STEP_MODEL } = await import("./ai");
  const voicedOf = (chunk: SpeechChunk) => chunk.spans.reduce((sum, [x, y]) => sum + (y - x), 0);
  const textsByChunk: string[][] = chunks.map(() => []);
  for (let from = 0; from < chunks.length; from += CHUNKS_PER_REQUEST) {
    const batch = chunks.slice(from, from + CHUNKS_PER_REQUEST);
    const parts: Part[] = batch.flatMap((chunk, i) => {
      // 前後に少し余白を付けて切る(言葉の頭と終わりが欠けないように)
      const a = Math.max(0, Math.floor((chunk.start - 0.08) * SAMPLE_RATE));
      const b = Math.min(pcm.length, Math.ceil((chunk.end + 0.08) * SAMPLE_RATE));
      return [{ text: `【音${i + 1}(${(chunk.end - chunk.start).toFixed(1)}秒)】` }, { inlineData: { mimeType: "audio/wav", data: toWav(pcm.subarray(a, b)).toString("base64") } }];
    });
    const ask = () =>
      askJson({
        model: STEP_MODEL,
        label: "声のかたまりごとの字幕",
        parts: [...parts, { text: SPEECH_CAPTION_PROMPT(batch.map((chunk) => Math.round((chunk.end - chunk.start) * 10) / 10), maxChars) }],
        timeoutMs: 300_000,
        schema: {
          type: Type.OBJECT,
          properties: {
            items: {
              type: Type.ARRAY,
              items: { type: Type.OBJECT, properties: { index: { type: Type.NUMBER }, captions: { type: Type.ARRAY, items: { type: Type.STRING } } }, required: ["index", "captions"] },
            },
          },
          required: ["items"],
        },
        parse: z.object({ items: z.array(z.object({ index: z.number(), captions: z.array(z.string()) })) }),
      });
    // 文字の量が音の長さに合わない音の数(少ないほど、音と字幕の取り違えが無い)
    const misfits = (answer: Awaited<ReturnType<typeof ask>>) =>
      batch.filter((chunk, i) => {
        const chars = (answer.items.find((x) => x.index === i + 1)?.captions ?? []).join("").length;
        const voiced = voicedOf(chunk);
        if (voiced < 0.6) return false;
        const rate = chars / voiced;
        return rate < MIN_CHARS_PER_SECOND || rate > MAX_CHARS_PER_SECOND;
      }).length;
    // 聞き直しの分も、初めから同時に頼んでおく(2026-12-23 生成の高速化。12/23 の4本のうち3本で聞き直しが働き、1回70〜80秒を順に待っていた)。
    // 使うかどうかの決め方は今までと同じ(1回目の文字の量が音の長さに合わない時だけ、合わない数の少ない方)。使わない時の答えは捨てる
    const spare = ask().catch(() => null);
    let answer = await ask();
    if (misfits(answer) > Math.max(1, batch.length * 0.1)) {
      const again = await spare;
      if (again && misfits(again) < misfits(answer)) answer = again;
    }
    batch.forEach((_, i) => {
      const item = answer.items.find((x) => x.index === i + 1);
      // 字幕には「。」を付けない(手本の字幕に句点は無い。文の途中の「。」は空白にする)
      textsByChunk[from + i] = (item?.captions ?? [])
        .map((text) => text.replace(/[。．]+$/u, "").replace(/[。．]+/gu, "　").trim())
        .map((text) => [...text].slice(0, CLIP_CAPTION_MAX_CHARS + 6).join(""));
    });
  }
  onHeard?.(chunks.map((chunk, i) => ({ start: chunk.start, end: chunk.end, heard: textsByChunk[i].join(" / ") })));
  return phrasesFromChunks(chunks, textsByChunk, activity.levels, maxChars, mergedMaxSeconds);
};
