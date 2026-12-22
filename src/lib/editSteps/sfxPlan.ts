/**
 * 工程11(画面の工程7): 効果音を置く。
 * - 効果音は、画面で何かが起きた瞬間にだけ鳴らす(ふつうの字幕が替わるだけの所では鳴らさない)
 * - 繰り返す出来事(見出し・次の項目・写真・枠に入る・点数・印)は、その動画で決めた同じ音を毎回鳴らす
 * - 強調の字幕は一部だけ鳴らし(どれにするかはAIが選ぶ)、言葉の意味に合う分類の音を使う
 * - 2026-12-15 内藤さん: 強調の字幕の音は、工程6で決めたネガティブ/ポジティブ(文字スタイルの側)で分類を決める。
 *   ネガティブの字幕は【ネガティブ】、ポジティブの字幕は【ポジティブ】から選ぶ
 * - 0.7秒以内に続けて鳴らさない・どの10秒をとっても5個まで(完成動画では多くて4〜5個)
 * 音の候補は、2026-12-15 内藤さんが効果音を11の分類に分けた物(Downloads/動画生成/SE。ピースさん経由)。
 * 音のファイルは、前にもらった50個(public/audio/naito-sfx)と同じ物(48個。中身が同じことを確かめた)。
 */
import type { ProjectSegment } from "@/lib/videoProject";
import type { StepState } from "./logic";
import { ctaStageStart, fillStartSeconds, plainTitle, TOPIC_FRAME, type ReferenceTemplate } from "./template";
import { TONE_NAME, textStyleTone, type TextStyleTone } from "./textStyleCatalog";

const naito = (file: string) => `exact:audio/naito-sfx/${file}.mp3`;

/** 分類の使い道。強調の字幕に使う分類・画面に物が出る時の分類・大事な所の分類。 */
export type SeUse = "emphasis" | "object" | "point";
export type SeSound = { id: string; label: string };
export type SeCategory = { key: string; name: string; use: SeUse; meaning: string; sounds: SeSound[] };

