import { describe, expect, it } from "vitest";
import { createLane } from "./rateLimiter";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("createLane", () => {
  it("同時に動くのは決めた数まで・全部終わる", async () => {
    const lane = createLane(0, 3);
    let now = 0;
    let peak = 0;
    const results = await Promise.all(
      Array.from({ length: 7 }, (_, i) =>
        lane(async () => {
          now++;
          peak = Math.max(peak, now);
          await sleep(20);
          now--;
          return i;
        })
      )
    );
    expect(results).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(peak).toBe(3);
  });

  it("1件ずつの列は、前が終わってから間を空けて次を始める", async () => {
    const lane = createLane(30, 1);
    const marks: [number, number][] = [];
    await Promise.all(
      [0, 1].map(() =>
        lane(async () => {
          const start = Date.now();
          await sleep(10);
          marks.push([start, Date.now()]);
        })
      )
    );
    expect(marks[1][0] - marks[0][1]).toBeGreaterThanOrEqual(28);
  });

  it("失敗しても列は止まらない", async () => {
    const lane = createLane(0, 2);
    const failed = lane(async () => {
      throw new Error("x");
    }).catch(() => "失敗");
    const ok = lane(async () => "ok");
    const more = lane(async () => "ok2");
    expect(await Promise.all([failed, ok, more])).toEqual(["失敗", "ok", "ok2"]);
  });
});

describe("isFastModel", () => {
  it("flash の文字の答えだけを別の列にする(絵・声を作るモデルは今の列のまま)", async () => {
    const { isFastModel } = await import("./rateLimiter");
    expect(isFastModel("gemini-flash-latest")).toBe(true);
    expect(isFastModel("gemini-pro-latest")).toBe(false);
    expect(isFastModel("gemini-3.1-flash-image")).toBe(false);
    expect(isFastModel("gemini-3.8-flash-tts")).toBe(false);
    expect(isFastModel(undefined)).toBe(false);
  });
});
