import { describe, expect, it } from "vitest";
import { explainHttpFailure, explainStepError, stepStopMessage } from "./stepErrors";

describe("工程が止まった時の言い換え(12/15)", () => {
  it("英語の誤りは、専門用語なしの原因とどうすればよいかにする", () => {
    const missing = explainStepError(Object.assign(new Error("open '/app/public/videos/a.mp4'"), { code: "ENOENT" }));
    expect(missing.cause).toContain("動画のファイルが、サーバーに見つかりません");
    expect(missing.advice).toContain("入れ直して");
    expect(explainStepError(new Error("JavaScript heap out of memory")).cause).toContain("メモリ");
    expect(explainStepError(new Error("ffmpeg exited with code 1")).cause).toContain("動画の音や映像を読み取る所");
    expect(explainStepError(new Error("429 RESOURCE_EXHAUSTED")).cause).toContain("AIが混んでいる");
    const unknown = explainStepError(new Error("Cannot read properties of undefined (reading 'x')"));
    expect(unknown.cause).toBe("思いがけない不具合が起きました");
    expect(unknown.detail).toContain("Cannot read properties");
  });

  it("日本語の文はそのまま原因にし、どうすればよいかが書いてあれば重ねない", () => {
    const info = explainStepError(new Error("AIの呼び出しに失敗しました。少し時間をおいて、もう一度お試しください"));
    expect(info.cause).toBe("AIの呼び出しに失敗しました。少し時間をおいて、もう一度お試しください");
    expect(info.advice).toBe("");
  });

  it("返事が来ない・サーバーが止まった時も、原因を出す", () => {
    expect(explainHttpFailure(0).cause).toContain("通信が切れました");
    expect(explainHttpFailure(502).cause).toContain("サーバーが途中で止まりました");
  });

  it("工程の前の型の用意で止まった時は、工程の番号を付けない", () => {
    expect(stepStopMessage(0, "手本から型を用意する", { cause: "AIが混んでいます", advice: "" })).toBe("「手本から型を用意する」で止まりました。原因: AIが混んでいます。");
  });

  it("画面の文に、工程の番号と名前と原因が入る", () => {
    expect(stepStopMessage(5, "字幕を入れる", { cause: "AIが混んでいます", advice: "少し待ってください" })).toBe(
      "工程5「字幕を入れる」で止まりました。原因: AIが混んでいます。少し待ってください。"
    );
  });
});
