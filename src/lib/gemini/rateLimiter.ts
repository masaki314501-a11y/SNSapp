// Gemini APIのレート制限はモデルごとにかかるため、テキスト系(テロップ生成・文字起こし・
// 自動編集・スタイル抽出)とTTS(AIナレーション)で別々の列に分ける。各列の中では
// サーバープロセス全体で同時に動かす数を抑え、呼び出しの間に最低間隔を空けてレート制限エラーを避ける。
// 列を分けておかないと、TTSの一括生成で詰まっている間にテキスト系の呼び出しまで待たされる。
export type GeminiRateLimitLane = "text" | "tts";

// 課金(Tier 1)に切り替えた後はテキスト系のRPM上限に大きく余裕があるため、間隔は短めでよい。
// 無料枠に戻す場合は GEMINI_MIN_INTERVAL_MS=6500 程度・GEMINI_TEXT_CONCURRENCY=1 に戻すこと
// (4秒間隔=最大15RPMでも無料枠では攻めすぎだった)。
const TEXT_MIN_INTERVAL_MS = Number(process.env.GEMINI_MIN_INTERVAL_MS) || 1_000;
// テキスト系を同時にいくつ動かすか。以前は1件ずつで、3回測って真ん中を取る所(顔の位置など)も
// 1回ずつ待っていた。聞く中身は変えずに待ち時間だけを縮めるため、3件まで同時に動かす(12/15 内藤さん「生成の速度を上げる」)
// 2026-12-22 型づくりの高速化: 型を測る1回目と2回目を同時に走らせ、それぞれ3回ずつ聞くので、6件まで同時にする(聞く中身は同じ)
const TEXT_CONCURRENCY = Math.max(1, Math.floor(Number(process.env.GEMINI_TEXT_CONCURRENCY) || 6));
// プレビュー版のTTSモデルは有料枠でもRPMが低め(1分あたり10件前後)に抑えられているため、
// 「全クリップに一括生成」のようなバーストで429を踏まないよう無料枠時代と同じ間隔・1件ずつを維持する。
const TTS_MIN_INTERVAL_MS = Number(process.env.GEMINI_TTS_MIN_INTERVAL_MS) || 6_500;

/**
 * 同時に concurrency 件まで動かす列。来た順に始め、始める間は minIntervalMs 空ける
 * (1件ずつの列は、前の呼び出しが終わってから minIntervalMs 空ける。以前と同じ)。
 * 個々の呼び出しが失敗しても列は止めない。
 */
export const createLane = (minIntervalMs: number, concurrency = 1) => {
  let running = 0;
  let lastMark = 0;
  const waiting: (() => void)[] = [];
  let gate: Promise<void> = Promise.resolve();

  const acquire = async () => {
    if (running >= concurrency) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    // 始める順番と間隔をそろえる(同時に空きができても、1件ずつ間を空けて始める)
    const turn = gate.then(async () => {
      const waitMs = lastMark + minIntervalMs - Date.now();
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
      if (concurrency > 1) lastMark = Date.now();
    });
    gate = turn;
    await turn;
  };
  const release = () => {
    if (concurrency === 1) lastMark = Date.now();
    const next = waiting.shift();
    if (next) next();
    else running--;
  };

  return async <T>(fn: () => Promise<T>): Promise<T> => {
    await acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  };
};

// 2026-12-23 生成の高速化: flash の短い呼び出し(クリップごとの顔 約40回・字幕ごとの聞き直し 約80回・枠の絵の確かめ)が、
// pro の長い呼び出し(1回 1〜2分)と同じ列で待ち、ほぼ1件ずつになっていた(12/22 17:36 の NG習慣: 顔 40回で約128秒・聞き直し 82回で約165秒)。
// flash は別の列にし、同時の数を多めにする(flash は pro よりRPMの上限が高い)。聞く中身は同じ
// 12件・0.15秒おきで、顔40回 23秒・聞き直し82回 46秒(12/23 07:55)。24件・0.1秒おきにした
const FAST_MIN_INTERVAL_MS = Number(process.env.GEMINI_FAST_MIN_INTERVAL_MS) || 100;
const FAST_CONCURRENCY = Math.max(1, Math.floor(Number(process.env.GEMINI_FAST_CONCURRENCY) || 24));

const lanes = {
  text: createLane(TEXT_MIN_INTERVAL_MS, TEXT_CONCURRENCY),
  fast: createLane(FAST_MIN_INTERVAL_MS, FAST_CONCURRENCY),
  tts: createLane(TTS_MIN_INTERVAL_MS, 1),
};

/** flash の文字の答え(絵を作る・声を作るモデルは除く)は、別の列(fast)に並べる。 */
export const isFastModel = (model: string | undefined): boolean => !!model && /flash/i.test(model) && !/image|tts|live/i.test(model);

export const runWithGeminiRateLimit = <T>(
  fn: () => Promise<T>,
  lane: GeminiRateLimitLane = "text",
  model?: string
): Promise<T> => lanes[lane === "text" && isFastModel(model) ? "fast" : lane](fn);
