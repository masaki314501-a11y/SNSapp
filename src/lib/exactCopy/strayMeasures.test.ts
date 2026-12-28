import { describe, expect, it } from "vitest";
import { strayMeasures } from "./reproTest";

describe("strayMeasures", () => {
  it("ほかの枠とそろっている中で、1つだけ大きく離れた所で重なった枠を出す", () => {
    expect([...strayMeasures([{ dx: -4.7, dy: 8.1 }, { dx: 1.5, dy: 0.1 }, { dx: 1.4, dy: 0.2 }, { dx: 1.6, dy: 0 }])]).toEqual([0]);
  });
  it("ほかの枠どうしがばらばらなら決めない", () => {
    expect([...strayMeasures([{ dx: -4, dy: 0 }, { dx: 3, dy: 0 }, { dx: 0, dy: 5 }])]).toEqual([]);
  });
  it("許しの3倍の内のずれは取り違えにしない", () => {
    expect([...strayMeasures([{ dx: 1.5, dy: 0 }, { dx: 0, dy: 0 }, { dx: 0.1, dy: 0 }, { dx: 0, dy: 0.1 }])]).toEqual([]);
  });
});
