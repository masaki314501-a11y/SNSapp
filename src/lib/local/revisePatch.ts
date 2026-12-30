import { z } from "zod";
import { clipZoomSchema, imageOverlaySchema, shapeOverlaySchema, textOverlaySchema } from "@video/shared/schema";
import { CAPTION_ANIMATION_OPTIONS, CAPTION_FONT_FAMILY_OPTIONS, CAPTION_FONT_SIZE_OPTIONS, CAPTION_POSITION_OPTIONS, CAPTION_STYLE_OPTIONS } from "@video/shared/schema";
import type { EditableState, ReviseEditResult } from "@/lib/gemini/reviseEdit";
import { SFX_PRESETS } from "@/components/editor/audioPresets";

/**
 * ローカルモードの「AIに修正を頼む」(2026-12-30 MASAKIさん): claude -p には「どの番号の、どの項目を、何に変えるか」だけを答えさせ、
 * ここで今の編集内容に当てはめる(編集内容の全部を書き直させない)。変えた点の一覧は、当てはめる前と後の実際の差から作る。
 * 頼まれていない物は、もとの値をそのまま返す(数値の丸めもしない)。
 */

/** クロードが指せる物の種類。番号はどれも1から(画面の「場面3」「3番の字幕」と同じ数え方)。 */
export const TARGETS = ["字幕", "場面の文字", "場面の画像", "画面の文字", "画像", "枠", "効果音", "冒頭の見出し", "締め", "全体"] as const;
export type Target = (typeof TARGETS)[number];

/** 新しく足す画面の文字・枠の中身(書ける項目だけ。足した後に描く側の形で確かめる)。 */
export const newItemSchema = z.object({
  text: z.string().nullable().optional(),
  kind: z.enum(["rect", "circle"]).nullable().optional(),
  startOffsetSeconds: z.number().nullable().optional(),
  durationInSeconds: z.number().nullable().optional(),
  xPercent: z.number().nullable().optional(),
  yPercent: z.number().nullable().optional(),
  widthPercent: z.number().nullable().optional(),
  heightPercent: z.number().nullable().optional(),
  fontSizePx: z.number().nullable().optional(),
  color: z.string().nullable().optional(),
  strokeColor: z.string().nullable().optional(),
  backgroundColor: z.string().nullable().optional(),
  borderColor: z.string().nullable().optional(),
  borderWidthPx: z.number().nullable().optional(),
  fillColor: z.string().nullable().optional(),
  fillOpacity: z.number().nullable().optional(),
  cornerRadiusPx: z.number().nullable().optional(),
  rotationDeg: z.number().nullable().optional(),
  animation: z.string().nullable().optional(),
  fontFamily: z.string().nullable().optional(),
});
/** 1回の直しで足せる数(文字と枠を合わせて)。 */
export const MAX_ADDED_OBJECTS = 12;

export const patchSchema = z.object({
  target: z.enum(TARGETS),
  /** 何番の物か(1から)。冒頭の見出し・締め・全体は 1。 */
  number: z.number().int().min(1),
  /** 場面の文字・場面の画像の時、その場面の中の何番目か(1から)。 */
  subNumber: z.number().int().min(1).nullable().optional(),
  /** set=項目を変える / remove=物を消す(field があれば、その項目だけ消す) / add=新しく足す(効果音・画面の文字・枠) */
  op: z.enum(["set", "remove", "add"]),
  field: z.string().nullable().optional(),
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
  seconds: z.number().nullable().optional(),
  /** add で画面の文字・枠を足す時の中身(2026-12-30 内藤さん「オブジェクトを直す機能も欲しい」→ AIで足すこともできる)。書かない項目は描く側の既定の値 */
  item: newItemSchema.nullable().optional(),
});
export type Patch = z.infer<typeof patchSchema>;

export const answerSchema = z.object({
  patches: z.array(patchSchema).max(200),
  /** 出来ない依頼(声の調子・BGMの聞き分け・新しい絵を作る など)。変えずに理由を返す。 */
  cannot: z.array(z.object({ request: z.string(), reason: z.string() })).max(20),
});
export type ReviseAnswer = z.infer<typeof answerSchema>;

