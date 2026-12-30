import { describe, expect, it } from "vitest";
import type { EditableState } from "@/lib/gemini/reviseEdit";
import { applyPatches, describeChanges, type ReviseAnswer } from "./revisePatch";
import { friendlyFailure } from "./reviseLocal";

const state: EditableState = {
  theme: { primaryColor: "#30B2C5", fontFamily: "Noto Sans JP", captionPosition: "bottom", captionStyle: "outline", fontSize: "large" },
  hook: null,
  cta: null,
  globalOverlays: [
    { text: "矯正した方がいい症状", startOffsetSeconds: 0, durationInSeconds: 60, xPercent: 50, yPercent: 12, fontSizePx: 64, color: "#FFFFFF", animation: "cut" },
    { text: "1位", startOffsetSeconds: 0, durationInSeconds: 60, xPercent: 20, yPercent: 30, fontSizePx: 50, color: "#FFFFFF", animation: "cut" },
  ],
  globalImages: [],
  globalShapes: [{ kind: "rect", startOffsetSeconds: 0, durationInSeconds: 60, xPercent: 25, yPercent: 30, widthPercent: 30, heightPercent: 10, borderWidthPx: 8, fillOpacity: 1, cornerRadiusPx: 24, animation: "cut" }],
  clips: [
    { id: 0, startFromSeconds: 0, durationInSeconds: 2, caption: "こんにちは", captionAnimation: "cut" },
    { id: 1, startFromSeconds: 2, durationInSeconds: 2, caption: "八重歯の話です", captionAnimation: "cut" },
    { id: 2, startFromSeconds: 4, durationInSeconds: 2.5, caption: "三番目", captionAnimation: "cut" },
  ],
  sfx: [{ id: 0, label: "ポン", presetId: null, startFromSeconds: 1, volume: 1 }],
};
const opts = { heldWords: ["八重歯"], videoDurationInSeconds: 10 };