/** 内藤さんの効果音の分類(フォルダーの名前と中身のとおり)。meaning は、AIが言葉の意味から分類を選ぶための説明。 */
export const SE_CATEGORIES: SeCategory[] = [
  {
    key: "positive",
    name: "ポジティブ",
    use: "emphasis",
    meaning: "良さ・称賛・うれしい・うまくいった・おすすめ・前向きな言い切り",
    sounds: [
      { id: naito("n01"), label: "きらきら輝く1" },
      { id: naito("n02"), label: "きらきら輝く2" },
      { id: naito("n03"), label: "きらきら輝く3" },
      { id: naito("n04"), label: "きらーん" },
      { id: naito("n09"), label: "キラッ1" },
      { id: naito("n10"), label: "キラッ2" },
      { id: naito("n26"), label: "和太鼓でカカッ" },
      { id: naito("n27"), label: "和太鼓でドドン" },
      { id: naito("n28"), label: "和太鼓でドン" },
      { id: naito("n31"), label: "小鼓（こつづみ）" },
      { id: naito("n33"), label: "拍子木1" },
      { id: naito("n34"), label: "拍子木2" },
    ],
  },
  {
    key: "negative",
    name: "ネガティブ",
    use: "emphasis",
    meaning: "残念・不安・失敗・損・悪い知らせ・気をつけてほしいこと",
    sounds: [
      { id: naito("n23"), label: "ピアノの単音" },
      { id: naito("n25"), label: "不安（ピアノ演奏）" },
      { id: naito("n46"), label: "鈴を鳴らす" },
    ],
  },
  {
    key: "tsukkomi",
    name: "ツッコミ",
    use: "emphasis",
    meaning: "ツッコミ・打ち消し・「いやいや」「ダメ」と言い切る所",
    sounds: [
      { id: naito("n21"), label: "ビシッとツッコミ2" },
      { id: naito("n22"), label: "ビシッとツッコミ3" },
      { id: naito("n30"), label: "小パンチ" },
      { id: naito("n32"), label: "打撃6" },
    ],
  },
  {
    key: "quiz",
    name: "クイズ",
    use: "emphasis",
    meaning: "問いかけ(出題)・正解・不正解・答え合わせ",
    sounds: [
      { id: naito("n12"), label: "クイズ出題1" },
      { id: naito("n13"), label: "クイズ正解1" },
      { id: naito("n14"), label: "クイズ正解2" },
      { id: naito("n15"), label: "クイズ正解3" },
      { id: naito("n11"), label: "クイズ不正解1" },
    ],
  },
  {
    key: "ochame",
    name: "おちゃめ",
    use: "emphasis",
    meaning: "とぼけた・間抜け・ちょっとした失敗・笑える所",
    sounds: [
      { id: naito("n24"), label: "ポカンとげんこつ" },
      { id: naito("n47"), label: "間抜け1" },
      { id: naito("n48"), label: "間抜け3" },
      { id: naito("n49"), label: "間抜け4" },
      { id: naito("n50"), label: "間抜け5" },
    ],
  },
  {
    key: "cute",
    name: "かわいい",
    use: "emphasis",
    meaning: "かわいい・やわらかい・ほっこりする所",
    sounds: [
      { id: naito("n05"), label: "ぷにん" },
      { id: naito("n06"), label: "ぷよっ" },
      { id: naito("n07"), label: "ぷよん" },
    ],
  },
  {
    key: "aseru",
    name: "焦る",
    use: "emphasis",
    meaning: "焦り・ドキッとする・ひやっとする・まずいと気づく所",
    sounds: [
      { id: naito("n16"), label: "ニュッ1" },
      { id: naito("n17"), label: "ニュッ2" },
      { id: naito("n18"), label: "ニュッ3" },
    ],
  },
  {
    key: "gaya",
    name: "ガヤ、盛り上げ",
    use: "emphasis",
    meaning: "盛り上がり・拍手したくなる成果や発表",
    sounds: [{ id: naito("n29"), label: "大勢で拍手" }],
  },
  {
    key: "partial",
    name: "部分強調使用",
    use: "emphasis",
    meaning: "上のどれにも当たらない、ふつうの強調(大事な言葉・名前・数字の念押し)",
    sounds: [{ id: naito("n36"), label: "決定、ボタン押下28" }],
  },
  {
    key: "object",
    name: "オブジェクト表示",
    use: "object",
    meaning: "タイトル・見出し・次の項目・写真・図が画面に出る時",
    sounds: [
      { id: naito("n08"), label: "カーソル移動1" },
      { id: naito("n19"), label: "パッ" },
      { id: naito("n20"), label: "パパッ" },
      { id: naito("n40"), label: "決定ボタンを押す1" },
      { id: naito("n41"), label: "決定ボタンを押す13" },
    ],
  },
  {
    key: "point",
    name: "[オブジェクト表示]重要、まとめ、ポイント",
    use: "point",
    meaning: "大事な所・まとめ・ポイントが出る時(選ばれた方の印・点数・締めの一言)",
    sounds: [
      { id: naito("n35"), label: "決定、ボタン押下17" },
      { id: naito("n37"), label: "決定、ボタン押下3" },
      { id: naito("n39"), label: "決定、ボタン押下41" },
      { id: naito("n42"), label: "決定ボタンを押す26" },
      { id: naito("n43"), label: "決定ボタンを押す4" },
      { id: naito("n44"), label: "決定ボタンを押す5" },
    ],
  },
];

/** AIに見せる音の一覧(分類の順に通し番号。番号は1から)。 */
export const SE_SOUNDS: (SeSound & { category: SeCategory })[] = SE_CATEGORIES.flatMap((category) => category.sounds.map((sound) => ({ ...sound, category })));
const soundNo = (id: string) => SE_SOUNDS.findIndex((sound) => sound.id === id) + 1;
const categoryOfNo = (no: number) => SE_SOUNDS[no - 1]?.category;

/**
 * 動画で鳴らしてよい音か(2026-12-22 MASAKIさんの決め): MASAKIさんが分類した11分類の音(Downloads/動画生成/SE。SE_CATEGORIES の48個)だけ。
 * チームの音(team-sfx。完成動画から切り出した音のコピー)・プリセットの音(presets/sfx)・手本から切り出した音(exact-sfx)は鳴らさない(ファイルは残す)。
 */
