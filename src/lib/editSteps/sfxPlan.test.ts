import { describe, expect, it } from "vitest";
import type { ProjectSegment } from "@/lib/videoProject";
import {
  DEFAULT_EMPHASIS_SOUND,
  DEFAULT_STRUCTURE_SOUNDS as S,
  EMPHASIS_SFX_PROMPT,
  fallbackEmphasisPicks,
  isEmphasisSe,
  keepToneSounds,
  placeSfx,
  SE_CATEGORIES,
  SE_SOUNDS,
  structureSoundsOf,
  type SfxEvent,
} from "./sfxPlan";

const seg = (key: string, seconds: number): ProjectSegment => ({ key, durationInSeconds: seconds, caption: key } as unknown as ProjectSegment);
const segments = Array.from({ length: 12 }, (_, i) => seg(`s${i}`, 1));
const ev = (segmentIndex: number, kind: SfxEvent["kind"]): SfxEvent => ({ seconds: segmentIndex, kind, text: "", segmentIndex });
/** 分類の名前と音の名前から、AIに見せる音の番号。 */
const no = (category: string, label: string) => SE_SOUNDS.findIndex((sound) => sound.category.name === category && sound.label === label) + 1;

describe("内藤さんの効果音の分類(2026-12-15)", () => {
  it("11の分類と、フォルダーの中身の48個", () => {
    expect(SE_CATEGORIES.map((category) => category.name)).toEqual([
      "ポジティブ", "ネガティブ", "ツッコミ", "クイズ", "おちゃめ", "かわいい", "焦る", "ガヤ、盛り上げ", "部分強調使用", "オブジェクト表示", "[オブジェクト表示]重要、まとめ、ポイント",
    ]);
    expect(SE_SOUNDS).toHaveLength(48);
    expect(new Set(SE_SOUNDS.map((sound) => sound.id)).size).toBe(48);
  });

  it("指示文に、強調はネガティブ/ポジティブの分類の音だけが出て、字幕にどちらかが付く(12/15)", () => {
    const prompt = EMPHASIS_SFX_PROMPT(
      [
        { index: 0, seconds: 1, text: "最高です", nearStructure: false, tone: "positive" },
        { index: 1, seconds: 3, text: "放置すると悪化します", nearStructure: false, tone: "negative" },
      ],
      1
    );
    expect(prompt).toContain("【ポジティブ】");
    expect(prompt).toContain("【ネガティブ】");
    expect(prompt).not.toContain("【ツッコミ】");
    expect(prompt).not.toContain("【部分強調使用】");
    expect(prompt).toContain("「最高です」(ポジティブ)");
    expect(prompt).toContain("「放置すると悪化します」(ネガティブ)");
  });

  it("AIが違う分類の音を選んだ時は、字幕の側の分類の音に替える", () => {
    const positive = no("ポジティブ", "キラッ1");
    const tsukkomi = no("ツッコミ", "小パンチ");
    const picks = keepToneSounds([{ index: 0, sound: positive }, { index: 1, sound: positive }, { index: 2, sound: tsukkomi }], ["positive", "negative", "positive"]);
    expect(picks[0].sound).toBe(positive);
    expect(SE_SOUNDS[picks[1].sound - 1].category.name).toBe("ネガティブ");
    expect(SE_SOUNDS[picks[2].sound - 1].category.name).toBe("ポジティブ");
  });

  it("画面に物が出る時の音は、分類に合う物だけ使い、締めと印は別の音にする", () => {
    const point = no("[オブジェクト表示]重要、まとめ、ポイント", "決定ボタンを押す4");
    const sounds = structureSoundsOf({ objectSound: no("オブジェクト表示", "カーソル移動1"), photoSound: no("ポジティブ", "キラッ1"), pointSound: point, closingSound: point });
    expect(sounds.object).toBe(SE_SOUNDS[no("オブジェクト表示", "カーソル移動1") - 1].id);
    expect(sounds.photo).toBe(S.photo);
    expect(sounds.point).toBe(SE_SOUNDS[point - 1].id);
    expect(sounds.closing).not.toBe(sounds.point);
  });
});

