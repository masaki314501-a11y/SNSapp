import { z } from "zod";

/**
 * 回1 言葉を整える(ローカルだけの生成。2026-12-28 MASAKIさんの決め)。
 * 渡す物: 候補A・B(Whisper の2設定)・候補D(聞き直し。誘導あり)・素材ごとの言葉の一覧(手本の画面の文字・歯科の一覧)
 * 答え: 番号ごとの正しい文・話す人・自信の無い言葉・話の要約と項目・表示用の短い字幕(文を区切るだけ)
 * 秒はカルテだけが持つ。答えには秒を書かせない(字幕の秒は、区切った文字の位置を候補Aの言葉の秒に当てて求める)。
 */

export type Word = { start: number; end: number; word: string };
export type Segment = { start: number; end: number; text: string; words: Word[] };
export type RelistenTarget = { index: number; D: string; guided: boolean; selectable: boolean; reasons: string[] };
export type Round1Karte = {
  A: Segment[];
  B: Segment[];
  D: RelistenTarget[];
  glossary: { title: string[]; fromReference: string[]; dental: string[] };
  /** 固有名の一覧(手本の画面の文字・本人の入力。正式な表記と出どころ)。2026-12-29 決め2・5 */
  names: { official: string; source: string }[];
  faces: number;
  maxChars: number;
};

export const round1Schema = z.object({
  speakers: z.array(z.object({ id: z.number().int(), who: z.string() })),
  lines: z.array(
    z.object({
      index: z.number().int(),
      text: z.string(),
      from: z.enum(["A", "B", "D", "直した"]),
      speaker: z.number().int(),
      unsure: z.array(z.string()),
      note: z.string(),
    })
  ),
  summary: z.string(),
  items: z.array(z.object({ name: z.string(), rank: z.number().int().nullable(), lines: z.array(z.number().int()) })),
  order: z.enum(["順番通り", "順不同", "項目なし"]),
  captions: z.array(z.object({ line: z.number().int(), parts: z.array(z.string()) })),
  // 固有名と思う言葉(2026-12-29 決め2)。word は text の中の文字のまま。listed は固有名の一覧の、同じ物の表記(無ければ null)。official は正式と思う表記
  properNouns: z.array(
    z.object({
      word: z.string(),
      kind: z.enum(["人名", "グループ名", "曲名・作品名", "商品・サービス名", "店・医院・会社名", "地名", "その他"]),
      lines: z.array(z.number().int()),
      listed: z.string().nullable(),
      official: z.string(),
    })
  ),
});
export type Round1 = z.infer<typeof round1Schema>;

const wordsIn = (segments: Segment[], start: number, end: number) =>
  segments.flatMap((s) => s.words).filter((w) => start <= (w.start + w.end) / 2 && (w.start + w.end) / 2 < end);

export const round1Prompt = (karte: Round1Karte) => {
  const lines = karte.A.map((seg, i) => {
    const end = karte.A[i + 1]?.start ?? Number.POSITIVE_INFINITY;
    const b = wordsIn(karte.B, seg.start, end).map((w) => w.word).join("");
    const d = karte.D.find((t) => t.index === i + 1 && t.selectable);
    return `${i + 1}. A「${seg.text}」 B「${b}」${d ? ` D「${d.D}」(誘導あり)` : ""}`;
  }).join("\n");
  return `歯科医院のショート動画の素材の、話し言葉です。同じ音声を機械が聞き取った候補があります。
- A・B: 設定を変えて2回聞き取った物
- D: 聞き取りが怪しい所だけ、前後を広げて聞き直した物。言葉の一覧を手がかりに渡して聞いたので(誘導あり)、一覧の言葉に引っ張られることがあります。A か B と音が近い所だけ載せています

【言葉の一覧(この素材の手本の画面の文字と、歯科の言葉)】
手本のタイトル: ${karte.glossary.title.join(" / ") || "(なし)"}
手本の画面の言葉: ${karte.glossary.fromReference.join("、") || "(なし)"}
歯科の言葉: ${karte.glossary.dental.join("、")}

【固有名の一覧(正式な表記と、その出どころ)】
${karte.names.map((n) => `- ${n.official}(${n.source})`).join("\n") || "(なし)"}

【候補】
${lines}

【してほしいこと】
1. lines: 番号ごとに、話した言葉として正しい文を書く(全部の番号)。
   - 話し言葉のまま。言い換え・要約・つなぎ言葉の削除はしない
   - 読みが同じで漢字だけ違う物(矯正→強制 など)は、一覧と前後の文から正しい書き方にする。ただし「開口」「開咬」のように両方が歯科の言葉の時は、置き換えを決めつけず、前後の文で選ぶ
   - 音が落ちた・変わった物は、D があればそれを使ってよい。D も無く、A・B のどれにも音が無い言葉を入れる時(前後の文から推し量る時)は、その言葉を必ず unsure に入れる
   - from: 選んだ候補(A・B・D)。候補をもとに字を直した時は「直した」
   - unsure: 自信が無い言葉(text の中の文字のまま)。無ければ空。note: 何が分からないか(無ければ空)
   - speaker: 話す人の番号(speakers の id)。画面に映る顔の数は ${karte.faces} 人分です(同じ人が番号を分けて数えられていることがあります)
2. speakers: 話す人の一覧(例: 1=画面に映る歯科医師、2=画面の外の聞き手)
3. summary: 話の内容の要約(3文以内)
4. items: 話の中で順に紹介される項目(ランキングの症状・NG習慣の1つずつ など)。name は話の中の言葉のまま(lines の text に入っている言葉)。rank は順位があれば数、無ければ null。lines はその項目を話している番号
   order: 項目の発表の順(順番通り/順不同/項目なし)
5. captions: 表示用の字幕。番号ごとに、lines の text を、1つ全角${karte.maxChars}文字以内に区切る(parts をつなぐと text と同じになるように。文字を変えない・足さない・消さない。意味の切れ目で、言葉の途中では区切らない)。字幕の数を減らしたい時も文字は消さない
6. properNouns: text の中の固有名と思う言葉を全部(人名・グループ名・曲名や作品名・商品名・店や医院の名前・地名など)。
   - word: text の中の文字のまま。lines: その言葉がある番号
   - listed: 固有名の一覧の中の同じ物の表記(一覧の文字のまま)。一覧に無ければ null
   - official: 正式と思う表記(句点や記号も含めて。分からなければ word と同じ)
   - lines の text では、固有名は正しいと思う表記で書く(一覧にある物は一覧の表記)。一覧に無い物は、プログラムが確認の印を付けます`;
};