const SE_IDS = new Set(SE_SOUNDS.map((sound) => sound.id));
export const isSeSound = (id: string) => SE_IDS.has(id);

/**
 * 工程7の最後の確かめ: 11分類に無い音が付いたクリップは、前に選んだ11分類の音(before)に戻す。それも無ければ鳴らさない。
 * 戻した数も返す(記録用)。
 */
export const onlySeSounds = <S extends { emphasisSfxPresetId?: string }>(segments: S[], before: S[]): { segments: S[]; replaced: number } => {
  let replaced = 0;
  const result = segments.map((segment, i) => {
    const id = segment.emphasisSfxPresetId;
    if (!id || isSeSound(id)) return segment;
    replaced++;
    const previous = before[i]?.emphasisSfxPresetId;
    return { ...segment, emphasisSfxPresetId: previous && isSeSound(previous) ? previous : undefined };
  });
  return { segments: result, replaced };
};

/** 強調の字幕に使える音か(分類の「強調」の音)。 */
export const isEmphasisSe = (id: string) => SE_SOUNDS.some((sound) => sound.id === id && sound.category.use === "emphasis");

/** 繰り返す出来事の音(1本の中で毎回同じ)。object: タイトル・見出し・項目、photo: 写真・図、point: 印・点数、closing: 締め。 */
export type StructureSounds = { object: string; photo: string; point: string; closing: string };
const byLabel = (key: string, label: string) => SE_CATEGORIES.find((category) => category.key === key)!.sounds.find((sound) => sound.label === label)!.id;
/** AIが答えられなかった時の、繰り返す出来事の音。 */
export const DEFAULT_STRUCTURE_SOUNDS: StructureSounds = {
  object: byLabel("object", "パッ"),
  photo: byLabel("object", "パパッ"),
  point: byLabel("point", "決定、ボタン押下17"),
  closing: byLabel("point", "決定ボタンを押す5"),
};
/** 強調の字幕のネガティブ/ポジティブから、使う分類。 */
export const toneCategory = (tone: TextStyleTone | undefined): SeCategory => SE_CATEGORIES.find((category) => category.key === (tone === "negative" ? "negative" : "positive"))!;
/** 分類の中の音を、同じ音が続かないよう順に使う(AIの答えが使えない時)。 */
const rotatingSound = () => {
  const counts = new Map<string, number>();
  return (category: SeCategory) => {
    const n = counts.get(category.key) ?? 0;
    counts.set(category.key, n + 1);
    return category.sounds[n % category.sounds.length].id;
  };
};
/** AIが答えられなかった時の強調の音(ふつうの強調)。 */
export const DEFAULT_EMPHASIS_SOUND = byLabel("partial", "決定、ボタン押下28");

export type SfxEventKind = "締め" | "印" | "数字" | "見出し" | "項目" | "写真" | "冒頭" | "強調";
export type SfxEvent = { seconds: number; kind: SfxEventKind; text: string; segmentIndex: number; tone?: TextStyleTone };

/** 同じクリップに出来事が重なった時に、どれの音にするか(先ほど優先)。 */
const PRIORITY: SfxEventKind[] = ["締め", "印", "数字", "見出し", "項目", "写真", "冒頭", "強調"];
export const MIN_GAP_SECONDS = 0.7;
export const MAX_PER_TEN_SECONDS = 5;

const NUMBER_LIKE = /^[0-9０-９.,%％]+(点|位|%|％|割|個|本|万円|円)?$/;

const segmentStarts = (segments: ProjectSegment[]) => {
  const starts: number[] = [];
  let at = 0;
  for (const segment of segments) {
    starts.push(at);
    at += segment.durationInSeconds;
  }
  return { starts, total: at };
};

/** その秒を含むクリップの番号(音はクリップの頭で鳴る)。 */
const segmentAt = (starts: number[], seconds: number) => {
  let index = 0;
  for (let i = 0; i < starts.length; i++) if (starts[i] <= seconds + 0.05) index = i;
  return index;
};