/** 項目ごとに、変えてよい名前(ここに無い項目は変えない)。 */
const TEXT_FIELDS = ["text", "startOffsetSeconds", "durationInSeconds", "xPercent", "yPercent", "fontSizePx", "color", "strokeColor", "backgroundColor", "rotationDeg", "animation", "fontFamily", "italic", "strokeWidthPx", "glowColor", "textAlign"];
const IMAGE_FIELDS = ["startOffsetSeconds", "durationInSeconds", "xPercent", "yPercent", "widthPercent", "heightPercent", "rotationDeg", "cornerRadiusPx", "animation"];
const SHAPE_FIELDS = ["kind", "startOffsetSeconds", "durationInSeconds", "xPercent", "yPercent", "widthPercent", "heightPercent", "borderColor", "borderWidthPx", "fillColor", "fillOpacity", "cornerRadiusPx", "animation"];
const CLIP_FIELDS = ["caption", "startFromSeconds", "durationInSeconds", "captionAnimation", "emphasisWords", "zoom.scale", "zoom.style", "zoom.focusXPercent", "zoom.focusYPercent"];
const SFX_FIELDS = ["startFromSeconds", "volume"];
const THEME_FIELDS = ["fontFamily", "captionPosition", "captionStyle", "fontSize"];
export const FIELDS_OF: Record<Target, string[]> = {
  字幕: CLIP_FIELDS,
  場面の文字: TEXT_FIELDS,
  場面の画像: IMAGE_FIELDS,
  画面の文字: TEXT_FIELDS,
  画像: IMAGE_FIELDS,
  枠: SHAPE_FIELDS,
  効果音: SFX_FIELDS,
  冒頭の見出し: ["headline", "subline"],
  締め: ["text"],
  全体: THEME_FIELDS,
};

const LABEL: Record<string, string> = {
  text: "文言", caption: "文言", startOffsetSeconds: "出る秒", durationInSeconds: "長さ(秒)", startFromSeconds: "元の動画の始めの秒",
  xPercent: "横の位置", yPercent: "縦の位置", fontSizePx: "字の大きさ", color: "色", strokeColor: "縁の色", backgroundColor: "帯の色",
  rotationDeg: "傾き", animation: "出し方", captionAnimation: "出し方", fontFamily: "書体", italic: "斜体", strokeWidthPx: "縁の太さ", glowColor: "光の色",
  textAlign: "行のそろえ方", widthPercent: "幅", heightPercent: "高さ", cornerRadiusPx: "角の丸み", kind: "形", borderColor: "枠線の色",
  borderWidthPx: "枠線の太さ", fillColor: "塗りの色", fillOpacity: "塗りの濃さ", volume: "音量", emphasisWords: "強調する言葉",
  zoom: "寄り", headline: "見出し", subline: "見出しの2行目", captionPosition: "字幕の位置", captionStyle: "字幕の形", fontSize: "字幕の大きさ",
};
const labelOf = (field: string) => (field.startsWith("zoom.") ? `寄りの${LABEL[field.slice(5)] ?? field.slice(5)}` : (LABEL[field] ?? field));

type Json = Record<string, unknown>;
const clone = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));
const show = (value: unknown): string => {
  if (value === undefined || value === null) return "なし";
  if (typeof value === "string") return `「${value.replace(/\n/g, "/").slice(0, 30)}」`;
  if (typeof value === "number") return String(Math.round(value * 100) / 100);
  if (Array.isArray(value)) return value.length ? value.map((v) => show(v)).join("・") : "なし";
  if (typeof value === "object") return "(まとめた値)";
  return String(value);
};

export type ApplyResult = { state: ReviseEditResult["state"]; rejected: string[] };

/**
 * 答えを今の編集内容に当てはめる。当てはめられない答え(番号が無い・項目が無い・値の形が違う・描けない値)は、
 * その1つだけ捨てて、理由を rejected に入れる。字幕の色(全体の色)は変えない。確認待ちの言葉を含む所は変えない。
 */
