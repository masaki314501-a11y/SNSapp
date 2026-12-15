"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { loadProject } from "@/lib/videoProject";
import styles from "./prototype.module.css";

type Picked = { name: string; url: string } | null;

/** 縦動画を1本入れる枠。入れたら、その動画の最初の場面と名前を出す。 */
const Slot: React.FC<{ label: string; hint: string; picked: Picked; onPick: (file: File) => void; onClear: () => void }> = ({
  label,
  hint,
  picked,
  onPick,
  onClear,
}) => {
  const [over, setOver] = useState(false);
  return (
    <div className={styles.slot}>
      <span className={styles.slotLabel}>{label}</span>
      <label
        className={`${styles.frame} ${over ? styles.over : ""} ${picked ? styles.filled : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files?.[0];
          if (file) onPick(file);
        }}
      >
        {picked ? (
          <video src={picked.url} muted playsInline preload="metadata" />
        ) : (
          <span className={styles.frameText}>
            <span className={styles.plus} aria-hidden>
              +
            </span>
            {hint}
          </span>
        )}
        <input
          type="file"
          accept="video/*"
          className={styles.hidden}
          aria-label={`${label}を選ぶ`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onPick(file);
          }}
        />
      </label>
      {picked ? (
        <span className={styles.slotFoot}>
          <span className={styles.fileName}>{picked.name}</span>
          <button type="button" className={styles.textButton} onClick={onClear}>
            入れ直す
          </button>
        </span>
      ) : null}
    </div>
  );
};

/**
 * 試作: 「入れる」画面。手本動画と作る動画の2つを入れて「作る」を押すだけ。
 * 設定・説明・工程の一覧は出さない(長さ・BGM・出す場所・タイトルは「確かめて書き出す」画面で決める)。
 */
export const PrototypeHome: React.FC = () => {
  const [reference, setReference] = useState<Picked>(null);
  const [source, setSource] = useState<Picked>(null);
  const [tried, setTried] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorageからの一度きりの読み込み
    setHasDraft(Boolean(loadProject()?.editSteps?.results[1]));
  }, []);
  const pick = (set: (value: Picked) => void) => (file: File) => set({ name: file.name, url: URL.createObjectURL(file) });
  useEffect(() => () => [reference, source].forEach((item) => item && URL.revokeObjectURL(item.url)), [reference, source]);
  const ready = Boolean(reference && source);

  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <span className={styles.brand}>SNSapp</span>
        <a href="/docs/manual/index.html" className={styles.barLink}>
          使い方
        </a>
      </header>

      <main className={styles.main}>
        <ol className={styles.flow} aria-label="流れ">
          <li className={styles.now}>入れる</li>
          <li>作る</li>
          <li>確かめて書き出す</li>
        </ol>

        <h1 className={styles.title}>手本みたいに作る</h1>

        <div className={styles.slots}>
          <Slot label="手本動画" hint="見た目を真似る動画" picked={reference} onPick={pick(setReference)} onClear={() => setReference(null)} />
          <Slot label="作る動画" hint="カット済みの動画" picked={source} onPick={pick(setSource)} onClear={() => setSource(null)} />
        </div>

        <div className={styles.actions}>
          <button type="button" className={styles.primary} disabled={!ready} onClick={() => setTried(true)}>
            作る
          </button>
          {tried ? <span className={styles.note}>試作なので、ここから先はまだつながっていません。</span> : null}
          {/* 作りかけがある時だけ、1行だけ出す(無い時は何も出さない) */}
          {hasDraft ? (
            <Link href="/create/steps" className={styles.resume}>
              作りかけを続ける
            </Link>
          ) : null}
        </div>
      </main>
    </div>
  );
};