/** プログラムの検査。外れた所を文で返す。 */
export const round1Check = (karte: Round1Karte, answer: Round1): string[] => {
  const problems: string[] = [];
  const n = karte.A.length;
  const seen = new Map<number, number>();
  for (const line of answer.lines) seen.set(line.index, (seen.get(line.index) ?? 0) + 1);
  for (let i = 1; i <= n; i++) {
    if (!seen.has(i)) problems.push(`lines に番号 ${i} がありません`);
    else if (seen.get(i)! > 1) problems.push(`lines の番号 ${i} が重なっています`);
  }
  for (const index of seen.keys()) if (index < 1 || index > n) problems.push(`lines の番号 ${index} は候補にありません(1〜${n})`);
  const speakerIds = new Set(answer.speakers.map((s) => s.id));
  const byIndex = new Map(answer.lines.map((line) => [line.index, line]));
  for (const line of answer.lines) {
    if (!speakerIds.has(line.speaker)) problems.push(`番号 ${line.index} の話す人 ${line.speaker} が speakers にありません`);
    for (const word of line.unsure) if (!line.text.includes(word)) problems.push(`番号 ${line.index} の unsure「${word}」が text にありません`);
    if (line.from === "D" && !karte.D.some((t) => t.index === line.index && t.selectable)) problems.push(`番号 ${line.index} は D を選べません(載せていない)`);
  }
  for (const item of answer.items) {
    if (item.lines.length === 0) problems.push(`項目「${item.name}」の lines が空です`);
    for (const index of item.lines) if (!byIndex.has(index)) problems.push(`項目「${item.name}」の番号 ${index} がありません`);
    if (!item.lines.some((index) => byIndex.get(index)?.text.includes(item.name))) problems.push(`項目「${item.name}」の言葉が、その番号の text にありません(話していない言葉は項目名にしない)`);
  }
  const captioned = new Map<number, number>();
  for (const caption of answer.captions) {
    captioned.set(caption.line, (captioned.get(caption.line) ?? 0) + 1);
    const line = byIndex.get(caption.line);
    if (!line) {
      problems.push(`captions の番号 ${caption.line} は lines にありません`);
      continue;
    }
    const strip = (text: string) => text.replace(/[\s　]/g, "");
    if (strip(caption.parts.join("")) !== strip(line.text)) problems.push(`captions の番号 ${caption.line}: parts をつなぐと text と違います(「${caption.parts.join("/")}」と「${line.text}」)`);
    for (const part of caption.parts) {
      if ([...part.trim()].length === 0) problems.push(`captions の番号 ${caption.line}: 空の字幕があります`);
      if ([...part.trim()].length > karte.maxChars) problems.push(`captions の番号 ${caption.line}:「${part}」が${karte.maxChars}文字を超えています`);
    }
  }
  for (let i = 1; i <= n; i++) if (byIndex.get(i)?.text.trim() && !captioned.has(i)) problems.push(`captions に番号 ${i} がありません`);
  for (const noun of answer.properNouns) {
    if (noun.lines.length === 0) problems.push(`固有名「${noun.word}」の lines が空です`);
    for (const index of noun.lines) {
      const line = byIndex.get(index);
      if (!line) problems.push(`固有名「${noun.word}」の番号 ${index} がありません`);
      else if (!stripPeriods(line.text).includes(stripPeriods(noun.word))) problems.push(`固有名「${noun.word}」が番号 ${index} の text にありません`);
    }
    if (noun.listed !== null && !karte.names.some((n) => n.official === noun.listed)) problems.push(`固有名「${noun.word}」の listed「${noun.listed}」は固有名の一覧にありません(一覧の文字のまま書くか null)`);
  }
  return problems;
};

