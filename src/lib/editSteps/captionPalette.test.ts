import { describe, expect, it } from "vitest";
import { assignSpeakerColors, captionRunsOf, speakerColorName, speakerColorsOf } from "./captionPalette";
import { SPEAKERS_PROMPT } from "./ai";

describe("話す人ごとの字幕の色", () => {
  it("女性はピンクかオレンジ、男性は緑か水色、カメラマン・司会進行は黒", () => {
    const colors = assignSpeakerColors([
      { id: "A", gender: "female", role: "performer" },
      { id: "B", gender: "male", role: "performer" },
      { id: "C", gender: "female", role: "performer" },
      { id: "D", gender: "male", role: "camera" },
      { id: "E", gender: "female", role: "host" },
      { id: "F", gender: "male", role: "performer" },
    ]);
    expect(Object.fromEntries(colors)).toEqual({ A: "#D65C91", B: "#2E9443", C: "#E78A20", D: "#000000", E: "#000000", F: "#33B3C7" });
  });

  it("1人目は、2色のうち手本の字幕の色に近い方", () => {
    expect(assignSpeakerColors([{ id: "A", gender: "male", role: "performer" }], "#38AFC0").get("A")).toBe("#33B3C7");
    expect(assignSpeakerColors([{ id: "A", gender: "female", role: "performer" }], "#F09030").get("A")).toBe("#E78A20");
  });

  it("性別が分からない人は、まだ使っていない色。赤は使わない", () => {
    const colors = assignSpeakerColors([
      { id: "A", gender: "unknown", role: "performer" },
      { id: "B", gender: "unknown", role: "performer" },
    ]);
    expect([...colors.values()]).toEqual(["#33B3C7", "#2E9443"]);
    expect([...colors.values()]).not.toContain("#FF4B4B");
  });

  it("切れ目をまたいで続く同じ字幕は1つのかたまり", () => {
    const runs = captionRunsOf([
      { caption: "こんにちは", startFromSeconds: 0, durationInSeconds: 1 },
      { caption: "こんにちは", startFromSeconds: 2, durationInSeconds: 0.5 },
      { caption: "", startFromSeconds: 3, durationInSeconds: 1 },
      { caption: "次の\n話", startFromSeconds: 4, durationInSeconds: 1 },
    ]);
    expect(runs).toEqual([
      { indexes: [0, 1], start: 0, end: 2.5, text: "こんにちは" },
      { indexes: [3], start: 4, end: 5, text: "次の話" },
    ]);
  });

  it("同じ人はずっと同じ色。初めて話す順に色を決め、答えの抜けは前の字幕の人", () => {
    const result = speakerColorsOf(
      {
        speakers: [
          { id: "X", gender: "male", role: "camera", how: "画面に映らない声" },
          { id: "Y", gender: "female", role: "performer", how: "画面の女性" },
        ],
        lines: [
          { index: 0, speaker: "Y" },
          { index: 1, speaker: "X" },
          { index: 3, speaker: "Y" },
        ],
      },
      4
    );
    expect(result.runColors).toEqual(["#D65C91", "#000000", "#000000", "#D65C91"]);
    expect(result.runRoles).toEqual(["performer", "camera", "camera", "performer"]);
    expect(result.speakers.map((speaker) => [speaker.id, speaker.count])).toEqual([["Y", 2], ["X", 2]]);
    expect(speakerColorName(result.mainColor)).toBe("ピンク");
  });

  it("指示文に、声と画面の人物の両方で見分けることと、字幕の一覧が入る", () => {
    const prompt = SPEAKERS_PROMPT([{ index: 0, start: 1, end: 2.5, text: "どうも" }]);
    expect(prompt).toContain("声");
    expect(prompt).toContain("画面の人物");
    expect(prompt).toContain("[0] 1.0秒〜2.5秒「どうも」");
  });
});
