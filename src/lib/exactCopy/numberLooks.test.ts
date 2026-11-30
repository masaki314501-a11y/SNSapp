import { describe, expect, it } from "vitest";
import { commonStrokeOf } from "./extract";

describe("commonStrokeOf(順位の数字の共通の縁の色)", () => {
  it("字と縁が逆に読まれた順位があっても、多くの順位に出てくる白を共通の縁にする", () => {
    // ランキングいつもの手本の型(12/1 7:36): 1位は金と白が逆、4位以下は黒い字・白い縁が逆
    const looks = [
      { color: "#FEFDFA", strokeColor: "#C1BF7E" },
      { color: "#808082", strokeColor: "#FDFDFE" },
      { color: "#484646", strokeColor: "#FFFEFB" },
      { color: "#FDFDFD", strokeColor: "#020203" },
    ];
    expect(commonStrokeOf(looks)).toBe("#FEFDFA");
  });

  it("共通の色が半分以下の順位にしか無ければ null", () => {
    const looks = [
      { color: "#FF0000", strokeColor: "#000000" },
      { color: "#00FF00", strokeColor: "#FFFFFF" },
      { color: "#0000FF", strokeColor: "#888888" },
    ];
    expect(commonStrokeOf(looks)).toBeNull();
  });
});
