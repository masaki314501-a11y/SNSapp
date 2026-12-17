import { describe, expect, it } from "vitest";
import type { ImageOverlay, ShapeOverlay, TextOverlay } from "@video/shared/schema";
import { estimateOverlayBox } from "@video/shared/textWrap";
import { fitIntoGuide, GUIDE_BOX, mergeRows } from "./guide";

const shape = (over: Partial<ShapeOverlay>): ShapeOverlay => ({
  kind: "rect",
  startOffsetSeconds: 0,
  xPercent: 50,
  yPercent: 50,
  widthPercent: 30,
  heightPercent: 10,
  borderWidthPx: 8,
  fillOpacity: 1,
  cornerRadiusPx: 24,
  animation: "none",
  ...over,
});
const image = (over: Partial<ImageOverlay>): ImageOverlay => ({
  src: "a.png",
  startOffsetSeconds: 0,
  xPercent: 50,
  yPercent: 50,
  widthPercent: 30,
  rotationDeg: 0,
  cornerRadiusPx: 0,
  animation: "none",
  ...over,
});
const text = (over: Partial<TextOverlay>): TextOverlay => ({
  text: "1位",
  startOffsetSeconds: 0,
  xPercent: 50,
  yPercent: 50,
  fontSizePx: 40,
  color: "#FFFFFF",
  rotationDeg: 0,
  animation: "none",
  ...over,
});

const inside = (box: { left: number; right: number; top: number; bottom: number }) =>
  box.left >= GUIDE_BOX.left - 0.01 && box.right <= GUIDE_BOX.right + 0.01 && box.top >= GUIDE_BOX.top - 0.01 && box.bottom <= GUIDE_BOX.bottom + 0.01;