describe("工程7の効果音の置き方", () => {
  it("見出し・項目は毎回同じ音、強調はAIが選んだ物だけ・選んだ音", () => {
    const events = [ev(0, "冒頭"), ev(2, "見出し"), ev(4, "強調"), ev(6, "項目"), ev(8, "強調"), ev(10, "締め")];
    const tsukkomi = no("ツッコミ", "小パンチ");
    const result = placeSfx(segments, events, [{ index: 1, sound: tsukkomi }]);
    expect(result[0].emphasisSfxPresetId).toBe(S.object);
    expect(result[2].emphasisSfxPresetId).toBe(S.object);
    expect(result[6].emphasisSfxPresetId).toBe(S.object);
    expect(result[4].emphasisSfxPresetId).toBeUndefined();
    expect(result[8].emphasisSfxPresetId).toBe(SE_SOUNDS[tsukkomi - 1].id);
    expect(result[10].emphasisSfxPresetId).toBe(S.closing);
  });

  it("強調の字幕に、画面に物が出る時の音を選んだ時は、ふつうの強調の音にする", () => {
    const result = placeSfx(segments, [ev(4, "強調")], [{ index: 0, sound: no("オブジェクト表示", "パッ") }]);
    expect(result[4].emphasisSfxPresetId).toBe(DEFAULT_EMPHASIS_SOUND);
    expect(isEmphasisSe(DEFAULT_EMPHASIS_SOUND)).toBe(true);
  });

  it("同じクリップに重なったら優先の高い方(印は強調より先)", () => {
    const result = placeSfx(segments, [ev(3, "強調"), ev(3, "印")], [{ index: 0, sound: 1 }]);
    expect(result[3].emphasisSfxPresetId).toBe(S.point);
  });

  it("AIで作った絵とポジティブ・ネガティブの強調が同時に出る時は、強調の音を先にする(2026-12-24 鈴木さん)", () => {
    const item = { ...ev(3, "項目"), withImage: true };
    const negative = { ...ev(3, "強調"), tone: "negative" as const };
    const picked = placeSfx(segments, [item, negative], [{ index: 0, sound: no("ネガティブ", SE_CATEGORIES.find((c) => c.name === "ネガティブ")!.sounds[0].label) }]);
    expect(picked[3].emphasisSfxPresetId).toBe(SE_CATEGORIES.find((c) => c.name === "ネガティブ")!.sounds[0].id);
    // AIが鳴らす字幕に選んでいなくても、ネガティブの分類の音を鳴らす
    const unpicked = placeSfx(segments, [item, negative], []);
    expect(SE_CATEGORIES.find((c) => c.name === "ネガティブ")!.sounds.map((sound) => sound.id)).toContain(unpicked[3].emphasisSfxPresetId);
    // 絵の無い項目・分類の無い強調は、今までどおり項目の音
    expect(placeSfx(segments, [ev(3, "項目"), negative], [{ index: 0, sound: 1 }])[3].emphasisSfxPresetId).toBe(S.object);
    expect(placeSfx(segments, [item, ev(3, "強調")], [{ index: 0, sound: 1 }])[3].emphasisSfxPresetId).toBe(S.object);
  });

  it("0.7秒以内に続く時は、優先の高い方だけ鳴らす", () => {
    const short = [seg("a", 0.5), seg("b", 0.5), seg("c", 1)];
    const result = placeSfx(short, [ev(0, "強調"), ev(1, "見出し")], [{ index: 0, sound: 1 }]);
    expect(result[0].emphasisSfxPresetId).toBeUndefined();
    expect(result[1].emphasisSfxPresetId).toBe(S.object);
  });

  it("どの10秒でも5個を超える所は、強調の音から外す", () => {
    const events = [ev(0, "見出し"), ev(1, "強調"), ev(2, "強調"), ev(3, "強調"), ev(4, "項目"), ev(5, "強調"), ev(6, "強調")];
    const result = placeSfx(segments, events, [0, 1, 2, 3, 4].map((index) => ({ index, sound: index + 1 })));
    const sounded = result.filter((segment) => segment.emphasisSfxPresetId).length;
    expect(sounded).toBeLessThanOrEqual(5);
    expect(result[0].emphasisSfxPresetId).toBe(S.object);
    expect(result[4].emphasisSfxPresetId).toBe(S.object);
  });

  it("AIが答えられない時は1つおきに選び、字幕の側の分類の音にする", () => {
    const picks = fallbackEmphasisPicks(["positive", "positive", "negative", "positive", "positive"]);
    expect(picks.map((pick) => pick.index)).toEqual([0, 2, 4]);
    expect(picks.map((pick) => SE_SOUNDS[pick.sound - 1].category.name)).toEqual(["ポジティブ", "ネガティブ", "ポジティブ"]);
    expect(picks[0].sound).not.toBe(picks[2].sound);
  });
});

