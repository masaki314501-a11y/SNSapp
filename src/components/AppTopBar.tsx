import Link from "next/link";
import { BackIcon, HomeIcon } from "./icons";

/** 作る流れ(2026-12-15 内藤さんがOKした画面案。画面は 入れる・作る・確かめて書き出す の3つ)。進み具合は番号ではなく言葉で出す。 */
export const FLOW_PHASES = ["入れる", "作る", "確かめて書き出す"] as const;
export type Phase = (typeof FLOW_PHASES)[number];

type AppTopBarProps = {
  backHref: string;
  backLabel?: string;
  title: string;
  /** 作る流れの中の画面だけ渡す。流れ(入れる → 作る → 確かめて書き出す)の今の所。 */
  phase?: Phase;
  /** 右側に並べるボタン類。 */
  actions?: React.ReactNode;
  /**
   * 戻る前に処理が要る画面(編集中の内容を保存してから離れる等)で渡す。
   * 渡した場合はリンクではなくボタンになり、移動はこの関数の中で行う。
   */
  onBack?: () => void;
  /** 戻り先がトップの時は "home"(前の手順へ戻るのではないことが分かるよう、家のアイコンにする)。 */
  backIcon?: "back" | "home";
  /** 渡すと、戻る(前の手順へ)の横に「トップへ戻る」(家のアイコン)を出す。 */
  onHome?: () => void;
  className?: string;
};

/**
 * 全画面共通の上部バー。以前は画面ごとに大きな見出し+説明文を置いていたが、スマホでは
 * それだけで画面の上1/4を使っていたため、戻る・画面名・操作を1行にまとめる。
 */
export const AppTopBar: React.FC<AppTopBarProps> = ({
  backHref,
  backLabel = "戻る",
  title,
  phase,
  actions,
  onBack,
  backIcon = "back",
  onHome,
  className,
}) => {
  const Icon = backIcon === "home" ? HomeIcon : BackIcon;
  return (
    <header className={`app-topbar${className ? ` ${className}` : ""}`}>
      <div className="app-topbar-row">
        {onBack ? (
          <button type="button" onClick={onBack} aria-label={backLabel} title={backLabel} className="app-topbar-back">
            <Icon size={22} />
          </button>
        ) : (
          <Link href={backHref} aria-label={backLabel} title={backLabel} className="app-topbar-back">
            <Icon size={22} />
          </Link>
        )}
        {onHome ? (
          <button type="button" onClick={onHome} aria-label="トップへ戻る" title="トップへ戻る" className="app-topbar-back">
            <HomeIcon size={21} />
          </button>
        ) : null}
        <div className="app-topbar-title">
          {phase ? (
            <ol className="app-topbar-flow" aria-label="流れ">
              {FLOW_PHASES.map((item) => (
                <li key={item} className={item === phase ? "now" : undefined} aria-current={item === phase ? "step" : undefined}>
                  {item}
                </li>
              ))}
            </ol>
          ) : null}
          <h1>{title}</h1>
        </div>
        {actions ? <div className="app-topbar-actions">{actions}</div> : null}
      </div>
    </header>
  );
};
