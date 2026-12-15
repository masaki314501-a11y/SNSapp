/**
 * 工程ごとの指示文のページ(public/docs/edit-steps-summary.html・edit-steps-full.html)を作り直す。
 * AIへ実際に送る文を、本物の関数を動かして写し取る(Geminiは呼ばない。送る直前で止める)。指示文を変えたら、これを動かし直す。
 * 使い方: node_modules/.bin/vite-node --config vitest.config.ts scripts/build-prompt-pages.ts
 * 字幕や動画の長さなどは見本の値。実際には、その動画の字幕・秒数が入る(ページの「見本」の印)。
 */
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// 本物の鍵は使わない。通信は全部ここで受け止め、外へは1回も出さない(Geminiは呼ばない)
process.env.GEMINI_API_KEY = "dummy-for-prompt-capture";
// 使った量の記録(sns-gemini-usage.jsonl)に偽の答えを残さないよう、記録の置き場を一時フォルダーにする(テストの時と同じ)
process.env.VITEST = "true";

type Shown = { kind: "text"; text: string } | { kind: "media"; label: string };
type Call = { model: string; parts: Shown[] };
let calls: Call[] = [];

const mediaLabel = (part: Record<string, unknown>): string | null => {
  const file = (part.fileData ?? part.file_data) as { mimeType?: string; mime_type?: string } | undefined;
  if (file) return (file.mimeType ?? file.mime_type ?? "").startsWith("video") ? "動画ファイル" : "ファイル";
  const inline = (part.inlineData ?? part.inline_data) as { mimeType?: string; mime_type?: string } | undefined;
  if (inline) return (inline.mimeType ?? inline.mime_type ?? "").startsWith("audio") ? "音" : "絵";
  return null;
};

const NO_SCHEMA_ANSWER = "(ここに、見た目の手本から読み取ったメモが入ります)";
const FAKE_FILE = { name: "files/sample", uri: "https://generativelanguage.googleapis.com/v1beta/files/sample", state: "ACTIVE", mimeType: "video/mp4", sizeBytes: "4" };
const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) } });
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (/(capture\.invalid|googleapis\.com)\/chunk/.test(url)) return json({ file: FAKE_FILE }, { headers: { "x-goog-upload-status": "final" } });
  if (/googleapis\.com\/upload/.test(url)) return json({}, { headers: { "x-goog-upload-url": "https://capture.invalid/chunk" } });
  if (/\/files\/sample/.test(url)) return json(FAKE_FILE);
  const model = url.match(/models\/([^:]+):generateContent/)?.[1];
  if (model) {
    const body = JSON.parse(String(init?.body ?? "{}")) as { contents: { parts: Record<string, unknown>[] }[]; generationConfig?: { responseSchema?: unknown; responseJsonSchema?: unknown } };
    const parts: Shown[] = [];
    for (const part of body.contents.flatMap((content) => content.parts)) {
      const label = mediaLabel(part);
      if (label) parts.push({ kind: "media", label });
      else if (typeof part.text === "string") parts.push({ kind: "text", text: part.text });
    }
    calls.push({ model, parts });
    if (!body.generationConfig?.responseSchema && !body.generationConfig?.responseJsonSchema)
      return json({ candidates: [{ content: { role: "model", parts: [{ text: NO_SCHEMA_ANSWER }] }, finishReason: "STOP" }] });
    return json({ error: { code: 400, message: "captured", status: "INVALID_ARGUMENT" } }, { status: 400 });
  }
  throw new Error(`写し取り中に、外への通信をしようとしました: ${url}`);
}) as typeof fetch;

const ai = await import("@/lib/editSteps/ai");
const { SPEECH_CAPTION_PROMPT } = await import("@/lib/editSteps/speechCaptions");
const { pickEmphasisSfx } = await import("@/lib/editSteps/sfxPlan");
const { TEXT_STYLE_CHOICES } = await import("@/lib/editSteps/textStyleCatalog");
const { RGB_RULE } = await import("@/lib/exactCopy/palette");
const extract = await import("@/lib/exactCopy/extract");
const { TEXTS_PROMPT } = await import("@/lib/exactCopy/reproTest");
const { EDIT_STEPS } = await import("@/lib/editSteps/steps");