/** 画面で起きる出来事(効果音を鳴らす候補)を集める。 */
export const collectSfxEvents = (state: StepState, template: ReferenceTemplate | null): SfxEvent[] => {
  const { starts, total } = segmentStarts(state.segments);
  if (state.segments.length === 0) return [];
  const events: SfxEvent[] = [];
  const push = (seconds: number, kind: SfxEventKind, text = "", tone?: TextStyleTone) => {
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > total) return;
    events.push({ seconds, kind, text, segmentIndex: segmentAt(starts, seconds), ...(tone ? { tone } : {}) });
  };
  // 冒頭: タイトル・枠が出る動画の頭
  // K-13: 冒頭にタイトルを真ん中に大きく出してから上へ動かす型では、動いて収まる時に鳴らす(正解の動画では1.8秒。0秒には鳴らない)
  if (state.globalOverlays.length > 0 || state.globalShapes.length > 0) push(template?.title?.intro?.seconds ?? 0, "冒頭", plainTitle(state.templateTitle ?? ""));
  // 枠・カード・見出しに項目が入る
  const startOf = fillStartSeconds(state);
  for (const fill of state.frameFills ?? []) {
    const start = startOf(fill);
    if (start === undefined) continue;
    const kind: SfxEventKind = fill.frame === TOPIC_FRAME ? "見出し" : NUMBER_LIKE.test(fill.label.trim()) ? "数字" : "項目";
    // K-13: 比べるカードの名前は、型どおりカードと一緒に最初から出しておくので、言った時に音は鳴らさない(正解の動画でも鳴っていない)
    if (template?.kind === "compare" && state.templateKind === "compare" && fill.frame !== TOPIC_FRAME) continue;
    push(start, kind, fill.label);
  }
  // 選ばれた方の丸
  const keyStart = new Map(state.segments.map((segment, i) => [segment.key, starts[i]]));
  for (const mark of state.templateMarks ?? []) {
    const start = keyStart.get(mark.key);
    if (start !== undefined) push(start, "印");
  }
  // 図の部品(写真・イラスト)が後から出る所
  for (const image of state.figureImages ?? []) {
    if ((image.startOffsetSeconds ?? 0) > 0.05) push(image.startOffsetSeconds ?? 0, "写真");
  }
  // 締めの一言
  const stageStart = ctaStageStart(state);
  if (template?.cta && state.templateCta?.trim()) push(stageStart ?? Math.max(0, total - template.cta.seconds), "締め", state.templateCta);
  // 板の中に出す項目名(手本でも、次の項目が出るたびに鳴っている)
  state.segments.forEach((segment, i) => {
    if (segment.plateItem && segment.caption.trim()) push(starts[i], "項目", segment.caption.replace(/\n/g, ""));
  });
  // 強調の字幕(同じ字幕の続きは除く)
  state.segments.forEach((segment, i) => {
    // カメラマン・司会進行の字幕は強調しないが、強調になっていても、ネガティブ/ポジティブの音は付けない(2026-12-15 内藤さん)
    if (segment.captionSpeakerRole === "camera" || segment.captionSpeakerRole === "host") return;
    if (segment.captionEmphasis && segment.captionAnimation !== "none" && segment.caption.trim()) push(starts[i], "強調", segment.caption.replace(/\n/g, ""), textStyleTone(segment.captionEmphasis.textStyleId));
  });
  // 締めの段が出ている間は、見出し・項目などは画面に出ないので鳴らさない(締めの音だけ)
  const shown = stageStart === undefined ? events : events.filter((event) => event.kind === "締め" || event.seconds < stageStart - 0.05);
  return shown.sort((a, b) => a.seconds - b.seconds || PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind));
};

const listOf = (use: SeUse) =>
  SE_CATEGORIES.filter((category) => category.use === use)
    .map((category) => `【${category.name}】${category.meaning}\n${category.sounds.map((sound) => `  ${soundNo(sound.id)}. ${sound.label}`).join("\n")}`)
    .join("\n");

