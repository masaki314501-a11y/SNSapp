import { describe, expect, it } from "vitest";
import { resolveUnmeasuredColors } from "./extract";

describe("resolveUnmeasuredColors", () => {
  it("測れなかった色を、手本で測った同じ系統(PCCSの色相が近い・白黒は同じトーン)の色に替え、無ければ null", () => {
    const palette = ["#C73813", "#095BC6", "#FDFDFC", "#010101"];
    expect(resolveUnmeasuredColors([{ hex: "#E60012" }], palette)).toEqual(["#C73813"]); // 赤 → 手本の赤
    expect(resolveUnmeasuredColors([{ hex: "#0236B3" }], palette)).toEqual(["#095BC6"]); // 青 → 手本の青
    expect(resolveUnmeasuredColors([{ hex: "#FFFFFF" }], palette)).toEqual(["#FDFDFC"]); // 白 → 手本の白
    expect(resolveUnmeasuredColors([{ hex: "#2EA043" }], palette)).toEqual([null]); // 緑は手本に無い
  });
});