/** 関数を動かして、送った文を写し取る。 */
const capture = async (run: () => Promise<unknown>): Promise<Call[]> => {
  calls = [];
  await run().catch((error) => process.env.DEBUG_CAPTURE && console.warn("capture:", error));
  return calls;
};
/** 関数を通さずに組み立てている所(型作りなど)は、送る順に並べて書く。 */
const direct = (model: string, parts: Shown[]): Call[] => [{ model, parts }];
const text = (value: string): Shown => ({ kind: "text", text: value });
const media = (label: string): Shown => ({ kind: "media", label });

const STEP = process.env.GEMINI_STEP_MODEL || "gemini-pro-latest";
// 動画を送る処理がファイルの大きさを読むので、中身の無い小さなファイルを置いておく(送る先は上で受け止める)
const sampleDir = await mkdtemp(path.join(os.tmpdir(), "prompt-pages-"));
await writeFile(path.join(sampleDir, "cut.mp4"), "test");
await writeFile(path.join(sampleDir, "reference.mp4"), "test");
const VIDEO = { absolutePath: path.join(sampleDir, "cut.mp4"), mimeType: "video/mp4" };
const REFERENCE = { absolutePath: path.join(sampleDir, "reference.mp4"), mimeType: "video/mp4", kind: "video" as const };
const CAPTIONS = ["今日は春に食べたい", "おすすめのパンを3つ紹介します", "1つ目はメロンパン", "外はサクサクで中はふわふわ", "2つ目はクロワッサン", "最後は塩パンです", "ぜひ試してみてください"];
const TIMES = [1.0, 4.5, 8.0, 11.5, 15.0];

type Section = { id: string; title: string; when: string; calls: Call[] };

