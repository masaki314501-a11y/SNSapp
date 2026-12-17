import { describe, expect, it } from "vitest";
import { settleMeasurements } from "./measureSettle";

describe("2回測った型の突き合わせ", () => {
  it("小さな差は同じとみて、1回目の値のまま。違った所は残さない", () => {
    const { template, wobble } = settleMeasurements([
      { title: { yPercent: 12.1, fontSizePx: 60 } },
      { title: { yPercent: 12.4, fontSizePx: 61 } },
    ]);
    expect(template).toEqual({ title: { yPercent: 12.1, fontSizePx: 60 } });
    expect(wobble).toEqual([]);
  });
  it("3回目があれば、数字は真ん中の値・言葉は多数決にし、違った所を残す", () => {
    const { template, wobble } = settleMeasurements([
      { kind: "ranking", title: { yPercent: 12, font: "A" } },
      { kind: "ranking", title: { yPercent: 18, font: "B" } },
      { kind: "ranking", title: { yPercent: 13, font: "B" } },
    ]);
    expect(template).toEqual({ kind: "ranking", title: { yPercent: 13, font: "B" } });
    expect(wobble.map((w) => w.path).sort()).toEqual(["title.font", "title.yPercent"]);
    expect(wobble.find((w) => w.path === "title.yPercent")?.spread).toBe(6);
  });
  it("行の数が違う時は、多数決で形ごと選ぶ", () => {
    const { template } = settleMeasurements([{ lines: [1] }, { lines: [1, 2] }, { lines: [1, 2] }]);
    expect(template).toEqual({ lines: [1, 2] });
  });
});
