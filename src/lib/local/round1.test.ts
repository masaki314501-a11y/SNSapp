import { describe, expect, it } from "vitest";
import { dropPeriods, nameMarks, stripPeriods, type Round1, type Round1Karte } from "./round1";

describe("字幕の「。」(2026-12-29 決め4)", () => {
  it("終わりの「。」は消し、途中は空白にする", () => {
    expect(dropPeriods("そうです。はい。", [])).toBe("そうです　はい");
  });
  it("固有名の中の「。」は消さない", () => {
    expect(dropPeriods("どんなときも。です。", ["どんなときも。"])).toBe("どんなときも。です");
    expect(dropPeriods("曲はどんなときも。", ["どんなときも。"])).toBe("曲はどんなときも。");
  });
  it("照らし合わせでは「。」と空白を除く", () => {
    expect(stripPeriods("どんなときも。 ")).toBe("どんなときも");
  });
});

describe("固有名の確認の印(2026-12-29 決め2)", () => {
  const karte = { names: [{ official: "石原さとみ", source: "手本の画面の文字" }] } as Round1Karte;
  const answer = (properNouns: Round1["properNouns"]) => ({ properNouns }) as Round1;
  it("一覧と同じ表記なら印を付けない", () => {
    expect(nameMarks(karte, answer([{ word: "石原さとみ", kind: "人名", lines: [3], listed: "石原さとみ", official: "石原さとみ" }]))).toEqual([]);
  });
  it("一覧の表記と違えば、一覧の表記を候補にして印を付ける", () => {
    const marks = nameMarks(karte, answer([{ word: "石原里美", kind: "人名", lines: [3], listed: "石原さとみ", official: "石原さとみ" }]));
    expect(marks).toMatchObject([{ line: 3, reason: "正式な表記と違う", candidate: "石原さとみ", source: "手本の画面の文字" }]);
  });
  it("一覧に無ければ、正式と思う表記を候補にして、出どころは未確認とする", () => {
    const marks = nameMarks(karte, answer([{ word: "どんな時も", kind: "曲名・作品名", lines: [3, 4], listed: null, official: "どんなときも。" }]));
    expect(marks.map((m) => [m.line, m.reason, m.candidate])).toEqual([
      [3, "一覧に無い", "どんなときも。"],
      [4, "一覧に無い", "どんなときも。"],
    ]);
    expect(marks[0].source).toContain("未確認");
  });
});