const sections: { step: string; title: string; intro: string; items: Section[] }[] = [
  {
    step: "型",
    title: "見た目の手本から型を作る(工程2を始める前に1回)",
    intro: "手本の動画から、字幕・タイトル・枠などの見た目と位置を読み取り、型として保存します。同じ手本なら、保存した型を使い回します。",
    items: [
      {
        id: "t1",
        title: "型を読み取る(全体)",
        when: "手本の動画と、何枚かの場面の絵を見せる",
        calls: direct(STEP, [text(RGB_RULE), text("【見た目の手本1(動画)】"), media("動画ファイル"), ...TIMES.flatMap((t) => [text(`【${t.toFixed(1)}秒の場面】`), media("絵")]), text(extract.TEMPLATE_EXTRACT_PROMPT(TIMES))]),
      },
      {
        id: "t2",
        title: "字幕を数える",
        when: "場面の絵を何枚かずつ見せる",
        calls: direct(STEP, [text(RGB_RULE), media("絵(何枚か)"), text(extract.CAPTION_SURVEY_PROMPT(TIMES))]),
      },
      {
        id: "t3",
        title: "文字を拡大して見直す",
        when: "字幕・タイトルなどの所を切り抜いた絵を見せる",
        calls: direct(STEP, [text(RGB_RULE), media("切り抜いた絵(何枚か)"), text(extract.LOOK_CHECK_PROMPT([{ id: "caption", what: "ふつうの字幕" }, { id: "title", what: "左上のタイトル" }]))]),
      },
      {
        id: "t4",
        title: "冒頭の大きなタイトルを確かめる",
        when: "冒頭の場面の絵を見せる",
        calls: direct(STEP, [text(RGB_RULE), media("絵(何枚か)"), text(extract.INTRO_CHECK_PROMPT([0.3, 0.8, 1.5], { xPercent: 50, yPercent: 40 }))]),
      },
      {
        id: "t5",
        title: "最後の一言を確かめる",
        when: "終わりの場面の絵を見せる",
        calls: direct(STEP, [text(RGB_RULE), media("絵(何枚か)"), text(extract.CTA_CHECK_PROMPT([20.0, 21.5, 23.0]))]),
      },
      {
        id: "t6",
        title: "手本の再現テスト: 手本の文言を読み取る",
        when: "型どおりに描いた物と手本を見比べる前に、手本の場面の文字を書き出してもらう",
        calls: direct(STEP, [...TIMES.flatMap((t) => [text(`【${t.toFixed(1)}秒】`), media("絵")]), text(TEXTS_PROMPT(TIMES))]),
      },
    ],
  },
  {
    step: "2",
    title: EDIT_STEPS[1].title,
    intro: "",
    items: [
      {
        id: "s2a",
        title: "顔の位置を読む",
        when: "今回の動画と手本の動画のそれぞれで、目盛り付きの場面5枚を見せる(3回測った真ん中の値を使う)",
        calls: await capture(() => ai.detectFaceOnStills(TIMES.map((seconds) => ({ seconds, png: Buffer.from("x") })))),
      },
      {
        id: "s2b",
        title: "顔の位置を読む(予備)",
        when: "上で読めなかった時だけ、動画をそのまま見せる",
        calls: await capture(() => ai.detectFace(VIDEO)),
      },
    ],
  },
  {
    step: "3",
    title: EDIT_STEPS[2].title,
    intro: "",
    items: [
      {
        id: "s3",
        title: "タイトルと枠の文言・数を決める",
        when: "手本の動画と、そこから読み取ったメモ、今回の動画を見せる。見た目と位置は型どおりなので、文言と数を決めてもらう",
        calls: await capture(() =>
          ai.decideObjects({ ...VIDEO, references: [REFERENCE], figureViewBoxHeight: 600, withExamples: false, template: { titleLines: 2, kind: "ranking", wording: "(手本のタイトルの言い回しの形)", hasCta: true, titleParts: [[], []] } })
        ),
      },
    ],
  },
  {
    step: "5",
    title: EDIT_STEPS[4].title,
    intro: "",
    items: [
      {
        id: "s5a",
        title: "話している言葉を書き起こす",
        when: "声を息継ぎで短いかたまりに分け、かたまりごとの音を見せる(何個かずつ)",
        calls: direct(STEP, [text("【音1(2.1秒)】"), media("音"), text("【音2(1.8秒)】"), media("音"), text("【音3(2.4秒)】"), media("音"), text(SPEECH_CAPTION_PROMPT([2.1, 1.8, 2.4], 14))]),
      },
      {
        id: "s5b",
        title: "読み切れない字幕を短くする",
        when: "話すのが速くて読み切れない字幕がある時だけ",
        calls: await capture(() => ai.shortenCaptions([{ text: "外はサクサクで中はふわふわなんですよ", maxChars: 12 }])),
      },
      {
        id: "s5c",
        title: "話す人を見分ける",
        when: "今回の動画と字幕の一覧を見せる。答えから、話す人ごとの字の色を決める",
        calls: await capture(() => ai.identifySpeakers({ ...VIDEO, lines: CAPTIONS.map((caption, index) => ({ index, start: index * 2.5, end: index * 2.5 + 2.3, text: caption })) })),
      },
    ],
  },
  {
    step: "6",
    title: EDIT_STEPS[5].title,
    intro: "",
    items: [
      {
        id: "s6a",
        title: "強調する字幕と、その文字スタイルを決める",
        when: "字幕の一覧と、工程3で置いた物を伝える(手本は見せない)",
        calls: await capture(() =>
          ai.pickEmphasis({ ...VIDEO, captions: CAPTIONS, objectColors: [], objects: { kind: "frames", layout: "ranking", frameCount: 3 }, references: [], emphasisShare: null, withExamples: false, textStyles: TEXT_STYLE_CHOICES, plateCaptions: false })
        ),
      },
      {
        id: "s6b",
        title: "枠・カードに入れる絵を選ぶ",
        when: "枠に入れた項目があり、画像の棚に絵がある時",
        calls: await capture(() => ai.pickLibraryImages(["メロンパン", "クロワッサン", "塩パン"], [{ name: "パン", description: "パンの写真" }, { name: "コーヒー", description: "コーヒーの写真" }])),
      },
    ],
  },
  {
    step: "7",
    title: EDIT_STEPS[6].title,
    intro: "",
    items: [
      {
        id: "s7",
        title: "強調した字幕の効果音を選ぶ",
        when: "強調した字幕と、見出し・枠などの出来事の一覧を伝える",
        calls: await capture(() =>
          pickEmphasisSfx([
            { seconds: 1.0, kind: "見出し", text: "春に食べたいパン", segmentIndex: 0 },
            { seconds: 5.2, kind: "強調", text: "メロンパン", segmentIndex: 2 },
            { seconds: 7.6, kind: "強調", text: "外はサクサクで中はふわふわ", segmentIndex: 3 },
            { seconds: 15.0, kind: "締め", text: "ぜひ試してみてください", segmentIndex: 6 },
          ])
        ),
      },
    ],
  },
  {
    step: "8",
    title: EDIT_STEPS[7].title,
    intro: "",
    items: [
      {
        id: "s8",
        title: "外す場面を選ぶ",
        when: "長さの上限を入れて、それを超えた時だけ",
        calls: await capture(() => ai.pickRemovals({ ...VIDEO, captions: CAPTIONS.map((caption) => ({ text: caption, seconds: 2.5 })), totalSeconds: 17.5, targetSeconds: 15 })),
      },
    ],
  },
  {
    step: "10",
    title: EDIT_STEPS[9].title,
    intro: "",
    items: [
      {
        id: "s10",
        title: "誤字・脱字を探す",
        when: "今回の動画と、字幕・タイトル・枠の文字を見せる",
        calls: await capture(() => ai.proofreadTexts({ ...VIDEO, texts: [...CAPTIONS.map((caption) => ({ kind: "字幕" as const, text: caption })), { kind: "タイトル・枠の文字" as const, text: "春に食べたいパン3選" }] })),
      },
    ],
  },
];

