import { describe, expect, it } from "vitest";
import { TEXT_STYLE_PRESETS } from "../../../remotion/shared/textStylePresets";
import { distinctTextStyle, keyColorOfTextStyle, textStyleTone } from "./textStyleCatalog";

const preset = (id: string) => TEXT_STYLE_PRESETS.find((item) => item.id === id)!;

describe("強調の文字スタイルを、ふつうの字幕と見分けられる色にする(2026-12-21)", () => {
  it("白い字に水色の縁の文字スタイルは、目に入る色を縁の水色とみる", () => {
    expect(keyColorOfTextStyle(preset("creative-088")).toLowerCase()).toBe("#12cbd0");
  });
  it("水色の字幕に、水色の縁の creative-088 は、同じポジティブの色の離れた物に替える", () => {
    const next = distinctTextStyle("creative-088", ["#33B3C7", "#FFFFFF"]);
    expect(next).not.toBe("creative-088");
    expect(textStyleTone(next)).toBe(textStyleTone("creative-088"));
  });
  it("色が離れていれば替えない(水色の字幕に、紫の creative-059)", () => {
    expect(distinctTextStyle("creative-059", ["#33B3C7", "#FFFFFF"])).toBe("creative-059");
  });
  it("ふつうの字幕が白・黒だけなら替えない", () => {
    expect(distinctTextStyle("creative-088", ["#FFFFFF", "#000000"])).toBe("creative-088");
  });
});
