/** 2026-12-04 鈴木さんの予備の案: ふつうの字幕を白い縁＋この5色だけにする(水色・赤・緑・ピンク・オレンジ)。 */
export const FALLBACK_CAPTION_COLORS = ["#33B3C7", "#FF4B4B", "#2E9443", "#D65C91", "#E78A20"] as const;
export const FALLBACK_CAPTION_EDGE = "#FFFFFF";

/** 5色のうち、色の近さ(RGBの差の合計)が一番近い色。 */
export const nearestCaptionColor = (hex: string): string => {
  const rgb = (value: string) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
  const target = rgb(hex.toUpperCase());
  return [...FALLBACK_CAPTION_COLORS].sort(
    (a, b) => rgb(a).reduce((sum, v, i) => sum + Math.abs(v - target[i]), 0) - rgb(b).reduce((sum, v, i) => sum + Math.abs(v - target[i]), 0)
  )[0];
};

/**
 * 2026-12-15 内藤さん(ピースさん経由): ふつうの字幕の色は、話す人ごとに固定する(同じ人は動画の中でずっと同じ色)。
 * 女性はピンクかオレンジ、男性は緑か水色、カメラマンと司会進行は黒い字に白い縁。縁はどれも白。
 * 前の「型の色に一番近い5色のうちの1色」の代わり。赤(#FF4B4B)は今回の指定に入っていないので、ふつうの字幕には使わない。
 */
export const SPEAKER_CAPTION_COLORS = {
  female: ["#D65C91", "#E78A20"],
  male: ["#2E9443", "#33B3C7"],
} as const;
/** カメラマン・司会進行の字の色(縁は白)。 */
export const STAFF_CAPTION_COLOR = "#000000";
export const SPEAKER_CAPTION_EDGE = "#FFFFFF";

export type SpeakerGender = "female" | "male" | "unknown";
/** performer: 画面に映って話す出演者、camera: カメラの後ろで話すカメラマン(画面に映らない声)、host: 司会進行。 */
export type SpeakerRole = "performer" | "camera" | "host";
export type Speaker = { id: string; gender: SpeakerGender; role: SpeakerRole };

const rgbGap = (a: string, b: string) => {
  const rgb = (value: string) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
  const x = rgb(a.toUpperCase());
  const y = rgb(b.toUpperCase());
  return x.reduce((sum, v, i) => sum + Math.abs(v - y[i]), 0);
};

/**
 * 話す人ごとの字の色。speakers は、動画で初めて話す順。
 * - 出演者は、性別ごとに2色を順に使う。1人目は2色のうち手本の字幕の色(referenceColor。色が付いている時だけ)に近い方、2人目はもう1色。3人目からは順に繰り返す
 * - 性別が分からない出演者は、まだ誰にも使っていない色(水色・緑・ピンク・オレンジの順)。全部使っていれば水色
 * - カメラマン・司会進行は黒い字(縁は白)
 */