/** AIに見せる、効果音の選び方の指示文。強調の字幕のどれに鳴らすかと、繰り返す出来事の音を、分類から選んでもらう。 */
export const EMPHASIS_SFX_PROMPT = (items: { index: number; seconds: number; text: string; nearStructure: boolean; tone?: TextStyleTone }[], targetCount: number) => `
次は、ショート動画の強調した字幕の一覧です。効果音を鳴らす字幕を選び、音を決めてください。音は、分類ごとに分けた次の一覧から選びます。
- 強調の字幕は全部には鳴らさない。今回は${targetCount}個前後を選ぶ。驚き・否定・称賛・ツッコミ・結論・数字の言い切りなど、感情や意味の強い言葉を優先する。
- 「近くで別の音が鳴る」と書いた字幕は、見出し・項目・印の音と重なるので、なるべく選ばない。
- 強調の字幕の音は、字幕に書いた(ネガティブ)(ポジティブ)で分類が決まっています。(ネガティブ)の字幕は【ネガティブ】から、(ポジティブ)の字幕は【ポジティブ】から選ぶ。
  ネガティブ=悪い結果・痛み・症状の悪化・怖さ・不安・デメリット・放置すると悪くなる話。ポジティブ=それ以外の全部(用語・数字・結論・答え・良い所・安さ・改善。本音・ツッコミも含む)。
  同じ分類の中でも音を使い分ける(同じ音が3回以上続かないように)。
強調の字幕に使う音:
${[toneCategory("positive"), toneCategory("negative")].map((category) => `【${category.name}】\n${category.sounds.map((sound) => `  ${soundNo(sound.id)}. ${sound.label}`).join("\n")}`).join("\n")}

画面に物が出る時の音(1本の中で毎回同じ音にする):
${listOf("object")}
${listOf("point")}
- objectSound: タイトル・見出し・次の項目が出る時の音。【オブジェクト表示】から1つ。
- photoSound: 写真・図の部品が出る時の音。【オブジェクト表示】から1つ。
- pointSound: 選ばれた方の印・点数が出る時の音。【[オブジェクト表示]重要、まとめ、ポイント】から1つ。
- closingSound: 最後の締めの一言が出る時の音。【[オブジェクト表示]重要、まとめ、ポイント】から、pointSound と別の物を1つ。
字幕:
${items.length > 0 ? items.map((item) => `[${item.index}] ${item.seconds.toFixed(1)}秒「${item.text}」(${TONE_NAME[item.tone ?? "positive"]})${item.nearStructure ? "(近くで別の音が鳴る)" : ""}`).join("\n") : "(強調の字幕はありません。picks は空にしてください)"}
選んだ字幕ごとに、index(字幕の番号)と sound(音の番号)を、言葉の強い順に並べて picks に入れてください。${targetCount}個より多く選ばないでください。
objectSound・photoSound・pointSound・closingSound には、音の番号を入れてください。
`.trim();

export type EmphasisPick = { index: number; sound: number };

/** AIが答えられなかった時: 1つおきに選び、ネガティブ/ポジティブの分類の音を順に使う。 */
export const fallbackEmphasisPicks = (tones: (TextStyleTone | undefined)[]): EmphasisPick[] => {
  const next = rotatingSound();
  return tones.flatMap((tone, index) => (index % 2 === 0 ? [{ index, sound: soundNo(next(toneCategory(tone))) }] : []));
};

/** AIが選んだ音を、字幕のネガティブ/ポジティブの分類の音だけにする(違う分類の音は、その分類の音に替える)。 */
export const keepToneSounds = (picks: EmphasisPick[], tones: (TextStyleTone | undefined)[]): EmphasisPick[] => {
  const next = rotatingSound();
  return picks.map((pick) => {
    const category = toneCategory(tones[pick.index]);
    return categoryOfNo(pick.sound)?.key === category.key ? pick : { ...pick, sound: soundNo(next(category)) };
  });
};

/** AIが答えた繰り返す出来事の音の番号を、分類に合う物だけ使う(合わない時は決まった音)。締めと印は別の音にする。 */
export const structureSoundsOf = (answer: { objectSound?: number; photoSound?: number; pointSound?: number; closingSound?: number }): StructureSounds => {
  const pick = (no: number | undefined, use: SeUse, fallback: string) => (no !== undefined && categoryOfNo(no)?.use === use ? SE_SOUNDS[no - 1].id : fallback);
  const point = pick(answer.pointSound, "point", DEFAULT_STRUCTURE_SOUNDS.point);
  let closing = pick(answer.closingSound, "point", DEFAULT_STRUCTURE_SOUNDS.closing);
  if (closing === point) closing = SE_CATEGORIES.find((category) => category.use === "point")!.sounds.find((sound) => sound.id !== point)!.id;
  return {
    object: pick(answer.objectSound, "object", DEFAULT_STRUCTURE_SOUNDS.object),
    photo: pick(answer.photoSound, "object", DEFAULT_STRUCTURE_SOUNDS.photo),
    point,
    closing,
  };
};

