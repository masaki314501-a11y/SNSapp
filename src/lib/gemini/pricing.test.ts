import { describe, expect, it } from "vitest";
import { costYenOf } from "./pricing";

describe("costYenOf", () => {
  it("pro は入力2ドル・出力と考えた分12ドル(100万トークンあたり)、1ドル150円", () => {
    expect(costYenOf("gemini-3.1-pro-preview", { promptTokenCount: 1000, candidatesTokenCount: 500, thoughtsTokenCount: 500 })).toBe(2.1);
  });
  it("入力が20万トークンを超えると高い値になる", () => {
    expect(costYenOf("gemini-3.1-pro-preview", { promptTokenCount: 250_000, candidatesTokenCount: 0 })).toBe(150);
  });
  it("Flex は半額", () => {
    expect(costYenOf("gemini-3.1-pro-preview", { promptTokenCount: 1000, candidatesTokenCount: 1000, serviceTier: "flex" })).toBe(1.05);
  });
  it("flash は 2026年は0.75/3.75ドル、2027年からは倍", () => {
    const usage = { promptTokenCount: 1_000_000, candidatesTokenCount: 0 };
    expect(costYenOf("gemini-3.8-flash", usage, new Date("2026-12-24T00:00:00Z"))).toBe(112.5);
    expect(costYenOf("gemini-flash-latest", usage, new Date("2027-01-02T00:00:00Z"))).toBe(225);
  });
  it("絵のモデルは絵の出力を絵の値で数える", () => {
    expect(
      costYenOf("gemini-3.1-flash-image", { promptTokenCount: 0, candidatesTokenCount: 1000, candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 1000 }] })
    ).toBe(9);
  });
  it("表に無いモデル・量が分からない時は出さない", () => {
    expect(costYenOf("other-model", { promptTokenCount: 10 })).toBeNull();
    expect(costYenOf("gemini-3.8-flash", {})).toBeNull();
  });
});
