# Gemini の Flex(半額の枠)が今の呼び出し方で使えるか(2026-12-24)

MASAKIさんの了承済みの作業(ピース経由)の②。先に「使えるか」を調べた。結論と数字だけを書く。

## 結論

- **Google の側**: 今の呼び出し方(`generateContent`)のまま、設定に `serviceTier: "flex"` を1つ足すと受け付けられた。今使っている部品(@google/genai 2.18.0)にもこの設定がある。
- **アプリの側**: このままでは使えない。Geminiの答えを待つ時間の決まりが10か所以上あり(25秒〜420秒)、Flex の答えはごく短い問いでも78〜168秒かかった。決まりより遅いと「待っても答えが返ってこない」になり、頼み直しを繰り返して工程が失敗する。
- そのため、**通常と Flex の比べ(5本・20本)は進めていない**(指示の「使えない形なら、理由と変える所を記録して、テストは無理に進めない」)。進めるかどうかは判断待ち。

## 試した事(12/24 夕方、1回ずつ。費用は合わせて1円未満)

問い「1+1は? 数字だけ」を、今のモデル名で通常と Flex で頼んだ。

| 頼んだモデル名 | 答えたモデル | 枠 | 答えまで | 結果 |
|---|---|---|---|---|
| gemini-pro-latest | gemini-3.1-pro-preview | standard | 3.4秒 | 答えた |
| gemini-pro-latest | — | flex | — | 「fetch failed」(通信が途中で切れた。何秒で切れたかは測っていない) |
| gemini-pro-latest(2回目) | gemini-3.1-pro-preview | flex | 78.2秒 | 答えた |
| gemini-flash-latest | gemini-3.8-flash | standard | 2.2秒 | 答えた |
| gemini-flash-latest | gemini-3.8-flash | flex | 167.6秒 | 答えた |

- 答えの中の「処理した枠」(`usageMetadata.serviceTier`)は、頼んだとおり `flex` だった。
- gemini-3.1-pro-preview と gemini-3.8-flash は、公式の Flex の対象モデルの一覧に入っている。

## 公式の説明(https://aistudio.google.com/docs/flex-inference、12/24 に読んだ。「プレビュー」の表示あり)

- 値段: 標準の50%(トークンごと)。
- 待ち時間: 「Minutes (1-15 min target)」。保証は無い(「Best-effort (Sheddable)」)。
- 混んでいる時: 503(容量が足りない)・429(上限)で断られる。**自動で標準の枠には切り替わらない**。頼み直し(待つ間を少しずつ伸ばす)は自分で作る。
- 手元の待ち時間は「10分以上」にするよう書いてある。
- Flex の分も、普通の回数の上限(RPM など)に数えられる。
- 絵を作るモデル(今使っている gemini-3.1-flash-image)は、Flex の対象の一覧に**無い**。

## 使うために変える所

1. **Flex にする設定**: Gemini の呼び出しを1か所で包んでいる所(`src/lib/gemini/usageLog.ts`)か、呼び出す所ごとに `serviceTier: "flex"` を足す。Flex を使うかどうかは環境変数で切り替え、指定が無ければ今のまま(標準)。
2. **答えを待つ時間の決まり**(Flex の時だけ15分ほどに伸ばす。今の値):
   - `src/lib/editSteps/ai.ts` 90秒(工程の多くの呼び出し。`askJson` の既定)
   - `src/lib/editSteps/faceTrack.ts` 25秒(顔の位置)
   - `src/lib/editSteps/speechMatch.ts` 25秒・120秒(聞き直し)
   - `src/lib/editSteps/imageMatch.ts` 120秒
   - `src/lib/editSteps/speechCaptions.ts` 300秒
   - `src/lib/editSteps/fillImage.ts` 120秒(絵。Flex の対象外なので変えない)
   - `src/lib/gemini/extractStyle.ts` 120秒・`reviseEdit.ts` 120秒・`transcribeCaptions.ts` 180秒・`editExampleSelection.ts` 180秒・`editExampleBreakdown.ts` 420秒・`generateVoiceover.ts` 60秒
   - `src/lib/exactCopy/extract.ts` 240秒(型づくり)
3. **通信の待ち時間**: Node の通信の部品は、答えの頭が300秒来ないと切る既定がある。15分待てるようにする。上の「fetch failed」がこれだったかは確かめていない。
4. **断られた時**: 503・429 の時に間を伸ばして頼み直し、何回かだめなら標準の枠で頼み直す(その分は標準の値段)。
5. **同時に頼む数**: 今は pro 6件・flash 24件まで同時に頼む。1件が数分かかると、ほかの呼び出しが列で待つ。工程の中の呼び出しは前の答えを待ってから次を頼む所が多い。
6. **生成の道具**: 1つの工程が40分で終わらないと止める決まりがある(`scripts/regenerate-steps.ts`)。

## 時間の見込み(測っていない。数字の元だけ)

- 今は1本10〜12分で、Gemini を約190〜220回呼ぶ(12/24 このワード・NG習慣)。
- Flex の1回が78〜168秒(短い問いの2回分)だとすると、前の答えを待つ呼び出しが続く所で、1本が数時間になりうる。実際の時間は、作って測らないと分からない。

## 費用の見込み

- Flex にできるのは pro と flash の文字の答えだけ(絵は対象外)。12/24 夜の3本(このワード・NG習慣・住宅、`docs/gemini-cost-breakdown-2026-12-24.md`)では、Gemini 代 475.9円のうち絵が 20.4円、pro と flash が 455.5円。pro と flash を全部 Flex にした時の計算: 455.5円 → 227.8円(3本合計で −227.8円)。
- 失敗して標準で頼み直した分は標準の値段になる。

## 判断待ち

- 上の「変える所」を入れて、比べ(5本→20本、上限3万円)を進めるか。
- 進める場合、1本が数時間かかる事を受け入れるか(5本の比べで、Flex の側だけで十数時間かかる場合がある)。