/**
 * 出来事とAIが選んだ強調から、クリップごとの効果音を決める。
 * 1つのクリップには1つの音(重なったら PRIORITY の先の物)。0.7秒以内に続く時は、優先の高い方を残す。
 * どの10秒をとっても5個を超える所は、強調の音から外す。
 */
export const placeSfx = (
  segments: ProjectSegment[],
  events: SfxEvent[],
  picks: EmphasisPick[],
  structure: StructureSounds = DEFAULT_STRUCTURE_SOUNDS
): ProjectSegment[] => {
  const emphasisEvents = events.filter((event) => event.kind === "強調");
  const chosenEmphasis = new Map<number, string>();
  for (const pick of picks) {
    const event = emphasisEvents[pick.index];
    const sound = SE_SOUNDS[pick.sound - 1];
    // 強調の字幕には、強調の分類の音だけを使う(画面に物が出る時の音は使わない)
    if (event && sound) chosenEmphasis.set(event.segmentIndex, sound.category.use === "emphasis" ? sound.id : DEFAULT_EMPHASIS_SOUND);
  }
  const soundOf = (event: SfxEvent): string | undefined => {
    switch (event.kind) {
      case "締め":
        return structure.closing;
      case "印":
      case "数字":
        return structure.point;
      case "見出し":
      case "項目":
      case "冒頭":
        return structure.object;
      case "写真":
        return structure.photo;
      case "強調":
        return chosenEmphasis.get(event.segmentIndex);
    }
  };
  // クリップごとに、いちばん優先の出来事
  const bySegment = new Map<number, SfxEvent>();
  for (const event of events) {
    if (!soundOf(event)) continue;
    const current = bySegment.get(event.segmentIndex);
    if (!current || PRIORITY.indexOf(event.kind) < PRIORITY.indexOf(current.kind)) bySegment.set(event.segmentIndex, event);
  }
  const { starts } = segmentStarts(segments);
  let chosen = [...bySegment.values()].sort((a, b) => starts[a.segmentIndex] - starts[b.segmentIndex]);
  // 0.7秒以内に続く時は、優先の高い方だけ
  const spaced: SfxEvent[] = [];
  for (const event of chosen) {
    const last = spaced[spaced.length - 1];
    if (last && starts[event.segmentIndex] - starts[last.segmentIndex] < MIN_GAP_SECONDS) {
      if (PRIORITY.indexOf(event.kind) < PRIORITY.indexOf(last.kind)) spaced[spaced.length - 1] = event;
      continue;
    }
    spaced.push(event);
  }
  chosen = spaced;
  // どの10秒をとっても5個まで(多い所は、その10秒の中の強調の音から外す)
  const inWindow = (from: number, seconds: number) => seconds >= from && seconds < from + 10;
  for (let guard = 0; guard < chosen.length; guard++) {
    const crowded = chosen.findIndex((event) => chosen.filter((other) => inWindow(starts[event.segmentIndex], starts[other.segmentIndex])).length > MAX_PER_TEN_SECONDS);
    if (crowded < 0) break;
    const from = starts[chosen[crowded].segmentIndex];
    const removable = chosen
      .map((event, i) => ({ event, i }))
      .filter(({ event }) => event.kind === "強調" && inWindow(from, starts[event.segmentIndex]));
    if (removable.length === 0) break;
    chosen = chosen.filter((_, i) => i !== removable[removable.length - 1].i);
  }
  const sounds = new Map(chosen.map((event) => [event.segmentIndex, soundOf(event)]));
  return segments.map((segment, i) => ({ ...segment, emphasisSfxPresetId: sounds.get(i) }));
};

