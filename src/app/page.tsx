import Link from "next/link";

/**
 * 使い方マニュアル(public/docs/manual)。Claudeを持っていない人も、アプリと同じID・パスワードで開けるよう、アプリの中に置く。
 * 別の場所にした時は .env の NEXT_PUBLIC_MANUAL_URL で差し替えられる。
 */
const MANUAL_URL = process.env.NEXT_PUBLIC_MANUAL_URL || "/docs/manual/index.html";

/**
 * 作る流れ(2026-12-15 内藤さん: 手本動画は必須・使う範囲を選ぶ画面は無し・押すだけの工程1〜7は自動)。同じ形のカードを並べず、番号付きの細い一覧にする。
 * 必須の所だけ朱色の印を付ける。
 */
const FLOW: { label: string; detail: string; required?: boolean }[] = [
  { label: "動画を選ぶ", detail: "カット済みの縦長の動画を1本。入れた動画を全部使います" },
  { label: "手本動画を入れる", detail: "まねしたい投稿の動画ファイル。手本がないと仕上がりの精度が大きく落ちるので、必ず入れます", required: true },
  { label: "工程を進める", detail: "工程1〜7はAIが続けて自動で作ります。長さ・BGM・チェックは、プレビューで確かめながら決めます" },
  { label: "手直しして書き出す", detail: "気になる所だけ直して、動画ファイルにして保存します" },
];

export default function Home() {
  return (
    <div className="home-page">
      <main className="home-main">
        <p className="home-kicker">縦型ショート動画の編集室</p>
        <h1 className="home-title font-display">
          手本の動画を見ながら、
          <br />
          1工程ずつ仕上げる。
        </h1>
        <p className="home-lead">
          撮った動画と、まねしたい投稿の動画を入れてください。AIが手本の型を読み取り、字幕・タイトル・効果音を工程の順に入れていきます。
        </p>

        <div className="home-entrances">
          <Link href="/create" className="btn-primary home-entrance-main">
            動画を作る
          </Link>
          <a href={MANUAL_URL} target="_blank" rel="noopener noreferrer" className="btn-outline home-entrance-sub">
            使い方を見る
          </a>
        </div>

        <section className="home-flow" aria-labelledby="home-flow-title">
          <h2 id="home-flow-title" className="home-flow-title">
            作る流れ
          </h2>
          <ol>
            {FLOW.map((item, index) => (
              <li key={item.label}>
                <span className="home-flow-no">{String(index + 1).padStart(2, "0")}</span>
                <span className="home-flow-text">
                  <span className="home-flow-label">
                    {item.label}
                    {item.required ? <span className="home-flow-required">必須</span> : null}
                  </span>
                  <span className="home-flow-detail">{item.detail}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>

        {/* 先方確認用: 工程ごとの編集でAIに渡す指示文とルール(public/docs。アプリと同じID・パスワードで開ける) */}
        <footer className="home-footer">
          <a href="/docs/edit-steps-summary.html" target="_blank" rel="noopener noreferrer">
            工程ごとの指示文を見る(要点・全文)
          </a>
        </footer>
      </main>
    </div>
  );
}
