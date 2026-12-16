import type { StandardVideoProps } from "@video/templates/standard/schema";
import { buildStandardVideoProps } from "@/lib/standardVideoProps";
import { nearestCaptionColor } from "@/lib/editSteps/captionPalette";
import type { StepState } from "@/lib/editSteps/logic";
import { TOPIC_FRAME, buildTemplateObjects, placeTemplateFills, plainCaptionLook, templateCaption, type ReferenceTemplate } from "@/lib/editSteps/template";

/**
 * 型と手本の場面の文言から、手本と同じ物を描く材料(動画の props)を作る(2026-12-16 再現テストから分けた)。
 * 再現テスト(サーバー)と、型のプレビュー画面(ブラウザ。直すとすぐ描き直す)の両方で使う。
 */

/** AIが読んだ、手本でのその文字の真ん中(%)。 */
export type Hint = { xPercent: number; yPercent: number };

export type Shot = {
  seconds: number;
  caption: string;
  /** AIが強調と答えた字幕(色がふつうの字幕と同じなら、ふつうの字幕として比べる)。 */
  emphasis: string;
  /** AIが読んだ、手本での字幕(または強調の字幕)の真ん中。型の位置が大きく違う時に、その近くも探す。 */
  captionAt?: Hint;
  topic: string;
  topicAt?: Hint;
  names: string[];
  numbers: number;
  /** 箱を縦に積む手本だけ: 箱ごと(上から)の中の言葉(出ていなければ "")と、その所。 */
  contents?: { text: string; at?: Hint }[];
  /** 番号の代わりに枠ごとの言葉を出す手本だけ: 枠ごと(上から)の、項目を言った後の名前(まだなら "")。 */
  frameNames?: string[];
};
export type Material = { duration: number; title: string; /** AIが読んだ、手本でのタイトルの真ん中(1行のタイトルの時だけ使う)。 */ titleAt?: Hint; closing: string; closingAt?: Hint & { seconds: number }; shots: Shot[]; frameCount: number; cardNames: string[] };

export type Layer = "all" | "caption" | "objects" | "none";

/** 型と手本の文言から、本番と同じ部品で描く値を組み立てる(shot の字幕・見出しを、その場面に出す)。 */
export const propsFor = (template: ReferenceTemplate, material: Material, shot: Shot, src: string, layer: Layer, guide = false): StandardVideoProps => {
  const objects = buildTemplateObjects({ template, title: material.title, frameCount: template.kind === "compare" ? Math.max(2, material.cardNames.length) : material.frameCount });
  const placed = templateCaption(template);
  const look = plainCaptionLook(template.caption, nearestCaptionColor);
  const segment = { key: "a", caption: shot.caption, startFromSeconds: 0, durationInSeconds: material.duration, captionAnimation: "none" as const, volume: 1 };
  const base: StepState = {
    segments: [segment],
    framing: null,
    captionYPercent: placed.yPercent,
    templateTitle: material.title,
    templateKind: template.kind,
    templateCta: material.closing,
    ...objects,
    frameFills: [
      // 番号の代わりの枠の言葉(このワード)は、型が番号として描くので、項目の名前に入れない。その場面で項目を言った後の枠には、その名前を入れる
      ...(template.kind === "ranking" && template.frames?.number.texts?.length
        ? (shot.frameNames ?? []).flatMap((label, i) => (label ? [{ frame: i + 1, key: "a", sourceSeconds: 0, label }] : []))
        : material.cardNames.map((label, i) => ({ frame: i + 1, key: "a", sourceSeconds: 0, label }))),
      // 箱を縦に積む手本: その場面の箱の中の言葉(名前の後に入れると、箱の中身になる)
      ...(shot.contents ?? []).flatMap((content, i) => (content.text ? [{ frame: i + 1, key: "a", sourceSeconds: 0, label: content.text }] : [])),
      ...(shot.topic ? [{ frame: TOPIC_FRAME, key: "a", sourceSeconds: 0, label: shot.topic }] : []),
    ],
  };
  // 話している枠の線(このワードの赤い線)は項目を言った時刻で決まるので、全部の項目を0秒に入れて描く再現テストでは描かない
  const fillTemplate = template.frames?.activeBorderColor ? { ...template, frames: { ...template.frames, activeBorderColor: undefined } } : template;
  const state = layer === "none" || layer === "caption" ? { ...base, globalOverlays: [], globalShapes: [], templateImages: [], templateShapes: [] } : placeTemplateFills(base, fillTemplate);
  // 締めの間は字幕を出さない処理が入ることがあるので、字幕は場面の物に戻す
  const segments = [{ ...segment, caption: layer === "all" || layer === "caption" ? shot.caption : "" }];
  const props = buildStandardVideoProps({
    videoPath: src,
    segments,
    primaryColor: look.accentColor,
    captionStyle: look.style,
    fontFamily: template.caption.fontFamily,
    captionPosition: "bottom",
    fontSize: placed.fontSize,
    fadeInOut: false,
    sfxClips: [],
    bgm: null,
    globalOverlays: state.globalOverlays,
    globalShapes: [...state.globalShapes, ...(state.templateShapes ?? [])],
    globalImages: state.templateImages,
    captionYPercent: placed.yPercent,
    captionLayout: { ...placed.layout, textColor: look.textColor },
    captionWordSync: "none",
  });
  // 画面の内側の線に寄せる決まり(guide.ts)は、型が手本と同じかを見る時は外し、別に数える
  if (!guide) {
    props.globalOverlays = state.globalOverlays.length > 0 ? state.globalOverlays : undefined;
    const shapes = [...state.globalShapes, ...(state.templateShapes ?? [])];
    props.globalShapes = shapes.length > 0 ? shapes : undefined;
    props.globalImages = state.templateImages?.length ? state.templateImages : undefined;
  }
  return props;
};