export const assignSpeakerColors = (speakers: Speaker[], referenceColor?: string | null): Map<string, string> => {
  const pairOf = (gender: "female" | "male"): string[] => {
    const pair: string[] = [...SPEAKER_CAPTION_COLORS[gender]];
    if (!referenceColor || !/^#[0-9A-Fa-f]{6}$/.test(referenceColor)) return pair;
    return pair.sort((a, b) => rgbGap(a, referenceColor) - rgbGap(b, referenceColor));
  };
  const counts = { female: 0, male: 0 };
  const used = new Set<string>();
  const colors = new Map<string, string>();
  for (const speaker of speakers) {
    if (colors.has(speaker.id)) continue;
    let color: string;
    if (speaker.role !== "performer") color = STAFF_CAPTION_COLOR;
    else if (speaker.gender === "unknown") {
      color = ["#33B3C7", "#2E9443", "#D65C91", "#E78A20"].find((candidate) => !used.has(candidate)) ?? "#33B3C7";
    } else {
      const pair = pairOf(speaker.gender);
      color = pair[counts[speaker.gender] % pair.length];
      counts[speaker.gender]++;
    }
    used.add(color);
    colors.set(speaker.id, color);
  }
  return colors;
};

/** 色の名前(説明の文に使う)。 */
export const speakerColorName = (color: string): string =>
  ({ "#D65C91": "ピンク", "#E78A20": "オレンジ", "#2E9443": "緑", "#33B3C7": "水色", "#000000": "黒(白い縁)" })[color.toUpperCase()] ?? color;

/** 字幕のかたまり(カットの切れ目をまたいで同じ字幕が続くクリップは1つ)。秒数は元の動画の秒数。 */
export type CaptionRun = { indexes: number[]; start: number; end: number; text: string };

export const captionRunsOf = (segments: { caption: string; startFromSeconds: number; durationInSeconds: number }[]): CaptionRun[] => {
  const runs: CaptionRun[] = [];
  segments.forEach((segment, i) => {
    if (!segment.caption.trim()) return;
    const last = runs[runs.length - 1];
    const end = segment.startFromSeconds + segment.durationInSeconds;
    if (last && last.indexes[last.indexes.length - 1] === i - 1 && segments[i - 1].caption === segment.caption) {
      last.indexes.push(i);
      last.end = end;
    } else runs.push({ indexes: [i], start: segment.startFromSeconds, end, text: segment.caption.replace(/\n/g, "") });
  });
  return runs;
};

/**
 * AIが見分けた話す人から、字幕のかたまりごとの色を決める。
 * - 話す人は、字幕で初めて話す順に並べ直してから色を決める(名前の順はAIまかせにしない)
 * - AIが答えなかった字幕は、1つ前の字幕と同じ人(最初なら、最初に話す人)とする
 * - 一覧に無い名前は、性別の分からない出演者とする
 */
export const speakerColorsOf = (
  answer: { speakers: (Speaker & { how?: string })[]; lines: { index: number; speaker: string }[] },
  runCount: number,
  referenceColor?: string | null
): {
  runColors: string[];
  /** 字幕のかたまりごとの、話す人の役。 */
  runRoles: SpeakerRole[];
  speakers: (Speaker & { how: string; color: string; count: number })[];
  mainColor: string;
} => {
  const byIndex = new Map(answer.lines.map((line) => [line.index, line.speaker]));
  const known = new Map(answer.speakers.map((speaker) => [speaker.id, speaker]));
  const fallbackId = answer.lines.find((line) => line.index >= 0 && line.index < runCount)?.speaker ?? answer.speakers[0]?.id ?? "A";
  const runSpeakers: string[] = [];
  for (let i = 0; i < runCount; i++) runSpeakers.push(byIndex.get(i) ?? runSpeakers[i - 1] ?? fallbackId);
  const order = [...new Set(runSpeakers)];
  const ordered: (Speaker & { how: string })[] = order.map((id) => {
    const speaker = known.get(id);
    return speaker ? { id, gender: speaker.gender, role: speaker.role, how: speaker.how ?? "" } : { id, gender: "unknown", role: "performer", how: "AIの人物の一覧に無かった" };
  });
  const colors = assignSpeakerColors(ordered, referenceColor);
  const runColors = runSpeakers.map((id) => colors.get(id) ?? "#33B3C7");
  const counts = new Map<string, number>();
  for (const id of runSpeakers) counts.set(id, (counts.get(id) ?? 0) + 1);
  const speakers = ordered.map((speaker) => ({ ...speaker, color: colors.get(speaker.id) ?? "#33B3C7", count: counts.get(speaker.id) ?? 0 }));
  const main = [...speakers].sort((a, b) => b.count - a.count)[0];
  const roleOfId = new Map(ordered.map((speaker) => [speaker.id, speaker.role]));
  const runRoles = runSpeakers.map((id) => roleOfId.get(id) ?? "performer");
  return { runColors, runRoles, speakers, mainColor: main?.color ?? "#33B3C7" };
};