for (const section of sections) for (const item of section.items) if (item.calls.length === 0) throw new Error(`写し取れませんでした: ${item.title}`);

const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const STYLE = `
:root { color-scheme: light dark; --fg:#111; --muted:#666; --line:#e2e2e2; --bg:#fff; --soft:#f5f5f5; --accent:#d9452b; }
@media (prefers-color-scheme: dark) { :root { --fg:#f2f2f2; --muted:#a0a0a0; --line:#333; --bg:#000; --soft:#161616; --accent:#ff5a3c; } }
@page { size: A4; margin: 14mm 13mm; }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--fg); font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP",sans-serif; font-size:15px; line-height:1.7; }
main { max-width:860px; margin:0 auto; padding:16px 16px 48px; }
a { color:var(--accent); text-decoration:none; }
nav.top { display:flex; flex-wrap:wrap; gap:6px 16px; font-size:14px; padding:4px 0 12px; }
nav.top a { min-height:44px; display:inline-flex; align-items:center; }
h1 { font-size:24px; margin:4px 0 8px; }
h2 { font-size:19px; margin:32px 0 8px; padding-top:8px; border-top:2px solid var(--accent); }
h3 { font-size:16px; margin:20px 0 4px; }
p { margin:6px 0; }
.muted { color:var(--muted); font-size:14px; }
.tag { display:inline-block; font-size:12px; font-weight:700; padding:0 8px; border-radius:10px; margin-left:6px; vertical-align:2px; }
.ai { background:var(--accent); color:#fff; }
.mc { background:var(--soft); color:var(--muted); border:1px solid var(--line); }
table { width:100%; border-collapse:collapse; margin:8px 0; }
th, td { text-align:left; vertical-align:top; padding:8px 6px; border-bottom:1px solid var(--line); }
th { font-size:13px; color:var(--muted); }
td.n { width:2.5em; font-weight:800; color:var(--accent); }
pre { white-space:pre-wrap; word-break:break-word; background:var(--soft); border:1px solid var(--line); border-radius:12px; padding:12px; font-size:13px; line-height:1.65; margin:6px 0; font-family:ui-monospace,"SF Mono",Menlo,monospace; }
.media { display:inline-block; margin:4px 0; padding:2px 10px; border-radius:10px; border:1px dashed var(--muted); color:var(--muted); font-size:13px; }
ul { margin:6px 0; padding-left:1.3em; }
@media print { nav.top { display:none; } pre { break-inside:auto; } h2, h3 { break-after:avoid; } }
`;

const page = (title: string, body: string) => `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${title}</title>
<style>${STYLE}</style></head>
<body><main>
<nav class="top"><a href="/">← アプリのトップへ</a><a href="/docs/manual/index.html">使い方マニュアル</a><a href="/docs/edit-steps-summary.html">要点</a><a href="/docs/edit-steps-full.html">全文</a></nav>
${body}
</main></body></html>
`;

const callsOfStep = (step: string) => sections.find((section) => section.step === step)?.items ?? [];

