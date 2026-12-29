import { describe, expect, it } from "vitest";
import { styleDiffs, type LookGroup } from "./round4";

const look = (fill: string, stroke: string | null, plateShare = 0): LookGroup => ({ fill, count: 10, stroke, strokePercentOfHeight: 8, shadowShare: 0, plateShare, heightPercent: 4, linesAtOnce: 1 });

describe("styleDiffs(2026-12-29 字幕の色は話す人ごとの色固定)", () => {
  it("ふつうの字幕は、手本の色と違っても話す人の色なら違いにしない", () => {
    const diffs = styleDiffs(look("#3AAFBE", "#D3F7FC"), look("#33B3C7", "#FFFFFF"), { textColor: "#3AAFBE" });
    expect(diffs.map((d) => d.item)).toEqual([]);
  });
  it("話す人の色でない字・白でない縁は違いにする", () => {
    const diffs = styleDiffs(look("#33B3C7", "#FFFFFF"), look("#FF4B4B", "#222222"), null);
    expect(diffs.map((d) => d.item)).toEqual(["字の色(話す人ごとの色でない)", "縁の色(白でない)"]);
  });
  it("板の上の字幕は、今までどおり手本と比べる", () => {
    const diffs = styleDiffs(look("#FFFFFF", null, 0.9), look("#000000", null, 0.9), null);
    expect(diffs.map((d) => d.item)).toEqual(["字の色"]);
  });
});