/** AIに、強調の字幕のどれに鳴らすか・どの音にするかと、繰り返す出来事の音を、分類から選んでもらう。答えられなければ1つおき・決まった音。 */
export const pickEmphasisSfx = async (
  events: SfxEvent[],
  /** K-13: 手本の10秒あたりの効果音の数と、この動画の長さ(秒)。あれば、強調に鳴らす数を「手本と同じ密度の数 − 見出し・印などの音の数」までにする。 */
  reference?: { perTenSeconds: number; totalSeconds: number }
): Promise<{ picks: EmphasisPick[]; structure: StructureSounds; byAi: boolean }> => {
  if (events.length === 0) return { picks: [], structure: DEFAULT_STRUCTURE_SOUNDS, byAi: false };
  const emphasis = events.filter((event) => event.kind === "強調");
  const structureEvents = events.filter((event) => event.kind !== "強調");
  // 正解の動画は10秒に1.6個、生成は2.9個だった(強調に4割鳴らす決まりのため)。手本の数に合わせる
  const budget = reference
    ? Math.max(0, Math.round((reference.perTenSeconds * reference.totalSeconds) / 10) - new Set(structureEvents.map((event) => event.segmentIndex)).size)
    : undefined;
  const items = (budget === 0 ? [] : emphasis).map((event, index) => ({
    index,
    seconds: event.seconds,
    text: event.text,
    nearStructure: structureEvents.some((other) => Math.abs(other.seconds - event.seconds) < MIN_GAP_SECONDS),
    tone: event.tone,
  }));
  const tones = items.map((item) => item.tone);
  // 手本がある時は、手本の密度の数(budget)まで選ぶ(2026-12-03 鈴木さん「SEが進歩していない」。4割の決まりが先に効き、
  // 日韓の生成が10秒あたり1.7個で、手本の2.3個より少なかった)。手本が無い時は、完成動画18本の4割
  const targetCount = items.length === 0 ? 0 : budget !== undefined ? Math.min(budget, emphasis.length) : Math.max(1, Math.round(emphasis.length * 0.43));
  try {
    const { askJson, STEP_MODEL } = await import("./ai");
    const { Type } = await import("@google/genai");
    const { z } = await import("zod");
    const answer = await askJson({
      model: STEP_MODEL,
      label: "効果音を鳴らす強調",
      parts: [{ text: EMPHASIS_SFX_PROMPT(items, targetCount) }],
      schema: {
        type: Type.OBJECT,
        properties: {
          picks: {
            type: Type.ARRAY,
            items: { type: Type.OBJECT, properties: { index: { type: Type.NUMBER }, sound: { type: Type.NUMBER } }, required: ["index", "sound"] },
          },
          objectSound: { type: Type.NUMBER },
          photoSound: { type: Type.NUMBER },
          pointSound: { type: Type.NUMBER },
          closingSound: { type: Type.NUMBER },
        },
        required: ["picks", "objectSound", "photoSound", "pointSound", "closingSound"],
      },
      parse: z.object({
        picks: z.array(z.object({ index: z.number().int(), sound: z.number().int() })),
        objectSound: z.number().int().optional(),
        photoSound: z.number().int().optional(),
        pointSound: z.number().int().optional(),
        closingSound: z.number().int().optional(),
      }),
    });
    // AIが多く選びすぎた時は、強い順の先から、強調の数の半分まで(完成動画では4割ほど)
    const limit = budget !== undefined ? targetCount : Math.max(1, Math.ceil(emphasis.length * 0.5));
    const seen = new Set<number>();
    const picks = answer.picks
      .filter((pick) => pick.index >= 0 && pick.index < items.length && pick.sound >= 1 && pick.sound <= SE_SOUNDS.length)
      .filter((pick) => !seen.has(pick.index) && seen.add(pick.index))
      .slice(0, limit);
    return { picks: keepToneSounds(picks, tones), structure: structureSoundsOf(answer), byAi: true };
  } catch (error) {
    console.warn("[sfxPlan] 効果音をAIで選べませんでした(強調は1つおき・決まった音にします)", error);
    return { picks: fallbackEmphasisPicks(tones).slice(0, budget ?? Infinity), structure: DEFAULT_STRUCTURE_SOUNDS, byAi: false };
  }
};