/** 要点(工程ごとに、何をするか・AIに何を頼むか)。指示文の中身は全文のページ。 */
const POINTS: Record<number, string[]> = {
  1: ["入れた動画(人がカット済みの物)を、そのまま1本並べる。"],
  2: [
    "今回の動画と手本の動画の両方で、AIに顔の位置と大きさを読んでもらい、手本の人物と同じ位置・大きさに映るよう拡大する。",
    "顔の読み取りは1回ごとに揺れるので、3回測った真ん中の値を動画ごとに保存し、次からも同じ値を使う。",
  ],
  3: [
    "タイトルと枠・カードの見た目と位置は、手本の型どおり(AIに決めさせない)。",
    "AIには、手本の動画を見せ、タイトルの行数・言い回しの形・動画の型(ランキング・比べる・なし)を伝えて、文言と枠の数、図の中身を決めてもらう。",
    "タイトルを入れてあれば、文言はそれを使う。",
  ],
  4: ["字幕の位置と大きさを、手本の型どおりに、動画全体で固定する。"],
  5: [
    "声を息継ぎで短いかたまりに分け、かたまりごとの音をAIが書き起こす(秒数は音から測る)。うまくいかない時だけ、動画まるごとで書き起こす。",
    "1つの字幕は、型の字幕の幅で2行に入る量まで。話すのが速くて読み切れない字幕は、AIが意味を変えずに短くする。",
    "冒頭に大きなタイトルを出す型では、その間の字幕は出さない。",
    "ふつうの字幕の色は話す人ごと(女性はピンクかオレンジ、男性は緑か水色、カメラマン・司会進行は黒い字。縁は白)。話す人はAIが声と画面の人物から見分ける。手本の字幕が板の上の字の時だけ、板ごと手本のまま。",
  ],
  6: [
    "AIが字幕の一覧から強調する字幕を選び、ツールの文字スタイルから言葉の意味に合う物を選ぶ(「よく使う」の物を優先)。手本は見せない。",
    "カメラマン・司会進行の字幕は強調しない(黒い字+白い縁のまま)。ネガティブ/ポジティブの振り分けは、演者の字幕だけに使う。",
    "字幕ごとにネガティブかポジティブかもAIが決める。ネガティブ(悪い結果・痛み・悪化・怖さ・不安・デメリット・放置すると悪くなる話)は56〜61番、ポジティブ(それ以外の全部)は残りの98個から選ぶ。違う側を選んだ時は、その側の文字スタイルに替える。",
    "枠・カード・図に入れる項目、比べるカードの丸もここで決める。枠に入れる絵は、画像の棚からAIが選ぶ。",
  ],
  7: [
    "見出し・項目・写真・印・締めの音は、決めた分類から付ける(手本の動画から切り出した音がある所は手本の音)。",
    "強調した字幕の音は、工程6で決めた側で分類が決まる。ネガティブの字幕には「ネガティブ」、ポジティブの字幕には「ポジティブ」の分類の音。どの字幕に鳴らすかと、分類の中のどの音かはAIが選ぶ。",
    "寄りは、手本の寄り方を測って合わせる。",
  ],
  8: ["長さの上限を入れた時だけ、超えた分をAIが前置きや繰り返しの場面から外す。空なら何もしない。"],
  9: ["選んだ曲を、話し声より小さな音量で頭から入れ、最後に音量を下げて終わらせる。"],
  10: ["チェック項目を確かめる。光の補正は明るさを測って機械で行い、誤字・脱字はAIが音声と見比べて探す。"],
};

const stepKey = (step: number) => String(step);