describe("ローカルの「AIに修正を頼む」の当てはめ", () => {
  it("3番の字幕だけが変わり、ほかは同じ", () => {
    const answer: ReviseAnswer = { patches: [{ target: "字幕", number: 3, op: "set", field: "caption", value: "新しい字幕" }], cannot: [] };
    const { state: after, rejected } = applyPatches(state, answer, opts);
    expect(rejected).toEqual([]);
    expect(after.clips[2].caption).toBe("新しい字幕");
    expect(after.clips.slice(0, 2)).toEqual(state.clips.slice(0, 2));
    expect(after.globalOverlays).toEqual(state.globalOverlays);
    expect(after.globalShapes).toEqual(state.globalShapes);
    expect(describeChanges(state, after)).toEqual(["字幕3: 文言 「三番目」→「新しい字幕」"]);
  });

  it("題の大きさだけが変わる", () => {
    const answer: ReviseAnswer = { patches: [{ target: "画面の文字", number: 1, op: "set", field: "fontSizePx", value: 72 }], cannot: [] };
    const { state: after } = applyPatches(state, answer, opts);
    expect(describeChanges(state, after)).toEqual(["画面の文字1「矯正した方がいい症状」: 字の大きさ 64→72"]);
  });

  it("確認待ちの言葉を含む字幕は変えない・消さない", () => {
    const answer: ReviseAnswer = {
      patches: [
        { target: "字幕", number: 2, op: "set", field: "caption", value: "やえばの話" },
        { target: "字幕", number: 2, op: "remove" },
      ],
      cannot: [],
    };
    const { state: after, rejected } = applyPatches(state, answer, opts);
    expect(after.clips).toEqual(state.clips);
    expect(rejected).toHaveLength(2);
  });

  it("字幕の色・src・無い番号・描けない値は当てはめない", () => {
    const answer: ReviseAnswer = {
      patches: [
        { target: "全体", number: 1, op: "set", field: "primaryColor", value: "#FF0000" },
        { target: "画面の文字", number: 9, op: "set", field: "fontSizePx", value: 80 },
        { target: "画面の文字", number: 1, op: "set", field: "fontSizePx", value: 999 },
        { target: "画面の文字", number: 1, op: "add", value: "x" },
      ],
      cannot: [],
    };
    const { state: after, rejected } = applyPatches(state, answer, opts);
    expect(after.theme).toEqual(state.theme);
    expect(after.globalOverlays).toEqual(state.globalOverlays);
    expect(rejected).toHaveLength(4);
  });

  it("消した物・秒を変えた物が一覧に出る", () => {
    const answer: ReviseAnswer = {
      patches: [
        { target: "字幕", number: 1, op: "set", field: "durationInSeconds", value: 1.5 },
        { target: "画面の文字", number: 2, op: "remove" },
        { target: "効果音", number: 1, op: "remove" },
      ],
      cannot: [],
    };
    const { state: after } = applyPatches(state, answer, opts);
    expect(describeChanges(state, after)).toEqual(["字幕1: 長さ(秒) 2→1.5", "画面の文字2「1位」を消した", "効果音1(ポン)を消した"]);
  });

  it("画面の文字と枠(丸)を足せる・一覧に出る(ほかは同じ)", () => {
    const answer: ReviseAnswer = {
      patches: [
        { target: "画面の文字", number: 1, op: "add", item: { text: "ここ重要!", xPercent: 50, yPercent: 60, fontSizePx: 90, color: "#FF3B30", startOffsetSeconds: 2, durationInSeconds: 2 } },
        { target: "枠", number: 1, op: "add", item: { kind: "circle", xPercent: 50, yPercent: 60, widthPercent: 40, heightPercent: 20, borderColor: "#FF3B30", startOffsetSeconds: 2, durationInSeconds: 2 } },
      ],
      cannot: [],
    };
    const { state: after, rejected } = applyPatches(state, answer, opts);
    expect(rejected).toEqual([]);
    expect(after.globalOverlays.slice(0, 2)).toEqual(state.globalOverlays);
    expect(after.globalOverlays[2]).toMatchObject({ text: "ここ重要!", fontSizePx: 90, color: "#FF3B30" });
    expect(after.globalShapes[1]).toMatchObject({ kind: "circle", widthPercent: 40 });
    expect(after.clips).toEqual(state.clips);
    expect(describeChanges(state, after)).toEqual([
      "画面の文字3「ここ重要!」を足した(横50%・縦60%・字の大きさ90・2秒から2秒)",
      "枠2(丸)を足した(横50%・縦60%・幅40%・高さ20%・2秒から2秒)",
    ]);
  });

  it("最後の文字と最後の枠を消すと、両方が一覧に出る", () => {
    const answer: ReviseAnswer = {
      patches: [
        { target: "画面の文字", number: 2, op: "remove" },
        { target: "枠", number: 1, op: "remove" },
      ],
      cannot: [],
    };
    const { state: after } = applyPatches(state, answer, opts);
    expect(describeChanges(state, after)).toEqual(["画面の文字2「1位」を消した", "枠1を消した"]);
  });

  it("確認待ちの言葉・描けない値・数の上限を超える物は足さない", () => {
    const many = Array.from({ length: 13 }, (_, i) => ({ target: "画面の文字" as const, number: 1, op: "add" as const, item: { text: `文字${i}` } }));
    const answer: ReviseAnswer = {
      patches: [
        { target: "画面の文字", number: 1, op: "add", item: { text: "八重歯に注意" } },
        { target: "枠", number: 1, op: "add", item: { widthPercent: 500 } },
        { target: "画像", number: 1, op: "add", item: { xPercent: 50 } },
        ...many,
      ],
      cannot: [],
    };
    const { state: after, rejected } = applyPatches(state, answer, opts);
    expect(after.globalOverlays).toHaveLength(2 + 12);
    expect(after.globalShapes).toHaveLength(1);
    expect(rejected).toHaveLength(4);
  });

  it("失敗の文から次にすることを出す", () => {
    expect(friendlyFailure(["claude が答えを返しませんでした: Not logged in · Please run /login"])).toContain("ログイン");
    expect(friendlyFailure(["claude が答えを返しませんでした: Claude AI usage limit reached"])).toContain("利用枠");
    expect(friendlyFailure(["claude が答えを返しませんでした: 時間切れ(300秒)"])).toContain("時間内");
    expect(friendlyFailure(["答えの形: patches: Required"])).toContain("答えの形が崩れて");
  });
});