describe("強調の字幕のネガティブ/ポジティブ(12/15)", () => {
  it("強調の字幕の出来事に、文字スタイルの側(56〜61はネガティブ)を付ける", async () => {
    const { collectSfxEvents } = await import("./sfxPlan");
    const seg = (key: string, textStyleId: string) =>
      ({ key, durationInSeconds: 2, caption: key, startFromSeconds: 0, captionAnimation: "pop", captionEmphasis: { band: false, textStyleId } }) as never;
    const state = { segments: [seg("悪化します", "creative-057"), seg("安いです", "creative-082")], globalOverlays: [], globalShapes: [], frameFills: [] } as never;
    expect(collectSfxEvents(state, null).map((event) => [event.text, event.tone])).toEqual([
      ["悪化します", "negative"],
      ["安いです", "positive"],
    ]);
  });

  it("カメラマン・司会進行の字幕は、強調になっていても振り分けの音を付けない", async () => {
    const { collectSfxEvents } = await import("./sfxPlan");
    const seg = (key: string, captionSpeakerRole: string) =>
      ({ key, durationInSeconds: 2, caption: key, startFromSeconds: 0, captionAnimation: "pop", captionSpeakerRole, captionEmphasis: { band: false, textStyleId: "creative-057" } }) as never;
    const state = { segments: [seg("痛いですか", "camera"), seg("司会です", "host"), seg("悪化します", "performer")], globalOverlays: [], globalShapes: [], frameFills: [] } as never;
    expect(collectSfxEvents(state, null).map((event) => event.text)).toEqual(["悪化します"]);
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

describe("手本の効果音との合わせ方(手本が全て)", () => {
  it("見出しの音は手本の音、強調は見た目が結び付いた時だけ手本の音で、ほかは分類から選んだ音のまま", async () => {
    const { templateSounds } = await import("./template");
    const positive = SE_SOUNDS[no("ポジティブ", "キラッ1") - 1].id;
    const template = { emphasisStyles: [{ textColor: "#FF0000", sound: "exact:手本の強調" }], structureSound: "exact:手本の見出し" } as never;
    const state = {
      segments: [
        { ...seg("a", 1), emphasisSfxPresetId: S.object },
        { ...seg("b", 1), emphasisSfxPresetId: positive, captionEmphasis: { textColor: "#ff0000" } },
        { ...seg("c", 1), emphasisSfxPresetId: positive, captionEmphasis: { textColor: "#00FF00" } },
      ],
    } as never;
    const result = templateSounds(state, template, { isEmphasisSound: isEmphasisSe, stepSound: S.object, endingSound: S.closing, keepUnmatched: true, isAllowedSound: () => true });
    expect(result.map((segment) => segment.emphasisSfxPresetId)).toEqual(["exact:手本の見出し", "exact:手本の強調", positive]);
  });
});

describe("効果音は11分類の音だけ(2026-12-22 MASAKIさんの決め)", () => {
  const cut = (file: string) => `exact:audio/exact-sfx/3472d28fb33d1e404b73e05ea03c53b4/${file}`;
  it("手本から切り出した音は、見出し・締め・強調のどれにも使わず、分類から選んだ音のまま", async () => {
    const { templateSounds } = await import("./template");
    const { isSeSound } = await import("./sfxPlan");
    const positive = SE_SOUNDS[no("ポジティブ", "キラッ1") - 1].id;
    const template = { emphasisStyles: [{ textColor: "#FF0000", sound: cut("s1.wav") }], structureSound: cut("s2.wav"), closingSound: cut("s3.wav") } as never;
    const state = {
      segments: [
        { ...seg("a", 1), emphasisSfxPresetId: S.object },
        { ...seg("b", 1), emphasisSfxPresetId: positive, captionEmphasis: { textColor: "#ff0000" } },
        { ...seg("c", 1), emphasisSfxPresetId: S.closing },
      ],
    } as never;
    const result = templateSounds(state, template, { isEmphasisSound: isEmphasisSe, stepSound: S.object, endingSound: S.closing, keepUnmatched: true, isAllowedSound: isSeSound });
    expect(result.map((segment) => segment.emphasisSfxPresetId)).toEqual([S.object, positive, S.closing]);
  });
  it("11分類の48個だけが鳴らしてよい音。チームの音・プリセット・手本から切り出した音・分類に入っていない2個は鳴らさない", async () => {
    const { isSeSound } = await import("./sfxPlan");
    expect(SE_SOUNDS.length).toBe(48);
    expect(new Set(SE_SOUNDS.map((sound) => sound.category.key)).size).toBe(11);
    expect(SE_SOUNDS.every((sound) => isSeSound(sound.id))).toBe(true);
    for (const id of [cut("s1.wav"), "exact:audio/team-sfx/em-bon.wav", "pop", "exact:audio/presets/sfx/pop.mp3", "exact:audio/naito-sfx/n38.mp3", "exact:audio/naito-sfx/n45.mp3"])
      expect(isSeSound(id)).toBe(false);
  });
  it("最後の確かめ: 11分類に無い音は、前に選んだ11分類の音に戻し、それも無ければ鳴らさない", async () => {
    const { onlySeSounds } = await import("./sfxPlan");
    const before = [{ emphasisSfxPresetId: S.object }, { emphasisSfxPresetId: undefined }, { emphasisSfxPresetId: S.closing }];
    const after = [{ emphasisSfxPresetId: "exact:audio/team-sfx/em-bon.wav" }, { emphasisSfxPresetId: "pop" }, { emphasisSfxPresetId: S.closing }];
    const { segments, replaced } = onlySeSounds(after, before);
    expect(segments.map((segment) => segment.emphasisSfxPresetId)).toEqual([S.object, undefined, S.closing]);
    expect(replaced).toBe(2);
  });
});
