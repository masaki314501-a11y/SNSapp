import { describe, expect, it } from "vitest";
import { commonTelop } from "./telopPixels";
import { genreOf, organizeEmphasisStyles } from "./extract";

describe("テロップの色を画素から測った結果のまとめ", () => {
  it("一番多い字・縁の組を返す", () => {
    const r = commonTelop([
      { fill: "#F13135", edge: "#FDF8F7", outer: null },
      { fill: "#EE3236", edge: "#FFFFFF", outer: null },
      { fill: "#3AADBE", edge: "#EEFBFC", outer: null },
      null,
    ]);
    expect(r).toMatchObject({ fill: "#F13135", edge: "#FDF8F7", count: 2, total: 3 });
  });
  it("1つも測れなければ null", () => {
    expect(commonTelop([null, null])).toBeNull();
  });
});

describe("強調の見た目の整理(鈴木さんの②)", () => {
  const caption = { textColor: "#2DB2C5", edgeColor: "#FBFDFE" };
  const style = (role: string, textColor: string, strokeColor: string, fontFamily = "Noto Sans JP") => ({ role, fontFamily, textColor, bandColor: null, strokeColor });
  it("同じ見た目は1つにまとめ、ふつうの字幕と同じ見た目は外す", () => {
    const out = organizeEmphasisStyles(
      [
        style("その他(手本では「僕が」)", "#FEFEFE", "#020202"),
        style("人物名・固有名詞(手本では「石原さとみさん」)", "#34AFC0", "#F6FDFD"),
        style("驚き・感情(手本では「えっ」)", "#FDFDFD", "#030303"),
        style("強み・おすすめ(手本では「綺麗」)", "#F13135", "#FDF8F7"),
      ],
      caption
    );
    expect(out.map((s) => s.textColor)).toEqual(["#FEFEFE", "#F13135"]);
    expect(out[0].role.startsWith("【その他】")).toBe(true);
    expect(out[0].role).toContain("えっ");
    expect(out[1].role.startsWith("【強み・おすすめ】")).toBe(true);
  });
  it("明朝とゴシックは同じ色でも別の見た目", () => {
    const out = organizeEmphasisStyles([style("その他", "#FFFFFF", "#000000"), style("その他", "#FFFFFF", "#000000", "Noto Serif JP")], caption);
    expect(out).toHaveLength(2);
  });
  it("ジャンルを役目の文から取り出す", () => {
    expect(genreOf("【数字・金額・期間】数字・金額・期間(手本では「3年」)")).toBe("数字・金額・期間");
    expect(genreOf("よくわからない役目")).toBe("その他");
  });
});

describe("字と縁が逆に測れた秒", () => {
  it("同じ組に数え、多い方の向きにする", () => {
    const r = commonTelop([
      { fill: "#F9FCFC", edge: "#0F5CC6", outer: null },
      { fill: "#0F5DC6", edge: "#FAFCFC", outer: null },
      { fill: "#F8FCFC", edge: "#105BC4", outer: null },
    ]);
    expect(r).toMatchObject({ fill: "#F9FCFC", edge: "#0F5CC6", count: 3 });
  });
});

describe("テロップらしい色", () => {
  it("白・黒・鮮やかな色はテロップらしい", async () => {
    const { isTelopColor } = await import("./telopPixels");
    expect(["#FDFAF7", "#0A0909", "#EE3135", "#36AFC0", "#ED8EEC", "#372D15"].every(isTelopColor)).toBe(true);
  });
  it("茶色・灰色はテロップらしくない(顔・髪・服)", async () => {
    const { isTelopColor } = await import("./telopPixels");
    expect(["#533F31", "#795D3F", "#B0A578", "#888888"].some(isTelopColor)).toBe(false);
  });
});

describe("ふつうの字幕を逆向きにした見た目", () => {
  it("強調に入れない", () => {
    const out = organizeEmphasisStyles(
      [{ role: "その他", fontFamily: "Noto Sans JP", textColor: "#E4E7E5", bandColor: null, strokeColor: "#39B0C1" }],
      { textColor: "#39AFC0", edgeColor: "#F0FBFC" }
    );
    expect(out).toHaveLength(0);
  });
});
