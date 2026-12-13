import { describe, expect, it } from "vitest";
import type { ProjectSegment } from "@/lib/videoProject";
import { EMPHASIS_SFX, fallbackEmphasisPicks, placeSfx, TEAM_SFX, type SfxEvent } from "./sfxPlan";

const seg = (key: string, seconds: number): ProjectSegment => ({ key, durationInSeconds: seconds, caption: key } as unknown as ProjectSegment);
const segments = Array.from({ length: 12 }, (_, i) => seg(`s${i}`, 1));
const ev = (segmentIndex: number, kind: SfxEvent["kind"]): SfxEvent => ({ seconds: segmentIndex, kind, text: "", segmentIndex });

describe("工程11の効果音の置き方", () => {
  it("見出し・項目は毎回同じ音、強調はAIが選んだ物だけ・選んだ音", () => {
    const events = [ev(0, "冒頭"), ev(2, "見出し"), ev(4, "強調"), ev(6, "項目"), ev(8, "強調"), ev(10, "締め")];
    const result = placeSfx(segments, events, [{ index: 1, sound: 3 }]);
    expect(result[0].emphasisSfxPresetId).toBe(TEAM_SFX.step);
    expect(result[2].emphasisSfxPresetId).toBe(TEAM_SFX.step);
    expect(result[6].emphasisSfxPresetId).toBe(TEAM_SFX.step);
    expect(result[4].emphasisSfxPresetId).toBeUndefined();
    expect(result[8].emphasisSfxPresetId).toBe(EMPHASIS_SFX[2].id);
    expect(result[10].emphasisSfxPresetId).toBe(TEAM_SFX.ending);
  });

  it("同じクリップに重なったら優先の高い方(印は強調より先)", () => {
    const result = placeSfx(segments, [ev(3, "強調"), ev(3, "印")], [{ index: 0, sound: 1 }]);
    expect(result[3].emphasisSfxPresetId).toBe(TEAM_SFX.mark);
  });

  it("0.7秒以内に続く時は、優先の高い方だけ鳴らす", () => {
    const short = [seg("a", 0.5), seg("b", 0.5), seg("c", 1)];
    const result = placeSfx(short, [ev(0, "強調"), ev(1, "見出し")], [{ index: 0, sound: 1 }]);
    expect(result[0].emphasisSfxPresetId).toBeUndefined();
    expect(result[1].emphasisSfxPresetId).toBe(TEAM_SFX.step);
  });

  it("どの10秒でも5個を超える所は、強調の音から外す", () => {
    const events = [ev(0, "見出し"), ev(1, "強調"), ev(2, "強調"), ev(3, "強調"), ev(4, "項目"), ev(5, "強調"), ev(6, "強調")];
    const result = placeSfx(segments, events, [0, 1, 2, 3, 4].map((index) => ({ index, sound: index + 1 })));
    const sounded = result.filter((segment) => segment.emphasisSfxPresetId).length;
    expect(sounded).toBeLessThanOrEqual(5);
    expect(result[0].emphasisSfxPresetId).toBe(TEAM_SFX.step);
    expect(result[4].emphasisSfxPresetId).toBe(TEAM_SFX.step);
  });

  it("AIが答えられない時は1つおきに選び、音を替える", () => {
    expect(fallbackEmphasisPicks(5)).toEqual([{ index: 0, sound: 1 }, { index: 2, sound: 2 }, { index: 4, sound: 3 }]);
  });
});

describe("締めの段の間の効果音", () => {
  it("締めの段が出てからは、見出し・項目の音を鳴らさず、締めの音だけ", async () => {
    const { collectSfxEvents } = await import("./sfxPlan");
    const { CTA_STAGE_TAG, TOPIC_FRAME } = await import("./template");
    const seg = (key: string, seconds: number) => ({ key, durationInSeconds: seconds, caption: "字幕", startFromSeconds: 0 }) as never;
    const state = {
      segments: [seg("a", 5), seg("b", 5), seg("c", 5)],
      globalOverlays: [{ text: "ご予約は", tag: CTA_STAGE_TAG, startOffsetSeconds: 10 }],
      globalShapes: [],
      frameFills: [
        { frame: TOPIC_FRAME, label: "価格", key: "a", sourceSeconds: 0 },
        { frame: TOPIC_FRAME, label: "保証", key: "c", sourceSeconds: 0 },
      ],
      templateCta: "ご予約は",
    } as never;
    const template = { cta: { seconds: 4 } } as never;
    const kinds = collectSfxEvents(state, template).map((event) => [event.kind, event.seconds]);
    expect(kinds.filter(([kind]) => kind === "締め")).toEqual([["締め", 10]]);
    expect(kinds.some(([kind, seconds]) => kind === "見出し" && (seconds as number) >= 10)).toBe(false);
  });
});

describe("板の中に出す項目名", () => {
  it("強調にしなくても、次の項目の音の出来事になる", async () => {
    const { collectSfxEvents } = await import("./sfxPlan");
    const state = { segments: [seg("前置き", 2), { ...seg("DM", 2), plateItem: true }, seg("糖尿病", 2)], globalOverlays: [], globalShapes: [], frameFills: [] } as never;
    expect(collectSfxEvents(state, null).map((event) => [event.kind, event.text])).toEqual([["項目", "DM"]]);
  });
});
