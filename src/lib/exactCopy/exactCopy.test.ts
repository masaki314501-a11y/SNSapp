import { describe, expect, it } from "vitest";
import { CAPTION_SURVEY_PROMPT, LOOK_CHECK_PROMPT, TEMPLATE_EXTRACT_PROMPT, groupSeenCaptions, innerColorSays, sameCaption, type SeenCaption } from "./extract";
import { LIBRARY_PICK_PROMPT, TEMPLATE_OBJECTS_NOTE } from "./ai";

/** 試しに使っている手本・動画の中身(型作りの指示文に入れると、答えのヒントになる言葉)。 */
const LEAKS = ["水色", "白い字を青い", "表側と裏側", "国旗", "口元", "〇〇ランキング", "選ばれた方の名前", "締めの案内"];

describe("手本の型 EC-1.1", () => {
  it("指示文の例に、手本や試しの動画の中身を入れない", () => {
    const prompts = [
      TEMPLATE_EXTRACT_PROMPT([0.5]),
      LOOK_CHECK_PROMPT([{ id: "caption", what: "ふつうの字幕" }]),
      CAPTION_SURVEY_PROMPT([1]),
      TEMPLATE_OBJECTS_NOTE({ titleLines: 2, kind: "compare", hasCta: true }),
      LIBRARY_PICK_PROMPT(["a"], [{ name: "n", description: "d" }]),
    ].join("\n");
    for (const word of LEAKS) expect(prompts).not.toContain(word);
  });
});

describe("手本の型 E44 字の中と縁の色", () => {
  // 灰色の背景に、細い白の外線・太い青の縁・白い字の中、の3重の「字」(太い棒)を描く
  const draw = (inner: number[], edge: number[], outer: number[]) => {
    const width = 100;
    const height = 100;
    const pixels = new Uint8Array(width * height * 3).fill(90);
    const paint = (x0: number, y0: number, x1: number, y1: number, rgb: number[]) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) pixels.set(rgb, (y * width + x) * 3);
    };
    paint(20, 30, 80, 70, outer);
    paint(22, 32, 78, 68, edge);
    paint(28, 38, 72, 62, inner);
    return { pixels, width, height };
  };
  const box = { xPercent: 50, yPercent: 50, widthPercent: 70, heightPercent: 50 };
  const white = [251, 253, 251];
  const blue = [10, 91, 197];
  it("縁が字の中より太くても、内側にある白を字の中の色とする", () => {
    const { pixels, width, height } = draw(white, blue, white);
    expect(innerColorSays(pixels, width, height, box, "#0A5BC5", "#FBFDFB")).toBe("swap");
    expect(innerColorSays(pixels, width, height, box, "#FBFDFB", "#0A5BC5")).toBe("as-is");
  });
  it("2色が同じに近い時は決めない", () => {
    const { pixels, width, height } = draw(white, blue, white);
    expect(innerColorSays(pixels, width, height, box, "#FBFDFB", "#F0F0F0")).toBeNull();
  });
});

describe("手本の型 E44 測った所の字幕が同じ物か", () => {
  it("読み違い・空白があっても、同じ字幕は同じとみなす", () => {
    expect(sameCaption("上下裏側(フルリンガル)", "上下裏側 (フルリンガル)")).toBe(true);
    expect(sameCaption("完全オーダーメイ", "完全オーダーメイド")).toBe(true);
  });
  it("別の字幕は別とみなす", () => {
    expect(sameCaption("カウンセリングは無料ですか？", "プロフィールリンクからご予約ください！")).toBe(false);
  });
});

describe("手本の型 E40 1秒ごとに測った字幕を見た目でまとめる", () => {
  const seen = (seconds: number, fill: string, edge: string | null, extra: Partial<SeenCaption["look"]> = {}, oriented = true): SeenCaption => ({
    seconds,
    text: `字幕${seconds}`,
    role: "",
    look: { fontFamily: "Noto Sans JP", color: fill, strokeColor: edge, bandColor: null, glowColor: null, ...extra },
    box: { xPercent: 50, yPercent: 50, widthPercent: 80, heightPercent: 30 },
    fill,
    edge,
    measured: true,
    oriented,
  });
  it("明朝で光のある字幕は、色が近くてもゴシックの縁取りと別にする", () => {
    const groups = groupSeenCaptions([seen(1, "#FFFFFF", "#1060D0"), seen(2, "#FFFFFF", "#1262CC"), seen(3, "#FFFFFF", "#1060D0", { fontFamily: "Noto Serif JP", glowColor: "#F0E060" })]);
    expect(groups.map((g) => g.length)).toEqual([2, 1]);
  });
  it("字の中と縁の色が逆の字幕は、どちらも向きが分かっていれば別にする", () => {
    expect(groupSeenCaptions([seen(1, "#FFFFFF", "#1060D0"), seen(2, "#1060D0", "#FFFFFF")])).toHaveLength(2);
    expect(groupSeenCaptions([seen(1, "#FFFFFF", "#1060D0"), seen(2, "#1060D0", "#FFFFFF", {}, false)])).toHaveLength(1);
  });
});

