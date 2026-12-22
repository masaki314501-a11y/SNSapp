import { describe, expect, it } from "vitest";
import { breakIntoLines } from "./textWrap";

describe("breakIntoLines", () => {
  it("数の単位とカタカナの語の間では分けられる(字を縮めずに2行にする)", () => {
    expect(breakIntoLines("およそ6本インプラント打って", 74, 864)).toEqual(["およそ6本", "インプラント打って"]);
  });

  it("収まる文はそのまま1行", () => {
    expect(breakIntoLines("日本の方が安い", 80, 984)).toEqual(["日本の方が安い"]);
  });

  it("長い文は文節の切れ目で、長さのそろった行に分ける(言葉の途中で切らない)", () => {
    const lines = breakIntoLines("韓国の先生を全員知っているわけじゃないから", 74, 984);
    expect(lines.length).toBe(2);
    expect(lines.join("")).toBe("韓国の先生を全員知っているわけじゃないから");
    expect(lines.some((line) => /^[っているわけじゃないから]/.test(line) && line.startsWith("っ"))).toBe(false);
    expect(lines[1].startsWith("知っている")).toBe(true);
  });

  it("明示した改行は守り、行頭に句読点・小さい仮名を置かない", () => {
    const lines = breakIntoLines("歯のお悩みがある方は\nプロフィールのリンクからご予約をお願いします！", 74, 984);
    expect(lines[0]).toBe("歯のお悩みがある方は");
    expect(lines.length).toBe(3);
    for (const line of lines) expect(/^[、。！ーっ]/.test(line)).toBe(false);
  });

  it("強調する語は途中で切らない", () => {
    const lines = breakIntoLines("当院ではマウスピース矯正の保証期間が5年あります", 74, 700, ["保証期間が5年"], 1.25);
    expect(lines.some((line) => line.includes("保証期間が5年"))).toBe(true);
  });

  it("カタカナの語は途中で切らない(イン/プラントにしない)", () => {
    expect(breakIntoLines("5分でできるインプラント", 90, 984)).toEqual(["5分でできる", "インプラント"]);
    // 幅は超えない。「即日」だけの行になっても、カタカナの語は割らない(字幕では、3行になる時は字を少し小さくして2行にする)
    const lines = breakIntoLines("即日インプラントって知ってますか", 80, 700);
    expect(lines).toEqual(["即日", "インプラントって", "知ってますか"]);
    expect(lines.some((line) => line.endsWith("イン") || line.startsWith("プラント"))).toBe(false);
    for (const line of lines) expect([...line].length * 80).toBeLessThanOrEqual(700);
  });
});

describe("数・分数・単位の途中で改行しない", () => {
  it("「1/3」「60万円」を分けない", () => {
    for (const width of [200, 260, 320, 380, 440, 500]) {
      const lines = breakIntoLines("日本よりも1/3くらい安いのかな", 48, width);
      expect(lines.some((line) => line.endsWith("1/") || line.endsWith("1") || line.startsWith("/3") || line.startsWith("3く"))).toBe(false);
      const money = breakIntoLines("高いところだと100万円くらいするけど", 48, width);
      expect(money.some((line) => line.endsWith("100") || line.startsWith("万円"))).toBe(false);
      const man = breakIntoLines("高いところだと40万円ぐらいで", 48, width);
      expect(man.some((line) => line.endsWith("40万") || line.startsWith("円"))).toBe(false);
    }
  });
});

describe("短すぎる行を作らない", () => {
  it("「予約」だけの行にしない", () => {
    for (const width of [300, 340, 380, 420, 460]) {
      const lines = breakIntoLines("プロフィールに予約リンクあるので", 48, width);
      if (lines.length > 1) expect(lines.some((line) => [...line].length <= 2)).toBe(false);
    }
  });
});

describe("言葉の途中で改行しない(ランキングの字幕で割れた所)", () => {
  it("口ゴボ・なっちゃう・カタカナの長い語を割らない", () => {
    const lines = (text: string) => breakIntoLines(text, 74.4, 540);
    expect(lines("いわゆる口ゴボとかって").some((line) => line.endsWith("口"))).toBe(false);
    expect(lines("口呼吸になっちゃうんで").some((line) => line.endsWith("っ"))).toBe(false);
    expect(lines("口元出ちゃってる出っ歯の方って").some((line) => /^[るっ]/.test(line))).toBe(false);
    expect(lines("プロフィールの予約リンクあるので").some((line) => line.startsWith("の"))).toBe(false);
  });
  it("漢字の語の途中で切らない(2026-12-22 単語で改行NG。仮/歯・人工/的・開/咬にしない)", () => {
    for (const text of ["その日にもう仮歯入れれるんですけど", "それは人工的に治せる", "開咬　開咬はねこれ"]) {
      const lines = breakIntoLines(text, 90, 700);
      expect(lines.join("")).toBe(text.replace(/\s/g, (m) => (lines.join("").includes(m) ? m : "")));
      for (let i = 1; i < lines.length; i++) {
        const pair = `${lines[i - 1].slice(-1)}${lines[i][0]}`;
        expect(["仮歯", "工的", "開咬"]).not.toContain(pair);
      }
    }
  });
});
