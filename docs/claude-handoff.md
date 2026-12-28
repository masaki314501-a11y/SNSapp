# Claude Code に AI 呼び出しを答えてもらう試し(見張り役)

2026-12-28 の試し用の分岐です。環境変数 `CLAUDE_HANDOFF_DIR` が無い時、アプリの動きは今までと同じです。

## しくみ

1. アプリ(`src/lib/editSteps/claudeHandoff.ts`)は、決めた AI 呼び出しを Gemini に送りません。代わりに、頼む物をフォルダーに書きます。
   - 対象は `CLAUDE_HANDOFF_LABELS` で決めます。既定は「強調テロップ」で、これは工程6の強調です。
   - 書くファイルは `<時刻>_<番号>_<label>_request.json` と `_request.txt` です。
   - アプリは `_answer.json` ができるまで待ちます。待つのは最長35分です。
2. 見張り役(`scripts/claude-handoff-watcher.mjs`)は、同じフォルダーを2秒ごとに見ます。
   - 頼む物が出たら、Claude Code を画面なしで呼びます(`claude -p`)。
     - 道具は使わせません。
     - 答えの形は `--json-schema` で決めます。Gemini の答えの形を JSON Schema に直して渡します。
   - できた答えを `_answer.json` に書きます。書きかけをアプリに読ませないよう、別の名前で書いてから名前を変えます。
3. アプリは、答えを Gemini の時と同じやり方で確かめます。
   - 形が崩れていたら、答えを `_bad<k>.json` に移し、理由を `_error<k>.txt` に書いて、もう一度待ちます。
   - 見張り役はその理由を指示文に足して、答え直します。
   - 3回崩れたら、アプリはその工程を失敗にします。

## 記録

フォルダーには次の記録が残ります。

| ファイル | 書く物 | 中身 |
|---|---|---|
| `handoff-log.jsonl` | アプリ | 1回ごとの待った秒と、崩れた回数 |
| `watcher-log.jsonl` | 見張り役 | 1回ごとの claude の秒・費用(ドル)・使ったモデル |
| `watcher.log` | 見張り役 | 動きの記録 |

## 起動と停止

窓やターミナルは出ません。見張り役は裏で動きます。

```sh
# 1. 受け渡しのフォルダーを決める(アプリと見張り役で同じにする)
export CLAUDE_HANDOFF_DIR=/private/tmp/claude-handoff

# 2. アプリをこの環境変数付きで起動する(Next.js の知らせで1回止まる時は、もう一度)
npm run dev

# 3. 見張り役を裏で起動・確かめる・止める
node scripts/claude-handoff-watcher.mjs start    # pid は $CLAUDE_HANDOFF_DIR/watcher.pid
node scripts/claude-handoff-watcher.mjs status
node scripts/claude-handoff-watcher.mjs stop
```

- 試しが終わったら、見張り役を止めます。アプリは `CLAUDE_HANDOFF_DIR` を付けずに起動し直します。そうすると通常の動きに戻ります。
- 任意の環境変数は次の2つです。
  - `CLAUDE_BIN`: claude の場所。無い時は、まず PATH の `claude` を使います。それも無ければ、VS Code 拡張に入っている一番新しい claude を使います。
  - `CLAUDE_HANDOFF_MODEL`: `--model` に渡すモデル。無い時は claude の既定を使います。
- 見張り役の claude は、頼む物のフォルダーの中で動きます。そのため、SNSapp の CLAUDE.md は読みません。
- 頼む物に動画などの文字ではない物があっても、claude には渡せません。その数は記録に残します。
  - 工程6は、型が保存してある時は文字だけで頼みます。