/** 照らし合わせでは「。」と空白を除いて比べる(2026-12-29 決め4)。 */
export const stripPeriods = (text: string) => text.replace(/[。．\s　]/g, "");

export type NameMark = { line: number; word: string; kind: string; reason: "正式な表記と違う" | "一覧に無い"; candidate: string; source: string };

/**
 * 固有名の確認の印(2026-12-29 決め2)。一覧に無い物と、一覧の正式な表記と違う物に付ける。
 * 字幕の文字は変えない(候補を出すだけ。決め3)。
 */
export const nameMarks = (karte: Round1Karte, answer: Round1): NameMark[] =>
  answer.properNouns.flatMap((noun) => {
    const entry = noun.listed === null ? null : karte.names.find((n) => n.official === noun.listed);
    if (entry && stripPeriods(entry.official) === stripPeriods(noun.word)) return [];
    const mark = entry
      ? { reason: "正式な表記と違う" as const, candidate: entry.official, source: entry.source }
      : { reason: "一覧に無い" as const, candidate: noun.official, source: "回1の Claude が正式と思う表記(出どころは未確認)" };
    return noun.lines.map((line) => ({ line, word: noun.word, kind: noun.kind, ...mark }));
  });

/**
 * 字幕の「。」を消す(手本の字幕に句点は無い。今のアプリの工程9と同じ: 終わりの「。」は消し、途中の「。」は空白)。
 * 固有名の中の「。」は消さない(2026-12-29 決め4)。
 */
export const dropPeriods = (text: string, names: string[]) => {
  const keep = names.filter((name) => /[。．]/.test(name) && text.includes(name));
  let out = text;
  keep.forEach((name, i) => (out = out.split(name).join(`\u0000${i}\u0000`)));
  out = out.replace(/[。．]+$/u, "").replace(/[。．]+/gu, "　").trim();
  keep.forEach((name, i) => (out = out.split(`\u0000${i}\u0000`).join(name)));
  return out;
};

/**
 * 表示用の字幕に秒を付ける(カルテの候補Aの言葉の秒から)。
 * 番号ごとに、A のその番号の言葉の時間を、区切った字幕の文字数の割合で分ける(言葉の切れ目に寄せる)。
 */
export const captionPhrases = (karte: Round1Karte, answer: Round1): { start: number; end: number; text: string; line: number }[] => {
  const names = [...karte.names.map((n) => n.official), ...answer.properNouns.map((n) => n.word)];
  const phrases: { start: number; end: number; text: string; line: number }[] = [];
  for (const caption of [...answer.captions].sort((a, b) => a.line - b.line)) {
    const seg = karte.A[caption.line - 1];
    if (!seg) continue;
    const words = seg.words.length ? seg.words : [{ start: seg.start, end: seg.end, word: seg.text }];
    const start = words[0].start;
    const end = words[words.length - 1].end;
    // 文字の数と秒の割り振りは元の文字で求め、表示する文字だけ「。」を消す
    const parts = caption.parts.map((p) => p.trim()).filter((p) => dropPeriods(p, names));
    const total = parts.reduce((sum, p) => sum + [...p].length, 0) || 1;
    // 言葉の切れ目の秒(区切りを寄せる先)
    const cuts = words.slice(1).map((w) => w.start);
    let at = start;
    let used = 0;
    parts.forEach((part, k) => {
      used += [...part].length;
      let to = k === parts.length - 1 ? end : start + ((end - start) * used) / total;
      if (k < parts.length - 1 && cuts.length) to = cuts.reduce((best, c) => (Math.abs(c - to) < Math.abs(best - to) && c > at ? c : best), cuts.find((c) => c > at) ?? to);
      phrases.push({ start: Math.round(at * 100) / 100, end: Math.round(Math.max(to, at + 0.1) * 100) / 100, text: dropPeriods(part, names), line: caption.line });
      at = Math.max(to, at + 0.1);
    });
  }
  return phrases;
};