export const applyPatches = (input: EditableState, answer: ReviseAnswer, options: { heldWords: string[]; videoDurationInSeconds: number }): ApplyResult => {
  const rejected: string[] = [];
  const clips = input.clips.map((clip) => clone(clip)) as Json[];
  const globalOverlays = clone(input.globalOverlays) as Json[];
  const globalImages = clone(input.globalImages) as Json[];
  const globalShapes = clone(input.globalShapes ?? []) as Json[];
  const sfx = clone(input.sfx) as Json[];
  const theme = clone(input.theme) as Json;
  const hook = clone(input.hook) as Json | null;
  const cta = clone(input.cta) as Json | null;
  const removed = { clips: new Set<number>(), globalOverlays: new Set<number>(), globalImages: new Set<number>(), globalShapes: new Set<number>(), sfx: new Set<number>() };
  const clipRemoved = new Map<number, { overlays: Set<number>; images: Set<number> }>();
  const addedSfx: Json[] = [];
  let addedObjects = 0;
  const presetIds = new Set(SFX_PRESETS.map((p) => p.id));

  const held = (value: unknown) => (typeof value === "string" ? options.heldWords.find((word) => word && value.includes(word)) : undefined);
  const where = (patch: Patch) => `${patch.target}${patch.number}${patch.subNumber ? `の${patch.subNumber}番目` : ""}${patch.field ? `の${labelOf(patch.field)}` : ""}`;

  /** 並びの中の1つを選ぶ(なければ理由を入れて null)。 */
  const pick = (patch: Patch): { list: Json[]; index: number; removedSet: Set<number>; schema: z.ZodTypeAny | null } | null => {
    const i = patch.number - 1;
    const sub = (patch.subNumber ?? 0) - 1;
    switch (patch.target) {
      case "字幕":
        return clips[i] ? { list: clips, index: i, removedSet: removed.clips, schema: null } : null;
      case "画面の文字":
        return globalOverlays[i] ? { list: globalOverlays, index: i, removedSet: removed.globalOverlays, schema: textOverlaySchema } : null;
      case "画像":
        return globalImages[i] ? { list: globalImages, index: i, removedSet: removed.globalImages, schema: imageOverlaySchema } : null;
      case "枠":
        return globalShapes[i] ? { list: globalShapes, index: i, removedSet: removed.globalShapes, schema: shapeOverlaySchema } : null;
      case "効果音":
        return sfx[i] ? { list: sfx, index: i, removedSet: removed.sfx, schema: null } : null;
      case "場面の文字":
      case "場面の画像": {
        const key = patch.target === "場面の文字" ? "overlays" : "images";
        const list = clips[i]?.[key] as Json[] | undefined;
        if (!list?.[sub]) return null;
        const sets = clipRemoved.get(i) ?? { overlays: new Set<number>(), images: new Set<number>() };
        clipRemoved.set(i, sets);
        return { list, index: sub, removedSet: sets[key], schema: key === "overlays" ? textOverlaySchema : imageOverlaySchema };
      }
      default:
        return null;
    }
  };

  /** 値を、もとの値と同じ形に合わせる(数の欄に数、文字の欄に文字)。合わなければ null。 */
  const coerce = (field: string, before: unknown, value: Patch["value"]): { ok: true; value: unknown } | { ok: false } => {
    if (field === "emphasisWords") return typeof value === "string" ? { ok: true, value: value.split(/[、,]/).map((w) => w.trim()).filter(Boolean) } : { ok: false };
    if (typeof before === "number" || /Percent|Seconds|Px|Deg|volume|scale|Opacity/.test(field)) {
      const number = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
      return Number.isFinite(number) ? { ok: true, value: number } : { ok: false };
    }
    if (typeof before === "boolean" || field === "italic") return typeof value === "boolean" ? { ok: true, value } : { ok: false };
    if (value === null) return { ok: true, value: undefined };
    return typeof value === "string" ? { ok: true, value } : { ok: false };
  };

  const enumOk = (field: string, value: unknown) => {
    const options: Record<string, { value: string }[]> = {
      fontFamily: CAPTION_FONT_FAMILY_OPTIONS, captionPosition: CAPTION_POSITION_OPTIONS, captionStyle: CAPTION_STYLE_OPTIONS, fontSize: CAPTION_FONT_SIZE_OPTIONS, captionAnimation: CAPTION_ANIMATION_OPTIONS,
    };
    return !options[field] || options[field].some((option) => option.value === value);
  };

  for (const patch of answer.patches) {
    const field = patch.field ?? null;
    if (patch.op === "add" && (patch.target === "画面の文字" || patch.target === "枠")) {
      // 新しい画面の文字・枠(四角・丸)。書いてある項目だけを使い、描く側の形(既定の値も入る)で確かめてから足す
      const raw = Object.fromEntries(Object.entries(patch.item ?? {}).filter(([, value]) => value !== null && value !== undefined));
      const isText = patch.target === "画面の文字";
      if (isText) delete raw.kind;
      if (addedObjects >= MAX_ADDED_OBJECTS) {
        rejected.push(`${patch.target}を足す: 1回で足せるのは${MAX_ADDED_OBJECTS}個までです`);
        continue;
      }
      if (isText && !(typeof raw.text === "string" && raw.text.trim())) {
        rejected.push("画面の文字を足す: 文言がありません");
        continue;
      }
      if (held(raw.text)) {
        rejected.push(`画面の文字を足す: 確認待ちの言葉「${held(raw.text)}」は使いません`);
        continue;
      }
      if (!isText) delete raw.text;
      const parsed = (isText ? textOverlaySchema : shapeOverlaySchema).safeParse(raw);
      if (!parsed.success) {
        rejected.push(`${patch.target}を足す: 描けない値があります(${parsed.error.issues.slice(0, 2).map((issue) => issue.path.join(".")).join("・")})`);
        continue;
      }
      (isText ? globalOverlays : globalShapes).push(parsed.data as Json);
      addedObjects++;
      continue;
    }
    if (patch.op === "add") {
      if (patch.target !== "効果音") {
        rejected.push(`${where(patch)}: 足せるのは効果音・画面の文字・枠だけです(新しい絵・場面は足しません)`);
        continue;
      }
      const presetId = typeof patch.value === "string" ? patch.value : "";
      if (!presetIds.has(presetId) || typeof patch.seconds !== "number" || patch.seconds < 0) {
        rejected.push(`効果音を足す: 用意した音(${presetId || "なし"})か秒が正しくありません`);
        continue;
      }
      addedSfx.push({ id: null, presetId, startFromSeconds: patch.seconds, volume: 1 });
      continue;
    }

    if (patch.target === "冒頭の見出し" || patch.target === "締め" || patch.target === "全体") {
      const box = patch.target === "全体" ? theme : patch.target === "冒頭の見出し" ? hook : cta;
      if (!box || !field || patch.op !== "set" || !FIELDS_OF[patch.target].includes(field)) {
        rejected.push(`${where(patch)}: この物・項目は変えられません`);
        continue;
      }
      if (held(box[field]) || held(patch.value)) {
        rejected.push(`${where(patch)}: 確認待ちの言葉「${held(box[field]) ?? held(patch.value)}」を含むので直しません`);
        continue;
      }
      const next = coerce(field, box[field], patch.value);
      if (!next.ok || !enumOk(field, next.value)) {
        rejected.push(`${where(patch)}: 値(${show(patch.value)})が使えません`);
        continue;
      }
      box[field] = next.value;
      continue;
    }

    const at = pick(patch);
    if (!at) {
      rejected.push(`${where(patch)}: その番号の物がありません`);
      continue;
    }
    const item = at.list[at.index];
    if (patch.op === "remove" && !field) {
      const text = item.text ?? item.caption;
      if (held(text)) {
        rejected.push(`${where(patch)}: 確認待ちの言葉「${held(text)}」を含むので消しません`);
        continue;
      }
      at.removedSet.add(at.index);
      continue;
    }
    if (!field || !FIELDS_OF[patch.target].includes(field) && !(patch.op === "remove" && field === "zoom" && patch.target === "字幕")) {
      rejected.push(`${where(patch)}: この項目は変えられません(src・色の決まり・目印などは変えない)`);
      continue;
    }
    if (patch.op === "remove") {
      // 項目だけ消す(寄りをやめる・縁や帯をやめる)
      const next = { ...item };
      delete next[field];
      if (at.schema && !at.schema.safeParse(next).success) {
        rejected.push(`${where(patch)}: この項目は消せません`);
        continue;
      }
      at.list[at.index] = next;
      continue;
    }
    const [head, sub] = field.split(".");
    const before = sub ? (item[head] as Json | undefined)?.[sub] : item[head];
    if (held(before) || held(patch.value)) {
      rejected.push(`${where(patch)}: 確認待ちの言葉「${held(before) ?? held(patch.value)}」を含むので直しません`);
      continue;
    }
    const next = coerce(field, before, patch.value);
    if (!next.ok || !enumOk(head, next.value)) {
      rejected.push(`${where(patch)}: 値(${show(patch.value)})が使えません`);
      continue;
    }
    const updated: Json = { ...item };
    if (sub) {
      const zoom = { ...((item.zoom as Json | undefined) ?? { scale: 1.2, style: "punch", focusXPercent: 50, focusYPercent: 40 }), [sub]: next.value };
      if (!clipZoomSchema.safeParse(zoom).success) {
        rejected.push(`${where(patch)}: 値(${show(patch.value)})は寄りに使えません`);
        continue;
      }
      updated.zoom = zoom;
    } else if (next.value === undefined) delete updated[head];
    else updated[head] = next.value;
    if (at.schema && !at.schema.safeParse(updated).success) {
      rejected.push(`${where(patch)}: 値(${show(patch.value)})では描けません`);
      continue;
    }
    if (patch.target === "字幕") {
      const start = Number(updated.startFromSeconds);
      const duration = Number(updated.durationInSeconds);
      if (!(start >= 0 && duration >= 0.3 && start + duration <= options.videoDurationInSeconds + 0.01)) {
        rejected.push(`${where(patch)}: 元の動画の長さ(${options.videoDurationInSeconds.toFixed(1)}秒)を外れます`);
        continue;
      }
    }
    at.list[at.index] = updated;
  }

  const keep = <T,>(list: T[], gone: Set<number>) => list.filter((_, i) => !gone.has(i));
  const finalClips = clips.flatMap((clip, i) => {
    if (removed.clips.has(i)) return [];
    const sets = clipRemoved.get(i);
    const out = { ...clip };
    if (sets && Array.isArray(out.overlays)) out.overlays = keep(out.overlays as Json[], sets.overlays);
    if (sets && Array.isArray(out.images)) out.images = keep(out.images as Json[], sets.images);
    return [out];
  });
  if (finalClips.length === 0) {
    rejected.push("場面が全部消える答えだったので、場面の削除は当てはめませんでした");
  }
  return {
    rejected,
    state: {
      theme: theme as ReviseEditResult["state"]["theme"],
      hook: hook as ReviseEditResult["state"]["hook"],
      cta: cta as ReviseEditResult["state"]["cta"],
      globalOverlays: keep(globalOverlays, removed.globalOverlays) as ReviseEditResult["state"]["globalOverlays"],
      globalImages: keep(globalImages, removed.globalImages) as ReviseEditResult["state"]["globalImages"],
      globalShapes: keep(globalShapes, removed.globalShapes) as ReviseEditResult["state"]["globalShapes"],
      clips: (finalClips.length > 0 ? finalClips : clips) as unknown as ReviseEditResult["state"]["clips"],
      sfx: [
        ...keep(sfx, removed.sfx).map((s) => ({ id: (s.id as number | null) ?? null, presetId: null, startFromSeconds: s.startFromSeconds as number, volume: s.volume as number })),
        ...(addedSfx as ReviseEditResult["state"]["sfx"]),
      ],
    },
  };
};

