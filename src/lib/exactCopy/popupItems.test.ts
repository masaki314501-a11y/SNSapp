import { describe, expect, it } from "vitest";
import { measurePopupItems } from "./extract";

const W = 108;
const H = 192;

/** 0.5秒ごとの場面。背景は毎回少しずつ動き、写真と名前は出ている間だけ同じ色で描く */
const frameAt = (k: number, photo: number | null, name: number | null) => {
  const pixels = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      const inPhoto = x >= 50 && x < 90 && y >= 115 && y < 155;
      const inName = x >= 55 && x < 85 && y >= 160 && y < 168;
      // 名前は白い帯(250)に、項目ごとに違う並びの黒い字(name で並びを変える)
      const nameValue = name !== null && x % (name % 5 + 2) === 0 ? 0 : 250;
      const value = inPhoto && photo !== null ? photo : inName && name !== null ? nameValue : (x * 7 + y * 3 + k * 61) % 200;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
    }
  return { seconds: (k + 1) * 0.5, pixels };
};

describe("measurePopupItems", () => {
  it("項目ごとの写真の長さを出た順に測り、名前が次の項目まで残るかを見分ける(帯の高さは画面から測る)", () => {
    // 項目1: 2.5秒目から写真3秒・名前は次まで。項目2: 9秒目から写真6秒・名前は次まで。項目3: 18秒目から写真2秒
    const frames = Array.from({ length: 50 }, (_, k) => {
      const t = (k + 1) * 0.5;
      if (t >= 2.5 && t < 9) return frameAt(k, t < 5.5 ? 200 : null, 1);
      if (t >= 9 && t < 18) return frameAt(k, t < 15 ? 120 : null, 2);
      if (t >= 18 && t < 24) return frameAt(k, t < 20 ? 80 : null, 3);
      return frameAt(k, null, null);
    });
    const result = measurePopupItems(frames, W, H, { xPercent: 65, yPercent: 70, widthPercent: 40, heightPercent: 20 }, 85, "#FAFAFA");
    expect(result).not.toBeNull();
    expect(result!.startSeconds).toEqual([2.5, 9, 18]);
    expect(result!.itemSeconds).toEqual([3, 6, 2]);
    expect(result!.nameUntilNext).toBe(true);
  });
});
