/**
 * 工程ごとに編集の工程の一覧。画面(StepsScreen.tsx・"use client")と、工程のページ(サーバーで描く)の両方から読むので、
 * 画面のファイルとは分けて置く("use client"のファイルの値は、サーバー側からは読めないため)。
 */
/** 編集マニュアルの工程(番号・名前・中身)。AIを使う工程には印を付ける(料金と待ち時間がかかる)。 */
/**
 * 2026-12-04 MASAKIさんとの打ち合わせ: 素材は人がカット済みの物を入れる前提なので、話し始める前の削除・言い間違い・無音・つなぎ(元の工程2〜5)を外した。
 * 字幕の位置(元の7)とタイトル・枠(元の8)の順を入れ替え、番号を振り直した。kind は処理の中の元の番号(edit-step の処理はこの番号で分ける)。
 */
export const EDIT_STEPS: { step: number; kind: number; title: string; detail: string; usesAi: boolean }[] = [
  { step: 1, kind: 1, title: "使う範囲を並べる", detail: "使う範囲を選ぶ画面で残した部分を、順に並べます(素材は人がカット済みの物を入れます)", usesAi: false },
  { step: 2, kind: 6, title: "映像を拡大して、人の位置を整える", detail: "AIが顔の位置を調べ、顔が中央より少し高めに来るよう拡大します", usesAi: true },
  { step: 3, kind: 8, title: "左上のタイトルと、ランキングの枠を作る", detail: "左上のタイトルと、動画の型に合わせて画面に置く物をAIが決めて作ります(ランキングなら枠、2つを比べる動画なら下にカード2枚、割合・採点などは中身に合った図。手本も見せます)", usesAi: true },
  { step: 4, kind: 7, title: "字幕の位置を決める", detail: "手本の型があれば型どおり、無ければ話す人の顎より少し下に、顔と重ならないよう固定します", usesAi: false },
  { step: 5, kind: 9, title: "字幕を入れる", detail: "話している言葉をAIが書き起こして入れます。ふつうの字幕の見た目(色・書体・縁・大きさ)は、手本の型どおりにします(位置は工程4で固定)", usesAi: true },
  { step: 6, kind: 10, title: "大事な言葉を、目立つ字幕に変える", detail: "AIが強調したい言葉を選び、ツールのテロップスタイルの中から言葉に合う物を選んで強調します(手本は見せません)。枠・カード・図には、話に合わせて中身を入れていきます", usesAi: true },
  { step: 7, kind: 11, title: "効果音と、少しの寄りを付ける", detail: "見出し・次の項目・写真・枠・印・締めなど画面の出来事に効果音を付け、強調した字幕にはAIが音を選んで使い分けます。強調した字幕には少しの寄りも付けます", usesAi: true },
  { step: 8, kind: 12, title: "決めた長さに収める(長い時だけ)", detail: "長さの上限を入れた時だけ、超えた分をAIが前置きや繰り返しの場面から外します(空なら動画の長さのまま)", usesAi: true },
  { step: 9, kind: 13, title: "BGMを入れる(なくてもよい)", detail: "選んだ曲を、話し声より小さな音量で頭から入れ、最後に音量を下げて終わらせます", usesAi: false },
  { step: 10, kind: 14, title: "チェック項目を確かめる", detail: "出す前に確かめる項目(チェック項目)を確かめます。光の補正は明るさを測って自動で行い、誤字・脱字はAIが音声と見比べます", usesAi: true },
];

/** 工程の番号から、処理の中の元の番号(kind)。 */
export const kindOfStep = (step: number): number => EDIT_STEPS.find((item) => item.step === step)?.kind ?? step;

/** 処理の中の元の番号(kind)から、今の工程の番号。 */
export const stepOfKind = (kind: number): number => EDIT_STEPS.find((item) => item.kind === kind)?.step ?? kind;
