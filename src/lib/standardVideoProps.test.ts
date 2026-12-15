import { describe, expect, it } from "vitest";
import { captionSwitchSeconds, withCaptionFadeOut } from "./standardVideoProps";
import type { ProjectSegment } from "./videoProject";

const seg = (caption: string, durationInSeconds: number) => ({ caption, durationInSeconds }) as ProjectSegment;

describe("効果音を次のテロップまでに消す", () => {
  const segments = [seg("あ", 1), seg("あ", 1.5), seg("い", 2), seg("", 1), seg("う", 0.1)];

  it("字幕の文が変わるクリップの頭と、動画の終わりを切り替わりにする", () => {
    expect(captionSwitchSeconds(segments)).toEqual([2.5, 4.5, 5.5, 5.8]);
  });

  it("鳴り始めの後の最初の切り替わりで消しきる", () => {
    const switches = captionSwitchSeconds(segments);
    expect(withCaptionFadeOut({ startFromSeconds: 0 }, switches).fadeOutEndSeconds).toBe(2.5);
    expect(withCaptionFadeOut({ startFromSeconds: 2.5 }, switches).fadeOutEndSeconds).toBe(4.5);
    // 切り替わりの直前に鳴り始めた音は、その次の切り替わりまで
    expect(withCaptionFadeOut({ startFromSeconds: 2.48 }, switches).fadeOutEndSeconds).toBe(4.5);
    expect(withCaptionFadeOut({ startFromSeconds: 9 }, switches).fadeOutEndSeconds).toBeUndefined();
  });
});
