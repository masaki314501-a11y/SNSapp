/**
 * 工程が止まった時に、画面に「どの工程で・何が原因で止まったか・どうすればよいか」を、専門用語なしで出すための言い換え
 * (2026-12-15 内藤さん「本番で工程2〜7が自動で動いている時にエラーが出ると、画面では何が起きたか分からない」)。
 * サーバー(工程の処理)と画面の両方から使うので、node の物は読み込まない。
 * 元の誤りの文(英語など)は detail に短く残し、画面では「調べる人向けの記録」として閉じて出す。
 */
export type StepErrorInfo = {
  /** 何が原因で止まったか(専門用語なし)。 */
  cause: string;
  /** どうすればよいか。 */
  advice: string;
  /** 調べる人向けの、元の誤りの文(短く)。 */
  detail?: string;
};

const JAPANESE = /[぀-ヿ一-鿿]/;
const AGAIN = "少し時間をおいて、同じ工程からもう一度お試しください";
const REPORT = "何度やっても止まる時は、下の「調べる人向けの記録」を開発の担当に送ってください";

const rawOf = (error: unknown): string => {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return `${typeof code === "string" ? `${code} ` : ""}${error.message}`.trim();
  }
  return typeof error === "string" ? error : "";
};

const RULES: { pattern: RegExp; cause: string; advice: string }[] = [
  {
    pattern: /ENOSPC|no space left/i,
    cause: "サーバーの保存できる場所がいっぱいになりました",
    advice: `${AGAIN}。${REPORT}`,
  },
  {
    pattern: /ENOMEM|heap out of memory|allocation failed|Array buffer allocation|out of memory/i,
    cause: "サーバーの力(メモリ)が足りなくなりました。動画が長い・大きいと起きやすくなります",
    advice: `${AGAIN}。続く時は、短い動画で試すか、${REPORT.replace("何度やっても止まる時は、", "")}`,
  },
  {
    pattern: /ENOENT|no such file|not found.*(mp4|mov|file)/i,
    cause: "使う動画のファイルが、サーバーに見つかりませんでした。しばらく使わないとサーバーが眠り、入れた動画が消えることがあります",
    advice: "最初の画面から、カット動画と手本動画を入れ直して、4の画面でもう一度「作る」を押してください",
  },
  {
    pattern: /ffmpeg|ffprobe|spawn|Invalid data found|moov atom/i,
    cause: "動画の音や映像を読み取る所で失敗しました。動画のファイルが壊れているか、読めない形式の可能性があります",
    advice: "スマホで撮った普通の動画(mp4・mov)を入れ直して、もう一度お試しください",
  },
  {
    pattern: /429|RESOURCE_EXHAUSTED|quota|rate limit/i,
    cause: "AIが混んでいるか、AIを使える回数の上限に達しました",
    advice: `${AGAIN}(数分〜1時間ほど待つと動くことが多いです)`,
  },
  {
    pattern: /API key|API_KEY|PERMISSION_DENIED|UNAUTHENTICATED|\b401\b|\b403\b/i,
    cause: "AIを使うための設定(鍵)が正しくありません",
    advice: "アプリの設定を直す必要があります。開発の担当に知らせてください",
  },
  {
    pattern: /SAFETY|blocked|PROHIBITED_CONTENT|RECITATION/i,
    cause: "AIが、動画の内容を読み取るのを断りました",
    advice: `${AGAIN}。${REPORT}`,
  },
  {
    pattern: /\b50[0-4]\b|INTERNAL|UNAVAILABLE|overloaded|DEADLINE_EXCEEDED/i,
    cause: "AIの側で一時的な不具合が起きました",
    advice: AGAIN,
  },
  {
    pattern: /timeout|timed out|aborted/i,
    cause: "時間がかかりすぎたので、途中で止めました",
    advice: AGAIN,
  },
  {
    pattern: /fetch failed|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket|network/i,
    cause: "サーバーからAIへの通信が途切れました",
    advice: AGAIN,
  },
];

/** 工程の処理で起きた誤りを、原因とどうすればよいかに言い換える(サーバーで使う)。 */
export const explainStepError = (error: unknown): StepErrorInfo => {
  const raw = rawOf(error);
  const detail = raw ? raw.slice(0, 300) : undefined;
  // 日本語の文は、原因の説明として作った物なのでそのまま出す(AIの誤りも、すでに日本語に言い換えてある)
  // (文の中に「〜ください」と、どうすればよいかまで書いてある時は、重ねて書かない)
  if (raw && JAPANESE.test(raw)) return { cause: raw.replace(/[。\s]+$/, ""), advice: /ください/.test(raw) ? "" : AGAIN, detail };
  const rule = RULES.find(({ pattern }) => pattern.test(raw));
  if (rule) return { cause: rule.cause, advice: rule.advice, detail };
  return { cause: "思いがけない不具合が起きました", advice: `${AGAIN}。${REPORT}`, detail };
};

/** サーバーから、決まった形の返事が来なかった時(画面で使う)。status は返事の番号(0は通信が切れた時)。 */
export const explainHttpFailure = (status: number): StepErrorInfo => {
  if (status === 0)
    return {
      cause: "アプリのサーバーとの通信が切れました。電波が弱いか、サーバーが再起動した可能性があります",
      advice: "電波の良い所で、同じ工程からもう一度お試しください",
      detail: "通信が切れた(返事なし)",
    };
  if (status === 502 || status === 503 || status === 504)
    return {
      cause: "サーバーが途中で止まりました。サーバーの力(メモリ)が足りなくなったか、時間がかかりすぎた可能性があります",
      advice: `${AGAIN}。${REPORT}`,
      detail: `返事の番号 ${status}`,
    };
  if (status === 413) return { cause: "動画が大きすぎて、サーバーが受け取れませんでした", advice: "短い動画にして、もう一度お試しください", detail: "返事の番号 413" };
  return { cause: "サーバーから正しい返事が届きませんでした", advice: `${AGAIN}。${REPORT}`, detail: `返事の番号 ${status}` };
};

/** 画面に出す1つの文(工程の番号・名前・原因・どうすればよいか)。 */
export const stepStopMessage = (step: number, title: string | undefined, info: StepErrorInfo): string =>
  `${step > 0 ? `工程${step}` : ""}${title ? `「${title}」` : ""}で止まりました。原因: ${info.cause}。${info.advice ? `${info.advice}。` : ""}`.replace(/。。/g, "。");
