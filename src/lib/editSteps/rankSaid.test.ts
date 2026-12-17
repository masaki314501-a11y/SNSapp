import { describe, expect, it } from "vitest";
import { rankSaidSeconds } from "./template";
import type { StepState } from "./logic";

const seg = (key: string, caption: string, durationInSeconds: number) => ({ key, caption, durationInSeconds, startFromSeconds: 0, captionAnimation: "cut", volume: 1 });

describe("順位を言う字幕の秒", () => {
  const state = { segments: [seg("a", "開咬", 0.6), seg("b", "開咬はね", 0.61), seg("c", "圧倒的に1位", 0.64), seg("d", "11位じゃない", 1), seg("e", "小さい歯", 1)] } as unknown as StepState;
  it("項目の途中で「1位」と言った時を返す", () => {
    expect(rankSaidSeconds(state, "1位", 0.6, 3.5)).toBeCloseTo(1.21);
  });
  it("「11位」を1位と取り違えず、範囲の外は見ない", () => {
    expect(rankSaidSeconds(state, "1位", 1.5, 3.5)).toBeUndefined();
    expect(rankSaidSeconds(state, "11位", 0, 2.8)).toBeCloseTo(1.85);
  });
});