/** 1つの物の、値が変わった項目を「字の大きさ 64→72」の形で並べる。 */
const fieldDiffs = (before: Json, after: Json): string[] => {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const out: string[] = [];
  for (const key of keys) {
    const a = before[key];
    const b = after[key];
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue;
    if (key === "zoom" && a && b && typeof a === "object" && typeof b === "object") {
      for (const sub of Object.keys({ ...(a as Json), ...(b as Json) }))
        if (JSON.stringify((a as Json)[sub]) !== JSON.stringify((b as Json)[sub])) out.push(`${labelOf(`zoom.${sub}`)} ${show((a as Json)[sub])}→${show((b as Json)[sub])}`);
      continue;
    }
    if (key === "overlays" || key === "images") {
      const la = (a as Json[] | undefined) ?? [];
      const lb = (b as Json[] | undefined) ?? [];
      if (la.length !== lb.length) out.push(`場面の${key === "overlays" ? "文字" : "画像"} ${la.length}個→${lb.length}個`);
      else la.forEach((item, i) => fieldDiffs(item, lb[i]).forEach((line) => out.push(`場面の${key === "overlays" ? "文字" : "画像"}${i + 1}の${line}`)));
      continue;
    }
    out.push(`${labelOf(key)} ${show(a)}→${show(b)}`);
  }
  return out;
};