describe("fitIntoGuide(編集画面のガイドの内側の線に収める)", () => {
  it("もう線の中にある物は、何も変えない", () => {
    const items = { globalShapes: [shape({})], globalOverlays: [text({})], clips: [] };
    expect(fitIntoGuide(items)).toBe(items);
  });

  it("ランキングの左の枠(左4%から)と右の大きな写真(右96%まで)を、並びを崩さずに線の中へ入れる", () => {
    // 手本と同じ並び: 左に縦の枠、枠の左下に順位の数字、枠の中の写真、右に大きく出す写真
    const frames = [0, 1, 2].map((i) => shape({ xPercent: 20.5, yPercent: 20 + i * 12, widthPercent: 33, heightPercent: 10 }));
    const numbers = [0, 1, 2].map((i) => text({ text: `${i + 1}位`, xPercent: 8, yPercent: 23 + i * 12 }));
    const inFrame = image({ xPercent: 20.5, yPercent: 20, widthPercent: 33, heightPercent: 10 });
    const popup = image({ xPercent: 76, yPercent: 60, widthPercent: 40, heightPercent: 15 });
    const title = text({ text: "症状ランキング", xPercent: 50, yPercent: 5, fontSizePx: 50 });
    const out = fitIntoGuide({ globalShapes: frames, globalOverlays: [...numbers, title], globalImages: [inFrame, popup], clips: [] });

    for (const s of out.globalShapes!) {
      expect(inside({ left: s.xPercent - s.widthPercent / 2, right: s.xPercent + s.widthPercent / 2, top: s.yPercent - s.heightPercent / 2, bottom: s.yPercent + s.heightPercent / 2 })).toBe(true);
    }
    for (const t of out.globalOverlays!) expect(inside(estimateOverlayBox(t))).toBe(true);
    for (const i of out.globalImages!) {
      expect(inside({ left: i.xPercent - i.widthPercent / 2, right: i.xPercent + i.widthPercent / 2, top: i.yPercent - i.heightPercent! / 2, bottom: i.yPercent + i.heightPercent! / 2 })).toBe(true);
    }
    // 枠の中の写真は、枠とぴったり同じ所・大きさのまま
    const [f0] = out.globalShapes!;
    const [img0] = out.globalImages!;
    expect(img0.xPercent).toBeCloseTo(f0.xPercent, 1);
    expect(img0.widthPercent).toBeCloseTo(f0.widthPercent, 1);
    // 枠どうしの間は同じ割合で縮み、等間隔のまま
    const ys = out.globalShapes!.map((s) => s.yPercent);
    expect(ys[2] - ys[1]).toBeCloseTo(ys[1] - ys[0], 1);
    // 順位の数字と枠の左端の、横のずれ方が同じ(数字が枠から外れない)
    const frameLeft = f0.xPercent - f0.widthPercent / 2;
    const numberX = out.globalOverlays![0].xPercent;
    expect(numberX - frameLeft).toBeGreaterThan(0);
    expect(numberX - frameLeft).toBeLessThanOrEqual(8 - 4 + 0.01);
  });

  it("画面の端から端までの帯は、横幅はそのままで、縦だけ線の中へ寄せる", () => {
    const band = shape({ xPercent: 50, yPercent: 5, widthPercent: 100, heightPercent: 6, decorative: true });
    const out = fitIntoGuide({ globalShapes: [band], clips: [] });
    expect(out.globalShapes![0].widthPercent).toBe(100);
    expect(out.globalShapes![0].yPercent - out.globalShapes![0].heightPercent / 2).toBeGreaterThanOrEqual(GUIDE_BOX.top);
  });

  it("大きな写真が動いてくる元の位置(moveFrom)も、線の中に入れる", () => {
    const moving = image({ xPercent: 20, yPercent: 30, widthPercent: 30, heightPercent: 10, moveFrom: { xPercent: 80, yPercent: 60, widthPercent: 40, heightPercent: 15 } });
    const out = fitIntoGuide({ globalImages: [moving], clips: [] });
    const m = out.globalImages![0].moveFrom!;
    expect(m.xPercent + m.widthPercent / 2).toBeLessThanOrEqual(GUIDE_BOX.right);
  });

  it("クリップごとの文字・画像も、縦に重なる物と一緒に寄せる", () => {
    const out = fitIntoGuide({
      globalOverlays: [text({ text: "名前", xPercent: 20, yPercent: 50 })],
      clips: [{ images: [image({ xPercent: 6, yPercent: 50, widthPercent: 20, heightPercent: 10 })] }],
    });
    const moved = out.clips[0].images![0];
    expect(moved.xPercent - moved.widthPercent / 2).toBeGreaterThanOrEqual(GUIDE_BOX.left);
    // 文字も同じだけ右へずれる(並びが崩れない)
    expect(out.globalOverlays![0].xPercent - 20).toBeCloseTo(moved.xPercent - 6, 1);
  });

  it("上のタイトルだけが線より上にある時は、タイトルを下へずらすだけで、下のカードは縮めない", () => {
    const title = text({ text: "日本vs韓国", xPercent: 50, yPercent: 6, fontSizePx: 60 });
    const cards = [shape({ xPercent: 30, yPercent: 75, widthPercent: 36, heightPercent: 18 }), shape({ xPercent: 70, yPercent: 75, widthPercent: 36, heightPercent: 18 })];
    const out = fitIntoGuide({ globalOverlays: [title], globalShapes: cards, clips: [] });
    expect(out.globalShapes).toEqual(cards);
    expect(inside(estimateOverlayBox(out.globalOverlays![0]))).toBe(true);
    expect(out.globalOverlays![0].fontSizePx).toBe(60);
  });

  it("下のカードが線を越え、上へずらすと字幕にくっつく時は、見出しの位置は動かさず、カードを縮めて収める", () => {
    const heading = text({ text: "スピード", xPercent: 50, yPercent: 56, fontSizePx: 60, backgroundColor: "#FFFFFF" });
    const cards = [shape({ xPercent: 30, yPercent: 77, widthPercent: 36, heightPercent: 30 }), shape({ xPercent: 70, yPercent: 77, widthPercent: 36, heightPercent: 30 })];
    // 字幕は見出しのすぐ上(42〜51%)。全体を上へずらすと、見出しが字幕にくっつく
    const out = fitIntoGuide({ globalOverlays: [heading], globalShapes: cards, clips: [] }, { top: 42, bottom: 51 });
    const box = estimateOverlayBox(out.globalOverlays![0]);
    expect(box.top).toBeCloseTo(estimateOverlayBox(heading).top, 1);
    const card = out.globalShapes![0];
    expect(card.yPercent + card.heightPercent / 2).toBeLessThanOrEqual(GUIDE_BOX.bottom);
  });

  it("左の枠が左へ、右の写真と名前が右へ少し出る時は、それぞれずらすだけで縮めない(写真から枠へ動く物も)", () => {
    const frames = [0, 1, 2, 3, 4, 5].map((i) => shape({ xPercent: 20.5, yPercent: 20 + i * 12, widthPercent: 33, heightPercent: 10 }));
    const popup = image({ xPercent: 72, yPercent: 66, widthPercent: 40, heightPercent: 13, moveFrom: undefined });
    const inFrame = image({ xPercent: 20.5, yPercent: 32, widthPercent: 33, heightPercent: 10, moveFrom: { xPercent: 72, yPercent: 66, widthPercent: 40, heightPercent: 13 } });
    const name = text({ text: "バニーティース", xPercent: 72, yPercent: 75, fontSizePx: 56, backgroundColor: "#FFFFFF" });
    const title = text({ text: "矯正した方がいい", xPercent: 30, yPercent: 8, fontSizePx: 46, moveFrom: { xPercent: 50, yPercent: 45, fontSizePx: 120 } });
    const out = fitIntoGuide({ globalShapes: frames, globalImages: [popup, inFrame], globalOverlays: [name, title], clips: [] });
    expect(out.globalImages![0].widthPercent).toBe(40);
    expect(out.globalOverlays![0].fontSizePx).toBe(56);
    expect(out.globalOverlays![1].fontSizePx).toBe(46);
    expect(out.globalShapes![0].widthPercent).toBe(33);
    // 動く前の位置(写真の所)は写真と同じだけずれ、置いた位置(枠の所)は枠と同じだけずれる
    expect(out.globalImages![1].moveFrom!.xPercent).toBeCloseTo(out.globalImages![0].xPercent, 1);
    expect(out.globalImages![1].xPercent).toBeCloseTo(out.globalShapes![0].xPercent, 1);
    for (const s of out.globalShapes!) expect(s.xPercent - s.widthPercent / 2).toBeGreaterThanOrEqual(GUIDE_BOX.left);
    const p = out.globalImages![0];
    expect(p.xPercent + p.widthPercent / 2).toBeLessThanOrEqual(GUIDE_BOX.right);
  });
  it("縦のまとまりで寄せる時も、同じ大きさで並ぶ枠は1つのまとまりにする(下の3つだけ写真と一緒に縮まない)", () => {
    const box = (top: number) => ({ left: 2.9, right: 41.7, top, bottom: top + 10.2 });
    const frame = (i: number) => ({ id: `gs${i}`, boxes: [box(18 + i * 12.75)] });
    const photo = { id: "gi0", boxes: [{ left: 50, right: 95, top: 60, bottom: 85 }] };
    const groups = mergeRows([[frame(0)], [frame(1)], [frame(2)], [frame(3), frame(4), frame(5), photo]]);
    expect(groups).toHaveLength(1);
    expect(groups[0].map((entry) => entry.id).sort()).toEqual(["gi0", "gs0", "gs1", "gs2", "gs3", "gs4", "gs5"]);
  });

  it("大きさが違う物や、動く前の位置は、つながない", () => {
    const a = { id: "a", boxes: [{ left: 10, right: 40, top: 10, bottom: 20 }] };
    const b = { id: "b", boxes: [{ left: 10, right: 30, top: 30, bottom: 40 }] };
    const c = { id: "c:from", boxes: [{ left: 10, right: 40, top: 50, bottom: 60 }] };
    expect(mergeRows([[a], [b], [c]])).toHaveLength(3);
  });
});


describe("枠と同じ大きさの飾り(話している枠の赤い線)", () => {
  it("黒い枠と一緒に横にも動く(12/17 このワード)", async () => {
    const { fitIntoGuide } = await import("./guide");
    const frame = { kind: "rect" as const, xPercent: 19.6, yPercent: 41.25, widthPercent: 25.6, heightPercent: 13.5, borderColor: "#030305", borderWidthPx: 8, fillOpacity: 1, startOffsetSeconds: 0, cornerRadiusPx: 0, animation: "fade" as const };
    const red = { ...frame, borderColor: "#F00103", decorative: true, startOffsetSeconds: 5 };
    const fitted = fitIntoGuide({ globalShapes: [frame, red], clips: [] });
    const [black, active] = fitted.globalShapes!;
    expect(black.xPercent).not.toBe(19.6);
    expect(active.xPercent).toBe(black.xPercent);
    expect(active.widthPercent).toBe(black.widthPercent);
  });
});