const summaryBody = `
<h1>工程ごとの編集 要点</h1>
<p class="muted">工程1〜10の中身と、AIに何を頼むかの要点です。AIへ送る文の全文は<a href="/docs/edit-steps-full.html">全文のページ</a>にあります。<span class="tag ai">AI</span>はGeminiに頼む工程、<span class="tag mc">機械</span>は決まった計算だけの工程です。</p>
<p class="muted">見た目の手本(動画)は必須です。工程1〜7は続けて自動で進み、工程8〜10は画面で確かめながら進めます。</p>
<h2>工程を始める前: 手本から型を作る</h2>
<ul>
<li>工程1〜7を始める前に済ませる。保存した型があるか確かめ、あれば読み直す。型の作り方が変わっていたら測り直し、無ければ手本の動画から新しく測る(字幕・タイトル・枠・冒頭のタイトル・最後の一言の見た目と位置)。</li>
<li>型を作った後、型どおりに描いた物と手本を見比べる「再現テスト」を通す。合わなければ止まる。</li>
<li>AIに頼むこと: ${callsOfStep("型").map((item) => `<a href="/docs/edit-steps-full.html#${item.id}">${esc(item.title)}</a>`).join("・")}</li>
</ul>
<h2>工程1〜10</h2>
<table>
<thead><tr><th></th><th>工程</th><th>行うこと</th></tr></thead>
<tbody>
${EDIT_STEPS.map((step) => {
  const items = callsOfStep(stepKey(step.step));
  return `<tr id="step-${step.step}"><td class="n">${step.step}</td><td><b>${esc(step.title)}</b><br><span class="tag ${step.usesAi ? "ai" : "mc"}">${step.usesAi ? "AI" : "機械"}</span>${step.auto ? `<span class="tag mc">自動</span>` : ""}</td><td><ul>${(POINTS[step.step] ?? [esc(step.detail)]).map((point) => `<li>${esc(point)}</li>`).join("")}${
    items.length > 0 ? `<li>AIに頼むこと: ${items.map((item) => `<a href="/docs/edit-steps-full.html#${item.id}">${esc(item.title)}</a>`).join("・")}</li>` : ""
  }</ul></td></tr>`;
}).join("\n")}
</tbody></table>
<h2>どのAIへの頼み方にも共通の決まり</h2>
<ul>
<li>答えはJSONの形で返してもらい、形が違えば1回だけ聞き直す。混んでいる時は少し待って頼み直す。</li>
<li>使うAIは、顔の位置だけ速い物(flash)、ほかは ${esc(STEP)}。</li>
<li>色を答える所では、次の決まりを先に渡す: ${esc(RGB_RULE)}</li>
</ul>
`;

const renderCall = (call: Call, index: number, total: number) => `
${total > 1 ? `<p class="muted"><b>頼み方 ${index + 1}${call.parts.some((part) => part.kind === "text" && part.text === ai.REFERENCE_GUIDE_PROMPT) ? ": 手本から工程ごとのメモを読み取る(同じ手本なら1回だけ。答えは文のまま、次の頼み方に入れる)" : ""}</b></p>` : ""}<p class="muted">使うAI: ${esc(call.model)}</p>
${call.parts.map((part) => (part.kind === "media" ? `<div><span class="media">${esc(part.label)}を見せる</span></div>` : `<pre>${esc(part.text)}</pre>`)).join("\n")}`;

const fullBody = `
<h1>AIへの指示文の全文</h1>
<p class="muted">工程ごとに、AIへ送る物を送る順に並べています。文は、本物の処理を動かして送る直前に写し取った物です。灰色の点線の札は、文のほかに見せる物(動画・絵・音)です。字幕の文言・秒数・数は見本の値で、実際にはその動画の物が入ります。</p>
<h2>目次</h2>
<ul>
${sections.map((section) => `<li>${section.step === "型" ? "" : `工程${section.step} `}${esc(section.title)}: ${section.items.map((item) => `<a href="#${item.id}">${esc(item.title)}</a>`).join("・")}</li>`).join("\n")}
</ul>
${sections
  .map(
    (section) => `
<h2>${section.step === "型" ? "" : `工程${section.step} `}${esc(section.title)}</h2>
${section.intro ? `<p>${esc(section.intro)}</p>` : ""}
${section.items
  .map(
    (item) => `<h3 id="${item.id}">${esc(item.title)}</h3>
<p class="muted">${esc(item.when)}</p>
${item.calls.map((call, index) => renderCall(call, index, item.calls.length)).join("\n")}`
  )
  .join("\n")}`
  )
  .join("\n")}
<h2>AIを使わない工程</h2>
<p>工程1・4・9はAIを使いません。中身は<a href="/docs/edit-steps-summary.html">要点のページ</a>と、使い方マニュアルの各工程のページにあります。</p>
`;

const out = path.join(process.cwd(), "public", "docs");
await writeFile(path.join(out, "edit-steps-summary.html"), page("工程ごとの編集 要点", summaryBody));
await writeFile(path.join(out, "edit-steps-full.html"), page("AIへの指示文の全文", fullBody));
console.log(sections.map((section) => `${section.step}: ${section.items.map((item) => `${item.title}(${item.calls.length})`).join(" / ")}`).join("\n"));
process.exit(0);