const nameOf = (item: Json) => (typeof item.text === "string" ? `「${item.text.replace(/\n/g, "/").slice(0, 12)}」` : "");

/** 直す前と後の実際の差から、変えた点の一覧を作る(クロードの説明は使わない)。 */
export const describeChanges = (before: EditableState, after: ReviseEditResult["state"]): string[] => {
  const lines: string[] = [];
  const afterClips = new Map(after.clips.map((clip) => [clip.id, clip as unknown as Json]));
  before.clips.forEach((clip, i) => {
    const next = afterClips.get(clip.id);
    if (!next) {
      lines.push(`字幕${i + 1}(場面${i + 1})を消した`);
      return;
    }
    for (const line of fieldDiffs(clip as unknown as Json, next)) lines.push(`字幕${i + 1}: ${line}`);
  });
  const list = (label: string, a: unknown[], b: unknown[]) => {
    const la = a as Json[];
    const lb = b as Json[];
    // 並びは変えないので、前から合わせる。項目の違いが少ない物は「同じ物を直した」、合わない物は「消した」とみなす
    let j = 0;
    let removedLeft = la.length - lb.length;
    la.forEach((item, i) => {
      const next = lb[j];
      const diffs = next ? fieldDiffs(item, next) : [];
      if (next && (diffs.length === 0 || removedLeft <= 0 || diffs.length <= 3)) {
        diffs.forEach((line) => lines.push(`${label}${i + 1}${nameOf(item)}: ${line}`));
        j++;
      } else {
        lines.push(`${label}${i + 1}${nameOf(item)}を消した`);
        removedLeft--;
      }
    });
    lb.slice(j).forEach((item, k) => {
      const where = `横${show(item.xPercent)}%・縦${show(item.yPercent)}%`;
      const size = item.fontSizePx !== undefined ? `・字の大きさ${show(item.fontSizePx)}` : item.widthPercent !== undefined ? `・幅${show(item.widthPercent)}%・高さ${show(item.heightPercent)}%` : "";
      const time = `・${show(item.startOffsetSeconds)}秒から${item.durationInSeconds !== undefined ? `${show(item.durationInSeconds)}秒` : "最後まで"}`;
      lines.push(`${label}${j + k + 1}${nameOf(item)}${item.kind === "circle" ? "(丸)" : ""}を足した(${where}${size}${time})`);
    });
  };
  list("画面の文字", before.globalOverlays, after.globalOverlays);
  list("画像", before.globalImages, after.globalImages);
  list("枠", before.globalShapes ?? [], after.globalShapes);
  // 効果音: 残った物は id で合わせる
  const sfxAfter = new Map(after.sfx.filter((s) => s.id !== null).map((s) => [s.id, s]));
  before.sfx.forEach((s, i) => {
    const next = s.id != null ? sfxAfter.get(s.id) : undefined;
    if (!next) lines.push(`効果音${i + 1}(${s.label ?? ""})を消した`);
    else {
      if (next.startFromSeconds !== s.startFromSeconds) lines.push(`効果音${i + 1}: 秒 ${show(s.startFromSeconds)}→${show(next.startFromSeconds)}`);
      if (next.volume !== s.volume) lines.push(`効果音${i + 1}: 音量 ${show(s.volume)}→${show(next.volume)}`);
    }
  });
  for (const added of after.sfx.filter((s) => s.id === null)) lines.push(`効果音を足した(${SFX_PRESETS.find((p) => p.id === added.presetId)?.label ?? added.presetId}・${show(added.startFromSeconds)}秒)`);
  if (before.hook && after.hook) fieldDiffs(before.hook as Json, after.hook as Json).forEach((line) => lines.push(`冒頭の見出し: ${line}`));
  if (before.cta && after.cta) fieldDiffs(before.cta as Json, after.cta as Json).forEach((line) => lines.push(`締め: ${line}`));
  fieldDiffs(before.theme as Json, after.theme as Json).forEach((line) => lines.push(`全体: ${line}`));
  return lines;
};
