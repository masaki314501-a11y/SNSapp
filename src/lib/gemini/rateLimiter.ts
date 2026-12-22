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

const lanes = {
  text: createLane(TEXT_MIN_INTERVAL_MS, TEXT_CONCURRENCY),
  tts: createLane(TTS_MIN_INTERVAL_MS, 1),
};

export const runWithGeminiRateLimit = <T>(
  fn: () => Promise<T>,
  lane: GeminiRateLimitLane = "text"
): Promise<T> => lanes[lane](fn);
