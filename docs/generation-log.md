# 動画の生成の記録

1本作るたびに1行足す(内藤さんの指示・2026-12-01〜)。1本あたりの金額を後で出すために使う。
作り直しの道具(batch_off.ts)で作った分は、道具が終わった時に自動で1行足す。手で作った分は手で足す。

## 列の決まり

- **日時**: 作り始めた時刻。
- **手本**: 手本の動画の名前(`いつもの`は各ジャンルのいつもの手本、`正解`は正解動画)。
- **段階**: 色の進め方のどの段階で作ったか。
  - 色の直し前: 色の段階を入れる前。
  - 色①RGBだけ: 手本の色をRGBで測るだけ(PCCSの置き換えなし)。
  - 色②色彩検定入り: ①に色彩検定(PCCS)の置き換えを足した物。
  - 段階A: 手本の色の中から選ばせる。
  - 段階B: 段階Aに、前提条件「テロップの色はRGBで作成する」を足した物。
- **型の版**: 手本から読み取った型の版(`EXTRACT_VERSION`)。`_c…` は型を別に作り直した印。
- **区分**: 同じタイトル・手本・段階で、この記録の中で初めて作った物を「新規」、2本目からを「作り直しN回目」とする。途中で失敗した回・止めた回も1回と数える(AIをそこまで使っているため)。
- **結果**: できた・失敗(どの工程か)・途中で止めた。AIなしの書き出し直しは「書き出し直し(AIなし)」と書く。
- **秒**: 作り始めから終わりまでの秒数。

さかのぼって入れた分(2026-11-30 21:25〜12-01 13:00)は、作り直しの道具の記録とコミットの時刻から書いた。
11-30 21:25 より前の分は入れていない(そのため、それより前に作った組も、この記録の最初の1本は「新規」になっている)。
1201・1202の段階のフォルダーへの写しは、作った本数に数えない。

## 動画の生成ではない作業(本数に数えない)

- 2026-12-13: 今までの直しと決めごとを [all-rules.md](all-rules.md) に整理した。コードと指示文は変えていない。Gemini 0回・0円。食い違い30件に印を付けた(直していない)
- 2026-12-14 18:50: 手本の再現テスト(手本 3ae11fb2044aa769678de011795692f0) 3回。違う所0・直した所7。Gemini 0回・約0円・167秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-14 19:00: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 2回。違う所7が残った・直した所5。Gemini 0回・約0円・120秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-14 19:08: 手本の再現テストの仕組みを作った(18:18〜19:08)。Gemini 19回・約345円(手本2本の型の測り直し、手本の文言の読み取り2回・約56円、工程3の確かめを含む)。動画は作っていない
- 2026-12-15: 使っていない古い写しの2ファイル(`src/lib/exactCopy/ai.ts`・`src/lib/editSteps/templateExtract.ts`)を削除した。npm test 280件中280件成功・tsc 誤り0件。Gemini 0回・0円
- 2026-12-15 11:17: 手本動画の必須化・工程をまとめて流す仕組みの廃止・画面の見た目の作り直し・マニュアルの更新。動画は作っていない。Gemini 0回・0円
- 2026-12-15 11:51: 手本をYouTubeのURLで足す機能を消した。npm test 266件中266件成功・tsc 誤り0件。動画は作っていない。Gemini 0回・0円
- 2026-12-15 12:11: 押すだけの工程(工程1〜7)を画面を出さずに自動で進めるようにした。npm test 269件中269件成功・tsc 誤り0件。動画は作っていない。画面の試しの1回目で本物の工程2が動き、試しの動画の型作りが走った(12:04〜12:10)。Gemini 11回・約118.1円
- 2026-12-15 12:22: 手本の再現テスト(手本 274841ec65c9e8d66d747a96370c8a11) 1回。違う所2が残った・直した所0。Gemini 0回・約0円・4秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-15 12:22: アプリの中の手本の再現テストが「buildStandardVideoProps is on the client」で止まる誤りを直した。npm test 269件中269件成功・tsc 誤り0件。動画は作っていない。Gemini 0回・0円
- 2026-12-15 12:39: 「使う範囲を選ぶ」画面を流れから外した(画面は5つ)。マニュアルの番号を詰め、写真9枚を撮り直した。npm test 269件中269件成功・tsc 誤り0件。動画は作っていない。Gemini 0回・0円
- 2026-12-15 13:25: 入れる画面の試作を本番にし、ほかの画面も白黒+朱・ダークモードにした。マニュアルを4画面の形に直し、写真11枚を撮り直した。npm test 269件中269件成功・tsc 誤り0件。動画は作っていない。Gemini 0回・0円
- 2026-12-15 13:41: 効果音の選び方を内藤さんの11の分類に作り替えた(音は前からある48個)。npm test 274件中274件成功・tsc 誤り0件。動画は作っていない。Gemini 0回・0円
- 2026-12-15 13:50: ふつうの字幕の色を話す人ごとに固定する仕組みを作った。npm test 280件中280件成功・tsc 誤り0件。Gemini 0回・0円(試しの生成はしていない。これからは工程5で1動画につき1回増える)。動画は作っていない
- 2026-12-15 14:20: 文字スタイルの一覧から内藤さんの指定した61個を消し、39個に「よく使う」の印を付けて工程6で優先するようにした。npm test 283件中283件成功・tsc 誤り0件。動画は作っていない。Gemini 0回・0円
- 2026-12-15 14:07: 指示文を見るページ(要点・全文)を工程1〜10に書き直した。作る道具の試しで、動画を見せない頼み方10回が本物のGeminiに届いた(14:00〜14:02。Gemini 10回・約28.7円。送ったのは見本の字幕だけ)。npm test 283件中283件成功・tsc 誤り0件。動画は作っていない
- 2026-12-15 14:15: 文字スタイルの追加の指定(102・103・104・166・168)を消した(残り104個)。指示文の全文のページも作り直した。npm test 283件中283件成功・tsc 誤り0件。動画は作っていない。Gemini 0回・0円
- 2026-12-15 15:17: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 6回。違う所5が残った・直した所16。Gemini 1回・約26.7円・371秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-15 15:33: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 4回。違う所9が残った・直した所13。Gemini 1回・約20円・320秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-15 15:40: 文字スタイルと効果音のネガティブ/ポジティブの分け方と、工程が止まった時の画面の出し方を入れた。npm test 290件中290件成功・tsc 誤り0件。動画は作っていない。Gemini 0回・0円
- 2026-12-15 16:23: ネガティブ/ポジティブの振り分けを演者の字幕だけにし、手本の型の用意を工程1〜7の前に済ませる順番にした。npm test 292件中292件成功・tsc 誤り0件。動画は作っていない。Gemini 0回・0円
- 2026-12-15 16:59: 手本の再現テスト(手本 3ae11fb2044aa769678de011795692f0) 6回。違う所3が残った・直した所14。Gemini 1回・約32.3円・349秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-15 17:05: 「この症状病院に」の手本(3ae11fb2044aa769678de011795692f0)の型を、保存を使わず手本から測り直して再現テストまで行った(内藤さんの指示。はじめは5つ全部の予定→この症状だけに訂正)。型を測る+再現テストで Gemini 10回・約207.4円・869秒。再現テストは6回で違う所3つが残って止まった(カード1・2の名前の字の大きさ、最後の一言2行目の縁の太さ)。内藤さんの判断で、この型は使わず12/14の型(再現テスト3回で違い0)に戻した。ほかの4つの型は保存を読んだだけ(Gemini 0回・0円)
- 2026-12-15 17:25: 手本の再現テスト(手本 3ae11fb2044aa769678de011795692f0) 3回。違う所3が残った・直した所8。Gemini 0回・約0円・319秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-15 17:31: 効果音を次のテロップまでにフェードアウトさせ、再現テストの合格ラインを上げた(字の形を合否に入れる・書体は毎回描き比べる・許す幅を狭く)。12/14の「この症状病院に」の型は、新しいテストでタイトルの書体が Mochiy Pop One → Noto Sans JP に直った。違い3つ(タイトル1・2行目の字の形 0.77・0.72、カード2の名前の縁の太さ)は内藤さんの指示で承知。npm test 294件中294件成功・tsc 誤り0件。Gemini 0回・0円
- 2026-12-15 18:01: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所20が残った・直した所17。Gemini 1回・約32.1円・330秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-15 18:15: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 6回。違う所12が残った・直した所17。Gemini 1回・約23.1円・449秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-15 19:06: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所26が残った・直した所22。Gemini 1回・約5.1円・337秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-15 19:40: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 6回。違う所12が残った・直した所17。Gemini 1回・約1.9円・343秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 00:27: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所26が残った・直した所22。Gemini 0回・約0円・308秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 00:33: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所26が残った・直した所22。Gemini 0回・約0円・295秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 00:39: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所26が残った・直した所22。Gemini 0回・約0円・209秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 00:53: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所5が残った・直した所10。Gemini 1回・約2.3円・140秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 00:57: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所5が残った・直した所10。Gemini 0回・約0円・125秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 01:00: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所5が残った・直した所9。Gemini 0回・約0円・125秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 01:04: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所5が残った・直した所9。Gemini 0回・約0円・125秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 07:48: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所5が残った・直した所9。Gemini 0回・約0円・126秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 08:08: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所5が残った・直した所9。Gemini 0回・約0円・175秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 08:11: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 4回。違う所12が残った・直した所16。Gemini 1回・約1.6円・260秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 08:17: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 4回。違う所12が残った・直した所16。Gemini 0回・約0円・204秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 08:21: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 4回。違う所13が残った・直した所17。Gemini 0回・約0円・270秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 08:26: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 6回。違う所13が残った・直した所22。Gemini 0回・約0円・356秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 08:35: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 5回。違う所11が残った・直した所21。Gemini 0回・約0円・313秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 10:31: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 5回。違う所7が残った・直した所21。Gemini 0回・約0円・313秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 10:38: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 5回。違う所6が残った・直した所22。Gemini 0回・約0円・477秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 10:47: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 6回。違う所4が残った・直した所23。Gemini 0回・約0円・444秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 10:55: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 5回。違う所9が残った・直した所31。Gemini 0回・約0円・406秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 11:02: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 6回。違う所3が残った・直した所31。Gemini 0回・約0円・517秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 11:12: 手本の再現テスト(手本 3ae11fb2044aa769678de011795692f0) 5回。違う所2が残った・直した所10。Gemini 1回・約4.8円・305秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 11:17: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所2が残った・直した所9。Gemini 0回・約0円・150秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 11:19: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 5回。違う所4が残った・直した所29。Gemini 0回・約0円・378秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 11:26: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所25が残った・直した所23。Gemini 0回・約0円・275秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 11:31: 手本の再現テスト(手本 3ae11fb2044aa769678de011795692f0) 3回。違う所0・直した所9。Gemini 0回・約0円・329秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 11:36: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 5回。違う所7が残った・直した所19。Gemini 1回・約2.5円・344秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 11:43: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 6回。違う所2が残った・直した所22。Gemini 1回・約1.8円・365秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 11:49: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所1が残った・直した所14。Gemini 0回・約0円・194秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 11:53: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所26が残った・直した所25。Gemini 0回・約0円・290秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 11:58: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 6回。違う所4が残った・直した所34。Gemini 0回・約0円・499秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 12:06: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 4回。違う所0・直した所14。Gemini 1回・約3.3円・321秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 12:12: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所19が残った・直した所30。Gemini 0回・約0円・336秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 12:17: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 6回。違う所3が残った・直した所28。Gemini 0回・約0円・515秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 12:27: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所0・直した所14。Gemini 0回・約0円・185秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 12:30: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 6回。違う所4が残った・直した所28。Gemini 0回・約0円・493秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 12:38: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所19が残った・直した所30。Gemini 0回・約0円・327秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 12:44: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 6回。違う所2が残った・直した所22。Gemini 0回・約0円・471秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 12:50: 5分でできるインプラントの手本(600322fd526c78ca531a85120b670e19)の型を新しく作った。Gemini 8回・約94.9円・194秒。再現テストは手本の2.8秒の場面を取り出せずに止まった。手本の音の切り出し(demucs)も失敗。ほかに再現テストの文言の読み直し(この症状 1回・約4.8円、日韓 3回・約7.6円)。再現テストの境界の精査(docs/repro-test-boundary.md)。動画は作っていない
- 2026-12-16 12:56: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 6回。違う所1が残った・直した所22。Gemini 0回・約0円・949秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 13:11: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 6回。違う所9が残った・直した所35。Gemini 0回・約0円・811秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 13:27: 手本の再現テスト(手本 600322fd526c78ca531a85120b670e19) 2回。違う所2が残った・直した所1。Gemini 0回・約0円・26秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 13:27: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所5が残った・直した所15。Gemini 0回・約0円・585秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 13:37: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 6回。違う所0・直した所19。Gemini 0回・約0円・942秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 13:55: 手本の再現テスト(手本 600322fd526c78ca531a85120b670e19) 2回。違う所3が残った・直した所1。Gemini 0回・約0円・44秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 13:56: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所3が残った・直した所15。Gemini 0回・約0円・606秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 14:06: 手本の再現テスト(手本 600322fd526c78ca531a85120b670e19) 3回。違う所0・直した所5。Gemini 0回・約0円・90秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 14:08: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所3が残った・直した所19。Gemini 0回・約0円・744秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 14:23: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所2が残った・直した所19。Gemini 0回・約0円・283秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 14:29: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 6回。違う所2が残った・直した所31。Gemini 0回・約0円・460秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 14:37: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 5回。違う所2が残った・直した所26。Gemini 0回・約0円・444秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 15:06: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 5回。違う所1が残った・直した所26。Gemini 0回・約0円・433秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 15:14: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 5回。違う所0・直した所26。Gemini 0回・約0円・439秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 15:21: 手本の再現テスト(手本 3ae11fb2044aa769678de011795692f0) 3回。違う所2が残った・直した所11。Gemini 0回・約0円・358秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 15:27: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所1が残った・直した所14。Gemini 0回・約0円・217秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 15:31: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 4回。違う所0・直した所14。Gemini 1回・約1.8円・341秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 15:36: 手本の再現テスト(手本 600322fd526c78ca531a85120b670e19) 3回。違う所0・直した所5。Gemini 0回・約0円・83秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 15:38: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 4回。違う所1が残った・直した所17。Gemini 0回・約0円・493秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 15:47: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 4回。違う所1が残った・直した所17。Gemini 0回・約0円・402秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 15:54: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 6回。違う所1が残った・直した所24。Gemini 0回・約0円・600秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 16:04: 手本の再現テスト(手本 3ae11fb2044aa769678de011795692f0) 5回。違う所1が残った・直した所12。Gemini 0回・約0円・450秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 16:11: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所0・直した所12。Gemini 0回・約0円・227秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 16:15: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 5回。違う所0・直した所26。Gemini 0回・約0円・353秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 16:21: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 4回。違う所0・直した所14。Gemini 1回・約2.2円・396秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 16:28: 手本の再現テスト(手本 600322fd526c78ca531a85120b670e19) 3回。違う所0・直した所5。Gemini 0回・約0円・74秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 16:29: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 6回。違う所1が残った・直した所24。Gemini 0回・約0円・645秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 16:40: 手本の再現テスト(手本 3ae11fb2044aa769678de011795692f0) 3回。違う所0・直した所10。Gemini 0回・約0円・401秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 16:46: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 5回。違う所0・直した所26。Gemini 0回・約0円・341秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 16:57: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 5回。違う所0・直した所26。Gemini 0回・約0円・324秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 17:06: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 5回。違う所2が残った・直した所21。Gemini 0回・約0円・541秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 17:49: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 4回。違う所0・直した所17。Gemini 0回・約0円・486秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 17:58: 手本の再現テスト(手本 3ae11fb2044aa769678de011795692f0) 3回。違う所0・直した所10。Gemini 0回・約0円・396秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 18:04: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所0・直した所12。Gemini 0回・約0円・222秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 18:08: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 5回。違う所0・直した所26。Gemini 0回・約0円・341秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 18:14: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 4回。違う所0・直した所15。Gemini 1回・約4.4円・379秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 18:20: 手本の再現テスト(手本 600322fd526c78ca531a85120b670e19) 3回。違う所0・直した所5。Gemini 0回・約0円・72秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 18:28: 手本の再現テスト(手本 b542d8b202f141b4e55b4d6b106a9c1b) 3回。違う所9が残った・直した所13。Gemini 1回・約23.9円・219秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 19:12: 手本の再現テスト(手本 3472d28fb33d1e404b73e05ea03c53b4) 5回。違う所20が残った・直した所55。Gemini 1回・約36.8円・283秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 20:31: 手本の再現テスト(手本 b542d8b202f141b4e55b4d6b106a9c1b) 6回。違う所7が残った・直した所35。Gemini 0回・約0円・218秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 20:40: 手本の再現テスト(手本 b542d8b202f141b4e55b4d6b106a9c1b) 4回。違う所4が残った・直した所23。Gemini 0回・約0円・240秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 20:44: 手本の再現テスト(手本 3472d28fb33d1e404b73e05ea03c53b4) 5回。違う所8が残った・直した所21。Gemini 0回・約0円・209秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 20:49: 手本の再現テスト(手本 b542d8b202f141b4e55b4d6b106a9c1b) 3回。違う所0・直した所21。Gemini 0回・約0円・264秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 20:53: 手本の再現テスト(手本 3472d28fb33d1e404b73e05ea03c53b4) 5回。違う所1が残った・直した所19。Gemini 0回・約0円・252秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-16 20:58: 手本の再現テスト(手本 3472d28fb33d1e404b73e05ea03c53b4) 4回。違う所0・直した所18。Gemini 0回・約0円・190秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-17 23:58: 型をもっと良くする 1(測る項目を増やす)。字幕と声の聞き直し・枠の絵の確かめ・並ぶカードのそろい・タイトルの出始め・クリップごとの顔を足した。日韓の字幕のずれの原因(書き起こしの1回の失敗で予備の道に入った)を直した。再送の日韓・有名人で聞き直しを試し、8本で枠の絵を確かめ、有名人の5場面で顔を測った。npm test 326件中326件成功・tsc 誤り0件。動画は作っていない。Gemini 109回・約47.7円
- 2026-12-18 00:20: 型をもっと良くする 2(型の読み込みを2回にして突き合わせる)・3(悪い所リスト)。看護師の手本で、保存を使わずに型を読み直して試した(3回読んだ・違った所19・565秒)。悪い所リストに12/17の見比べの指摘15件を入れた。npm test 330件中330件成功・tsc 誤り0件。動画は作っていない。Gemini 21回・約328.7円
- 2026-12-18 00:19: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 4回。違う所0・直した所17。Gemini 0回・約0円・424秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-18 00:36: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 4回。違う所2が残った・直した所14。Gemini 0回・約0円・333秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-18 00:52: 手本の再現テスト(手本 b542d8b202f141b4e55b4d6b106a9c1b) 3回。違う所0・直した所21。Gemini 0回・約0円・271秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-18 01:10: 手本の再現テスト(手本 3472d28fb33d1e404b73e05ea03c53b4) 4回。違う所0・直した所18。Gemini 0回・約0円・208秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-18 01:27: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 5回。違う所0・直した所26。Gemini 0回・約0円・330秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-18 06:55: 型をもっと良くする 1〜4 のまとめと、残りの直し方の案(字幕と声のずれの原因・悪い所リストのまだ10件)を change-tree.md に書いた。原因は今のコードと12/18の5本のプロジェクトの記録・手元の音で数えた。直しはしていない。vitest 335件中335件成功。Gemini 0回・0円
- 2026-12-19 19:51: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所0・直した所10。Gemini 1回・約1.7円・215秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-19 19:52: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 4回。違う所1が残った・直した所14。Gemini 0回・約0円・368秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-19 20:03: 手本の再現テスト(手本 600322fd526c78ca531a85120b670e19) 3回。違う所1が残った・直した所4。Gemini 0回・約0円・47秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-19 20:13: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 6回。違う所2が残った・直した所26。Gemini 0回・約0円・364秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-19 20:16: 手本の再現テスト(手本 b542d8b202f141b4e55b4d6b106a9c1b) 5回。違う所6が残った・直した所28。Gemini 0回・約0円・347秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-19 20:33: 手本の再現テスト(手本 3ae11fb2044aa769678de011795692f0) 2回。違う所0・直した所9。Gemini 0回・約0円・341秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-19 20:36: 手本の再現テスト(手本 3472d28fb33d1e404b73e05ea03c53b4) 5回。違う所4が残った・直した所18。Gemini 0回・約0円・278秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-19 20:54: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 6回。違う所1が残った・直した所25。Gemini 0回・約0円・429秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-20 09:10: 全8タイトルの型を2回読みで測り直した(12/19 19:40〜20:54。8本とも食い違いがあり3回読んだ)。時間 合計8521秒、Gemini 195回・約3,482円(看護師 23回・約366円・862秒 / この症状 27回・約516円・1168秒 / 日韓 24回・約423円・1092秒 / インプラント 21回・約259円・572秒 / ランキング 23回・約447円・1243秒 / このワード 24回・約440円・1092秒 / NG習慣 27回・約496円・1134秒 / 有名人 26回・約536円・1358秒)。再現テストは看護師・この症状が違う所0、ほか6本は違いが残って止まった。中身は [change-tree.md](change-tree.md)
- 2026-12-20 18:15: 違い0を目指す直し(②)。NG習慣・このワードは再現テストのやり直し(Gemini 0回、228秒・387秒。違い4→1・6→3)。日韓・インプラント・ランキング・有名人は型の測り直し(日韓 24回・約431円・1359秒 / インプラント 21回・約261円・696秒 / ランキング 27回・約512円・1612秒 / 有名人 27回・約549円・1718秒。合計 99回・約1,753円)。違い0になった型は無く、1220生成は差し替えていない。中身は [change-tree.md](change-tree.md)
- 2026-12-20 10:14: 手本の再現テスト(手本 3472d28fb33d1e404b73e05ea03c53b4) 6回。違う所1が残った・直した所23。Gemini 0回・約0円・228秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-20 10:18: 手本の再現テスト(手本 b542d8b202f141b4e55b4d6b106a9c1b) 6回。違う所3が残った・直した所43。Gemini 0回・約0円・387秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-20 10:30: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 3回。違う所2が残った・直した所10。Gemini 0回・約0円・441秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-20 10:34: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 6回。違う所4が残った・直した所37。Gemini 0回・約0円・457秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-20 10:48: 手本の再現テスト(手本 600322fd526c78ca531a85120b670e19) 3回。違う所2が残った・直した所6。Gemini 0回・約0円・51秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-20 11:01: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 4回。違う所1が残った・直した所12。Gemini 0回・約0円・517秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-21 18:50: 手本の再現テスト(手本 b542d8b202f141b4e55b4d6b106a9c1b) 6回。違う所3が残った・直した所45。Gemini 0回・約0円・338秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-21 19:04: 手本の再現テスト(手本 3472d28fb33d1e404b73e05ea03c53b4) 6回。違う所1が残った・直した所24。Gemini 0回・約0円・231秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-21 19:16: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 6回。違う所1が残った・直した所25。Gemini 0回・約0円・426秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-22 15:03: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 5回。違う所1が残った・直した所24。Gemini 0回・約0円・268秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-22 18:01: 手本の再現テスト(手本 9b98e1919c73b7763df4544e44314d32) 6回。違う所4が残った・直した所37。Gemini 0回・約0円・685秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-22 18:01: 手本の再現テスト(手本 9b98e1919c73b7763df4544e44314d32) 6回。違う所4が残った・直した所37。Gemini 0回・約0円・714秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-22 19:09: 手本の再現テスト(手本 timing-ng-1) 6回。違う所4が残った・直した所28。Gemini 1回・約36.9円・429秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-22 19:28: 手本の再現テスト(手本 timing-kango-2) 2回。違う所5が残った・直した所2。Gemini 1回・約26.2円・167秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-22 22:15: 手本の再現テスト(手本 9b98e1919c73b7763df4544e44314d32) 6回。違う所5が残った・直した所28。Gemini 0回・約0円・285秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-22 22:30: 手本の再現テスト(手本 3472d28fb33d1e404b73e05ea03c53b4) 3回。違う所0・直した所15。Gemini 0回・約0円・210秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-22 22:45: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 4回。違う所1が残った・直した所19。Gemini 0回・約0円・410秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-22 23:02: 手本の再現テスト(手本 b542d8b202f141b4e55b4d6b106a9c1b) 5回。違う所2が残った・直した所34。Gemini 0回・約0円・306秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-22 23:18: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 5回。違う所6が残った・直した所24。Gemini 0回・約0円・272秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-22 23:33: 手本の再現テスト(手本 3ae11fb2044aa769678de011795692f0) 6回。違う所7が残った・直した所25。Gemini 0回・約0円・408秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-22 23:48: 手本の再現テスト(手本 522b59dcc5b261126599d49828cb41b0) 3回。違う所0・直した所6。Gemini 0回・約0円・113秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-22 23:56: 手本の再現テスト(手本 600322fd526c78ca531a85120b670e19) 3回。違う所0・直した所2。Gemini 0回・約0円・33秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-23 00:06: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 3回。違う所2が残った・直した所11。Gemini 0回・約0円・285秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-24 01:38: 手本の再現テスト(手本 17c0b815fac0b8f7d3ea786248bf8d34) 5回。違う所0・直した所12。Gemini 0回・約0円・213秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-24 19:30: 見積もりの追加の質問(実績の Gemini 代)に、今までの記録を今の料金表で数え直して答えた。動画は作っていない。Gemini 0回・0円。中身は [gemini-cost-actuals-2026-12-24.md](gemini-cost-actuals-2026-12-24.md)
- 2026-12-28 19:25〜22:45: ローカルだけの生成の手順1〜4(比べる元の3本の固定・Whisper の書き起こし large-v3 の設定A/B/C と kotoba-whisper・読みの照合・音量/無音/顔/静止画のカルテ・claude -p の共通部品と検査)。動画は作っていない。Gemini 0回・0円。Claude(claude -p)4回: 誤字直しの見極め3回 28.2・28.7・25.7秒 / 静止画を読む試し1回 9.3秒(費用の数は claude が出した $0.150・$0.119・$0.115・$0.118)。書き起こしの誤り(文字で読んで数えた・耳では未確認): Whisper A ランキング約19・NG約6・要注意約9 → Claude で直した後 約4・約2〜3・約2〜3 / Gemini 版 0〜1・約4・約2。手順2の見極めで止めた(中身は change-tree.md)
- 2026-12-29 0:00〜1:10: ローカルだけの生成 表記の扱いの直し(固有名の一覧・回1の固有名・題と枠だけの直し・「。」の扱い)と、4本の測り直し。動画は作っていない。Gemini 0回・0円。Claude(claude -p)18回(回1 10・回2 4・版を伏せた数え 4。claude が出した費用の数 $3.92)。数えたのは大事な言葉だけ。印の無い意味が変わる誤り: ランキング 1(ご覧/ご来院)・ほか0。印の無い固有名の表記違い 0。中身は change-tree.md
- 2026-12-29 0:25〜0:50: ローカルだけの生成 手順7。インプラントの準備(書き起こし2種・カルテ・一覧・聞き直し 300.7秒)・回1・回2・版を伏せた数え。Gemini 0回・0円。Claude(claude -p)回1 2回・回2 2回・数え 1回・回4 2回。動画は下の表の 12/29 の行(ランキング・NG習慣は確認の印で書き出しを止めた)。中身は change-tree.md
- 2026-12-29 01:09: 見る用に軽くした写しを2本作った(ピース経由 MASAKIさん)。Downloads/動画生成/1228ためし/ の要注意・インプラント(_工程順_1229ローカル)から、全長そのまま 720×1280・H.264 2パスで「_プレビュー.mp4」(要注意 88.98秒・36.1MB / インプラント 109.99秒・36.0MB)。元のファイルは変えていない。Gemini 0回・0円
- 2026-12-29 00:58: 手本の再現テスト(手本 b542d8b202f141b4e55b4d6b106a9c1b) 6回。違う所19が残った・直した所65。Gemini 0回・約0円・458秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-29 01:06: 手本の再現テスト(手本 b542d8b202f141b4e55b4d6b106a9c1b) 6回。違う所18が残った・直した所48。Gemini 0回・約0円・648秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-29 01:17: 手本の再現テスト(手本 b542d8b202f141b4e55b4d6b106a9c1b) 6回。違う所14が残った・直した所43。Gemini 0回・約0円・587秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-29 01:26: 手本の再現テスト(手本 b542d8b202f141b4e55b4d6b106a9c1b) 6回。違う所14が残った・直した所43。Gemini 0回・約0円・624秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-29 23:45: 手本の再現テスト(手本 299061d920555e1e5bc0ce08ddde8c7e) 6回。違う所9が残った・直した所58。Gemini 0回・約0円・516秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-29 23:53: 手本の再現テスト(手本 299061d920555e1e5bc0ce08ddde8c7e) 3回。違う所4が残った・直した所4。Gemini 0回・約0円・311秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-29 23:58: 手本の再現テスト(手本 299061d920555e1e5bc0ce08ddde8c7e) 2回。違う所4が残った・直した所1。Gemini 0回・約0円・275秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-30 02:08: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 4回。違う所2が残った・直した所13。Gemini 0回・約0円・620秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-30 02:12: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 5回。違う所6が残った・直した所31。Gemini 0回・約0円・941秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-30 02:18: 手本の再現テスト(手本 e386cce911f2c3b19f1641858fa10352) 2回。違う所2が残った・直した所2。Gemini 0回・約0円・578秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-30 02:28: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 5回。違う所5が残った・直した所20。Gemini 0回・約0円・396秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-30 02:35: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 2回。違う所5が残った・直した所1。Gemini 0回・約0円・306秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-30 09:42: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 2回。違う所5が残った・直した所1。Gemini 0回・約0円・264秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-30 09:53: 手本の再現テスト(手本 b65f19fa8e88295affb1ad0308d79a85) 2回。違う所1が残った・直した所11。Gemini 0回・約0円・322秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-30 09:58: 手本の再現テスト(手本 b65f19fa8e88295affb1ad0308d79a85) 2回。違う所3が残った・直した所3。Gemini 0回・約0円・190秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-30 10:07: 手本の再現テスト(手本 fca723fcd9e15b5143cf1643e80d07e0) 2回。違う所5が残った・直した所1。Gemini 0回・約0円・215秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-30 11:19: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 4回。違う所3が残った・直した所16。Gemini 0回・約0円・611秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-30 11:30: 手本の再現テスト(手本 5ba96f7e9d99bc43515b4ece125c9675) 1回。違う所3が残った・直した所0。Gemini 0回・約0円・241秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 19:11: 手本の再現テスト(手本 60ff737fd592b55d53ec60b3b30da090) 5回。違う所4が残った・直した所22。Gemini 0回・約0円・571秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 19:20: 手本の再現テスト(手本 60ff737fd592b55d53ec60b3b30da090) 3回。違う所4が残った・直した所4。Gemini 0回・約0円・337秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 19:36: 手本の再現テスト(手本 60ff737fd592b55d53ec60b3b30da090) 5回。違う所4が残った・直した所14。Gemini 0回・約0円・532秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 19:45: 手本の再現テスト(手本 60ff737fd592b55d53ec60b3b30da090) 1回。違う所4が残った・直した所0。Gemini 0回・約0円・248秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 20:28: 手本の再現テスト(手本 cda33574ed486a6855dc22d53d47d122) 6回。違う所10が残った・直した所41。Gemini 0回・約0円・630秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 20:38: 手本の再現テスト(手本 cda33574ed486a6855dc22d53d47d122) 4回。違う所2が残った・直した所18。Gemini 0回・約0円・435秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 20:46: 手本の再現テスト(手本 cda33574ed486a6855dc22d53d47d122) 5回。違う所2が残った・直した所19。Gemini 0回・約0円・440秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 20:53: 手本の再現テスト(手本 cda33574ed486a6855dc22d53d47d122) 4回。違う所2が残った・直した所17。Gemini 0回・約0円・380秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 20:59: 手本の再現テスト(手本 cda33574ed486a6855dc22d53d47d122) 4回。違う所2が残った・直した所17。Gemini 0回・約0円・378秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 21:06: 手本の再現テスト(手本 cda33574ed486a6855dc22d53d47d122) 4回。違う所2が残った・直した所18。Gemini 0回・約0円・377秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 21:12: 手本の再現テスト(手本 cda33574ed486a6855dc22d53d47d122) 4回。違う所2が残った・直した所17。Gemini 0回・約0円・375秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 21:19: 手本の再現テスト(手本 cda33574ed486a6855dc22d53d47d122) 4回。違う所2が残った・直した所17。Gemini 0回・約0円・380秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 21:25: 手本の再現テスト(手本 cda33574ed486a6855dc22d53d47d122) 4回。違う所2が残った・直した所17。Gemini 0回・約0円・385秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 21:32: 手本の再現テスト(手本 cda33574ed486a6855dc22d53d47d122) 4回。違う所2が残った・直した所17。Gemini 0回・約0円・386秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 21:38: 手本の再現テスト(手本 cda33574ed486a6855dc22d53d47d122) 4回。違う所2が残った・直した所17。Gemini 0回・約0円・387秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 21:45: 手本の再現テスト(手本 cda33574ed486a6855dc22d53d47d122) 4回。違う所2が残った・直した所17。Gemini 0回・約0円・387秒。中身は [reference-test-log.md](reference-test-log.md)
- 2026-12-31 21:51: 手本の再現テスト(手本 cda33574ed486a6855dc22d53d47d122) 4回。違う所2が残った・直した所17。Gemini 0回・約0円・388秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 18:56: 手本の再現テスト(手本 84bdf373534db6880898c27098c9d6b1) 4回。違う所2が残った・直した所12。Gemini 0回・約0円・410秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 19:03: 手本の再現テスト(手本 84bdf373534db6880898c27098c9d6b1) 5回。違う所1が残った・直した所9。Gemini 0回・約0円・281秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 19:08: 手本の再現テスト(手本 84bdf373534db6880898c27098c9d6b1) 3回。違う所1が残った・直した所4。Gemini 0回・約0円・239秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 19:30: 手本の再現テスト(手本 e2c6c9f6f58a250bcb5710e131e937f6) 5回。違う所7が残った・直した所33。Gemini 0回・約0円・415秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 19:37: 手本の再現テスト(手本 e2c6c9f6f58a250bcb5710e131e937f6) 5回。違う所2が残った・直した所17。Gemini 0回・約0円・282秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 19:42: 手本の再現テスト(手本 e2c6c9f6f58a250bcb5710e131e937f6) 2回。違う所2が残った・直した所1。Gemini 0回・約0円・217秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 20:13: 手本の再現テスト(手本 88eed2927d2099599665eb3e3e434247) 4回。違う所2が残った・直した所17。Gemini 0回・約0円・673秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 20:24: 手本の再現テスト(手本 88eed2927d2099599665eb3e3e434247) 3回。違う所2が残った・直した所2。Gemini 0回・約0円・359秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 20:30: 手本の再現テスト(手本 88eed2927d2099599665eb3e3e434247) 1回。違う所2が残った・直した所0。Gemini 0回・約0円・254秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 21:12: 手本の再現テスト(手本 88eed2927d2099599665eb3e3e434247) 1回。違う所2が残った・直した所0。Gemini 0回・約0円・240秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 21:17: 手本の再現テスト(手本 88eed2927d2099599665eb3e3e434247) 1回。違う所2が残った・直した所0。Gemini 0回・約0円・240秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 21:21: 手本の再現テスト(手本 88eed2927d2099599665eb3e3e434247) 1回。違う所2が残った・直した所0。Gemini 0回・約0円・241秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 21:45: 手本の再現テスト(手本 881174314ed102bf9767dc6805d774f5) 2回。違う所5が残った・直した所2。Gemini 0回・約0円・121秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 21:47: 手本の再現テスト(手本 881174314ed102bf9767dc6805d774f5) 1回。違う所5が残った・直した所0。Gemini 0回・約0円・58秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 21:49: 手本の再現テスト(手本 881174314ed102bf9767dc6805d774f5) 1回。違う所5が残った・直した所0。Gemini 0回・約0円・59秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 21:58: 手本の再現テスト(手本 d9c236213ca7ce203ef4dc7bac057d57) 5回。違う所15が残った・直した所29。Gemini 0回・約0円・275秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 22:02: 手本の再現テスト(手本 d9c236213ca7ce203ef4dc7bac057d57) 5回。違う所12が残った・直した所22。Gemini 0回・約0円・225秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 22:06: 手本の再現テスト(手本 d9c236213ca7ce203ef4dc7bac057d57) 3回。違う所12が残った・直した所11。Gemini 0回・約0円・186秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 22:10: 手本の再現テスト(手本 d9c236213ca7ce203ef4dc7bac057d57) 3回。違う所12が残った・直した所11。Gemini 0回・約0円・184秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 22:14: 手本の再現テスト(手本 d9c236213ca7ce203ef4dc7bac057d57) 3回。違う所12が残った・直した所11。Gemini 0回・約0円・185秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 22:31: 手本の再現テスト(手本 f9815f0f04ab07e29294595d2666b789) 3回。違う所1が残った・直した所11。Gemini 0回・約0円・206秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 22:34: 手本の再現テスト(手本 f9815f0f04ab07e29294595d2666b789) 1回。違う所1が残った・直した所0。Gemini 0回・約0円・95秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 22:55: 手本の再現テスト(手本 1f04676a6e9bcdd0b097afc6036b0a4b) 3回。違う所2が残った・直した所6。Gemini 0回・約0円・146秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 22:57: 手本の再現テスト(手本 1f04676a6e9bcdd0b097afc6036b0a4b) 1回。違う所1が残った・直した所0。Gemini 0回・約0円・105秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 23:20: 手本の再現テスト(手本 3505ae777ee60e21c03582fb78ee4687) 4回。違う所11が残った・直した所24。Gemini 0回・約0円・250秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 23:24: 手本の再現テスト(手本 3505ae777ee60e21c03582fb78ee4687) 3回。違う所11が残った・直した所13。Gemini 0回・約0円・186秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 23:28: 手本の再現テスト(手本 3505ae777ee60e21c03582fb78ee4687) 3回。違う所11が残った・直した所13。Gemini 0回・約0円・177秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 23:32: 手本の再現テスト(手本 3505ae777ee60e21c03582fb78ee4687) 3回。違う所11が残った・直した所13。Gemini 0回・約0円・176秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 23:35: 手本の再現テスト(手本 3505ae777ee60e21c03582fb78ee4687) 3回。違う所11が残った・直した所13。Gemini 0回・約0円・181秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-01 23:56: 手本の再現テスト(手本 dba53277d482772479a8d1f16e8ce33b) 3回。違う所1が残った・直した所9。Gemini 0回・約0円・391秒。中身は [reference-test-log.md](reference-test-log.md)
- 2027-01-02 00:02: 手本の再現テスト(手本 dba53277d482772479a8d1f16e8ce33b) 1回。違う所1が残った・直した所0。Gemini 0回・約0円・149秒。中身は [reference-test-log.md](reference-test-log.md)

## 記録
- 2026-12-15 23:18: 完成動画の知識(data/edit-examples)に原先生の2タイトル「このワードが出たら要注意な歯医者さん」「歯が欠けやすくなるNG習慣」を足した(カット動画と完成動画の組・720pに縮め、説明と書き起こしを作成。手本は16本→18本)。Gemini 8回・約193.5円(23:08〜23:18)。動画は作っていない
- 2026-12-16 00:43: 再現テストの速度。ランキングの再現テストを3回流した(内訳・プロファイル・速くした後)。Gemini 0回・0円。295〜308秒→209秒。記録と結果は時刻と秒数のほかは同じ。動画は作っていない

| 日時 | タイトル | 手本 | 段階 | 型の版 | 区分 | 結果 | 秒 |
|---|---|---|---|---|---|---|---|
| 2026-11-30 21:25 | 日本と韓国の矯正治療の違い | 正解 | 色の直し前 | 60 | 新規 | できた | 1286 |
| 2026-11-30 21:47 | 治したほうがいい症状ランキング | 正解 | 色の直し前 | 60 | 新規 | できた | 2993 |
| 2026-11-30 22:37 | 日本と韓国の矯正治療の違い | いつもの | 色の直し前 | 60 | 新規 | できた | 1012 |
| 2026-11-30 22:54 | 治したほうがいい症状ランキング | いつもの | 色の直し前 | 60 | 新規 | 途中で止めた | - |
| 2026-11-30 22:54 | 日本と韓国の矯正治療の違い | 正解 | 色の直し前 | 60 | 作り直し1回目 | できた | 1199 |
| 2026-11-30 23:14 | 治したほうがいい症状ランキング | 正解 | 色の直し前 | 60 | 作り直し1回目 | できた | 1232 |
| 2026-11-30 23:34 | 日本と韓国の矯正治療の違い | いつもの | 色の直し前 | 60 | 作り直し1回目 | 失敗(手本を入れる所。AIは使う前) | - |
| 2026-11-30 23:40 | 日本と韓国の矯正治療の違い | いつもの | 色の直し前 | 60 | 作り直し2回目 | 失敗(工程3の「実行」が押せない) | - |
| 2026-11-30 23:49 | 日本と韓国の矯正治療の違い | いつもの | 色の直し前 | 60 | 作り直し3回目 | できた | 1087 |
| 2026-12-01 00:07 | 治したほうがいい症状ランキング | いつもの | 色の直し前 | 60 | 作り直し1回目 | できた | 1011 |
| 2026-12-01 00:24 | 日本と韓国の矯正治療の違い | 正解 | 色の直し前 | 60 | 作り直し2回目 | できた | 1148 |
| 2026-12-01 00:43 | 治したほうがいい症状ランキング | 正解 | 色の直し前 | 60 | 作り直し2回目 | できた | 1861 |
| 2026-12-01 01:14 | 日本と韓国の矯正治療の違い | 正解 | 色の直し前 | 61 | 作り直し3回目 | できた | 1204 |
| 2026-12-01 01:35 | 治したほうがいい症状ランキング | 正解 | 色の直し前 | 62 | 作り直し3回目 | できた | 1004 |
| 2026-12-01 01:51 | 治したほうがいい症状ランキング | いつもの | 色の直し前 | 62 | 作り直し2回目 | 途中で止めた | - |
| 2026-12-01 02:05 | 治したほうがいい症状ランキング | 正解 | 色の直し前 | 63 | 作り直し4回目 | できた | 1045 |
| 2026-12-01 02:23 | 治したほうがいい症状ランキング | いつもの | 色の直し前 | 63 | 作り直し3回目 | 途中で止めた | - |
| 2026-12-01 02:38 | 日本と韓国の矯正治療の違い | 正解 | 色の直し前 | 65 | 作り直し4回目 | できた | 1130 |
| 2026-12-01 02:57 | 日本と韓国の矯正治療の違い | いつもの | 色の直し前 | 65 | 作り直し4回目 | できた(12/1昼に鈴木さんへ送った版) | 1118 |
| 2026-12-01 03:15 | 治したほうがいい症状ランキング | 正解 | 色の直し前 | 65 | 作り直し5回目 | 失敗(工程9) | - |
| 2026-12-01 07:19 | 治したほうがいい症状ランキング | 正解 | 色の直し前 | 65 | 作り直し6回目 | できた | 1019 |
| 2026-12-01 07:36 | 治したほうがいい症状ランキング | いつもの | 色の直し前 | 65 | 作り直し4回目 | できた | 1019 |
| 2026-12-01 07:53 | 治したほうがいい症状ランキング | 正解 | 色の直し前 | 65 | 作り直し7回目 | 途中で止めた | - |
| 2026-12-01 08:15 | 治したほうがいい症状ランキング | 正解 | 色の直し前 | 67 | 作り直し8回目 | できた | 1131 |
| 2026-12-01 08:34 | 治したほうがいい症状ランキング | いつもの | 色の直し前 | 67 | 作り直し5回目 | できた(12/1昼に鈴木さんへ送った版) | 877 |
| 2026-12-01 08:49 | 日本と韓国の矯正治療の違い | 正解 | 色①RGBだけ | 67_c1 | 新規 | できた | 1457 |
| 2026-12-01 09:13 | 治したほうがいい症状ランキング | 正解 | 色①RGBだけ | 67_c1 | 新規 | できた | 942 |
| 2026-12-01 09:30 | 治したほうがいい症状ランキング | 正解 | 色①RGBだけ | 67_c1b | 作り直し1回目 | できた | 1163 |
| 2026-12-01 09:55 | 日本と韓国の矯正治療の違い | いつもの | 色①RGBだけ | 68_c1 | 新規 | できた | 1012 |
| 2026-12-01 10:12 | 治したほうがいい症状ランキング | いつもの | 色①RGBだけ | 68_c1 | 新規 | できた | 1167 |
| 2026-12-01 10:32 | 日本と韓国の矯正治療の違い | いつもの | 色②色彩検定入り | 68 | 新規 | できた | 1053 |
| 2026-12-01 10:49 | 治したほうがいい症状ランキング | いつもの | 色②色彩検定入り | 68 | 新規 | できた(「枠の幅の直し前」の名前で残した) | 967 |
| 2026-12-01 11:06 | 日本と韓国の矯正治療の違い | いつもの | 色②色彩検定入り | 68_c2b | 作り直し1回目 | できた | 1155 |
| 2026-12-01 11:30ごろ | 治したほうがいい症状ランキング | いつもの | 色②色彩検定入り | 68 | 作り直し1回目 | 書き出し直し(AIなし。枠の幅の直しを入れて描き直した) | - |
| 2026-12-01 12:29 | 日本と韓国の矯正治療の違い | いつもの | 段階A | 70 | 新規 | できた | 1329 |
| 2026-12-01 12:51 | 治したほうがいい症状ランキング | いつもの | 段階A | 70 | 新規 | 失敗(工程8。Geminiの残高切れ) | - |
| 2026-12-01 14:43 | 日本と韓国の矯正治療の違い | いつもの | 段階A | 70_ca2 | 作り直し1回目 | できた | 1066 |
| 2026-12-01 15:00 | 治したほうがいい症状ランキング | いつもの | 段階A | 70_ca2 | 新規 | できた | 1002 |
| 2026-12-01 15:18 | 日本と韓国の矯正治療の違い | いつもの | 段階B | 71_cb | 新規 | できた | 1314 |
| 2026-12-01 15:39 | 治したほうがいい症状ランキング | いつもの | 段階B | 71_cb | 新規 | できた | 1179 |
| 2026-12-01 15:59 | 日本と韓国の矯正治療の違い | いつもの | 段階B＋お辞儀の寄り | 71_cb | 新規 | できた | 1213 |
| 2026-12-02 11:03 | 治したほうがいい症状ランキング | いつもの | 段階B＋お辞儀の寄り | 71_cb | 新規 | できた | 1979 |
| 2026-12-02 11:36 | 日本と韓国の矯正治療の違い | いつもの | 段階B＋お辞儀の寄り＋全体の拡大 | 71_cb | 新規 | 失敗(工程8で止まりました: 工程8に失敗しました) | - |
| 2026-12-02 11:50 | 日本と韓国の矯正治療の違い | いつもの | 段階B＋お辞儀の寄り＋全体の拡大 | 71_cb | 作り直し1回目 | 失敗(工程3で止まりました: AIの呼び出しに失敗しました。少し時間をおいて、もう一度) | - |
| 2026-12-02 11:56 | 日本と韓国の矯正治療の違い | いつもの | 段階B＋お辞儀の寄り＋全体の拡大 | 71_cb | 作り直し2回目 | できた | 1850 |
| 2026-12-02 12:27 | 治したほうがいい症状ランキング | いつもの | 段階B＋お辞儀の寄り＋全体の拡大 | 71_cb | 新規 | できた | 1637 |
| 2026-12-02 16:10 | 治したほうがいい症状ランキング | いつもの | 段階B＋お辞儀の寄り＋全体の拡大 | 71_cb | 作り直し1回目 | できた(工程11から作り直し) | 484 |
| 2026-12-02 21:05 | 日本と韓国の矯正治療の違い | いつもの | 鈴木さんの2パターン(①色は手本の色だけ・②字幕2色と強調は型から) | 72_cb | 新規 | 途中で止めた(工程1。強調の縁を画素から測れなかったので、測り方を直すため) | - |
| 2026-12-02 21:14 | 日本と韓国の矯正治療の違い | いつもの | 鈴木さんの2パターン(①色は手本の色だけ・②字幕2色と強調は型から) | 73_cb | 作り直し1回目 | できた(直接測った色が型に入らない誤りがあったので使わない) | 1704 |
| 2026-12-02 21:42 | 治したほうがいい症状ランキング | いつもの | 鈴木さんの2パターン(①色は手本の色だけ・②字幕2色と強調は型から) | 73_cb | 新規 | 途中で止めた(直接測った色が型に入らない誤りを見つけたため) | - |
| 2026-12-02 21:43 | 日本と韓国の矯正治療の違い | いつもの | 鈴木さんの2パターン(①色は手本の色だけ・②字幕2色と強調は型から) | 74_cb | 作り直し2回目 | 途中で止めた(工程1の後。ふつうの字幕を締めの見た目で測っていたため) | - |
| 2026-12-02 22:42 | 日本と韓国の矯正治療の違い | いつもの | 鈴木さんの2パターン(①色は手本の色だけ・②字幕2色と強調は型から) | 81_cb | 作り直し3回目 | できた(強調の大きさと光に誤りがあったので使わない) | 1553 |
| 2026-12-02 23:08 | 治したほうがいい症状ランキング | いつもの | 鈴木さんの2パターン(①色は手本の色だけ・②字幕2色と強調は型から) | 81_cb | 作り直し1回目 | 途中で止めた(日韓で強調の大きさと光の誤りを見つけたため) | - |
| 2026-12-03 06:49 | 治したほうがいい症状ランキング | いつもの | 鈴木さんの2パターン(①色は手本の色だけ・②字幕2色と強調は型から) | 83_cb | 新規 | 途中で止めた(工程6から。2本を同時に動かし、同じアプリの中でプロジェクトが上書きされたため。工程6の「実行」が押せなかった。Geminiの費用は0) | - |
| 2026-12-03 06:49 | 日本と韓国の矯正治療の違い | いつもの | 鈴木さんの2パターン(①色は手本の色だけ・②字幕2色と強調は型から) | 83_cb | 作り直し4回目 | 途中で止めた(工程6から。2本を同時に動かし、同じアプリの中でプロジェクトが上書きされたため。工程8はネットの一時的なエラー。Geminiの費用は0) | - |
| 2026-12-03 06:54 | 日本と韓国の矯正治療の違い | いつもの | 鈴木さんの2パターン(①色は手本の色だけ・②字幕2色と強調は型から) | 83_cb | 作り直し5回目 | できた(工程6から作り直し) | 1635 |
| 2026-12-03 07:21 | 治したほうがいい症状ランキング | いつもの | 鈴木さんの2パターン(①色は手本の色だけ・②字幕2色と強調は型から) | 83_cb | 作り直し1回目 | 途中で止めた(工程6から・ネットの一時的なエラー「Googleの名前が引けない」・工程8で止まりました: 工程8に失敗しました) | - |
| 2026-12-03 07:31 | 治したほうがいい症状ランキング | いつもの | 鈴木さんの2パターン(①色は手本の色だけ・②字幕2色と強調は型から) | 83_cb | 作り直し2回目 | 途中で止めた(同じネットのエラーが2回続いたので止めた・工程8から・工程8で止まりました: 工程8に失敗しました) | - |
| 2026-12-03 07:35 | 治したほうがいい症状ランキング | いつもの | 鈴木さんの2パターン(①色は手本の色だけ・②字幕2色と強調は型から) | 83_cb | 作り直し3回目 | 途中で止めた(工程6から。型に手本の効果音・BGMが入っていない誤りが見つかり、型を作り直すため) | - |
| 2026-12-03 07:56 | 日本と韓国の矯正治療の違い | いつもの | 鈴木さんの2パターン＋サブタイトルの大きさ・効果音を手本に | 84_cb | 新規 | できた(工程6から作り直し) | 1594 |
| 2026-12-03 08:23 | 治したほうがいい症状ランキング | いつもの | 鈴木さんの2パターン＋サブタイトルの大きさ・効果音を手本に | 84_cb | 新規 | できた(工程6から作り直し) | 925 |
| 2026-12-03 08:38 | 日本と韓国の矯正治療の違い | いつもの | 鈴木さんの2パターン＋サブタイトルの大きさ・効果音を手本に | 84_cb | 作り直し1回目 | できた(工程11から作り直し) | 707 |
| 2026-12-03 09:08 | 日本と韓国の矯正治療の違い | いつもの | パターン①だけ(色は手本の色だけ)＋サブタイトル・効果音 | 84_cb | 新規 | できた(工程6から作り直し) | 1171 |
| 2026-12-03 09:28 | 治したほうがいい症状ランキング | いつもの | パターン①だけ(色は手本の色だけ)＋サブタイトル・効果音 | 84_cb | 新規 | できた(工程6から作り直し) | 1335 |
| 2026-12-03 09:50 | 日本と韓国の矯正治療の違い | いつもの | パターン②だけ(字幕2色と強調は型から)＋サブタイトル・効果音 | 84_cb | 新規 | できた(工程6から作り直し) | 883 |
| 2026-12-03 10:05 | 治したほうがいい症状ランキング | いつもの | パターン②だけ(字幕2色と強調は型から)＋サブタイトル・効果音 | 84_cb | 新規 | できた(工程6から作り直し) | 790 |
| 2026-12-03 17:33 | 治したほうがいい症状ランキング | いつもの | 組み替え後・型の指示文の実験 通常版 | 84_cb | 新規 | できた | 1242 |
| 2026-12-03 17:54 | 日本と韓国の矯正治療の違い | いつもの | 組み替え後・型の指示文の実験 通常版 | 84_cb | 新規 | できた | 1778 |
| 2026-12-03 18:23 | 治したほうがいい症状ランキング | いつもの | 組み替え後・型の指示文の実験 ①場面の絵を外す | 84_cb | 新規 | できた | 1043 |
| 2026-12-03 18:41 | 日本と韓国の矯正治療の違い | いつもの | 組み替え後・型の指示文の実験 ①場面の絵を外す | 84_cb | 新規 | できた | 1280 |
| 2026-12-03 19:02 | 治したほうがいい症状ランキング | いつもの | 組み替え後・型の指示文の実験 ②見た目の行を外す | 84_cb | 新規 | できた | 1186 |
| 2026-12-03 19:22 | 日本と韓国の矯正治療の違い | いつもの | 組み替え後・型の指示文の実験 ②見た目の行を外す | 84_cb | 新規 | できた | 1319 |
| 2026-12-03 19:44 | 治したほうがいい症状ランキング | いつもの | 組み替え後・型の指示文の実験 ①②両方外す | 84_cb | 新規 | できた | 1276 |
| 2026-12-03 20:05 | 日本と韓国の矯正治療の違い | いつもの | 組み替え後・型の指示文の実験 ①②両方外す | 84_cb | 新規 | できた | 1418 |
| 2026-12-03 20:29 | 治したほうがいい症状ランキング | いつもの | 組み替え後・型を作らないver | 84_cb | 新規 | できた | 909 |
| 2026-12-03 20:44 | 日本と韓国の矯正治療の違い | いつもの | 組み替え後・型を作らないver | 84_cb | 新規 | できた | 1078 |
| 2026-12-04 06:37 | 治したほうがいい症状ランキング | 正解 | 組み替え後・正解動画を手本に 通常版 | 84_cb | 新規 | できた | 1968 |
| 2026-12-04 07:10 | 日本と韓国の矯正治療の違い | 正解 | 組み替え後・正解動画を手本に 通常版 | 84_cb | 新規 | できた | 2229 |
| 2026-12-04 08:59 | 治したほうがいい症状ランキング | いつもの | 2回目(完成動画とクセ帳は型が無い時だけ)・型の指示文の実験 通常版 | 84_cb | 作り直し1回目 | できた(工程3から作り直し) | 776 |
| 2026-12-04 09:12 | 日本と韓国の矯正治療の違い | いつもの | 2回目(完成動画とクセ帳は型が無い時だけ)・型の指示文の実験 通常版 | 84_cb | 作り直し1回目 | できた(工程3から作り直し) | 1026 |
| 2026-12-04 09:29 | 治したほうがいい症状ランキング | いつもの | 2回目(完成動画とクセ帳は型が無い時だけ)・型の指示文の実験 ①場面の絵を外す | 84_cb | 作り直し1回目 | できた(工程3から作り直し) | 712 |
| 2026-12-04 09:41 | 日本と韓国の矯正治療の違い | いつもの | 2回目(完成動画とクセ帳は型が無い時だけ)・型の指示文の実験 ①場面の絵を外す | 84_cb | 作り直し1回目 | できた(工程3から作り直し) | 883 |
| 2026-12-04 09:56 | 治したほうがいい症状ランキング | いつもの | 2回目(完成動画とクセ帳は型が無い時だけ)・型の指示文の実験 ②見た目の行を外す | 84_cb | 作り直し1回目 | できた(工程3から作り直し) | 711 |
| 2026-12-04 10:08 | 日本と韓国の矯正治療の違い | いつもの | 2回目(完成動画とクセ帳は型が無い時だけ)・型の指示文の実験 ②見た目の行を外す | 84_cb | 作り直し1回目 | できた(工程3から作り直し) | 884 |
| 2026-12-04 10:22 | 治したほうがいい症状ランキング | いつもの | 2回目(完成動画とクセ帳は型が無い時だけ)・型の指示文の実験 ①②両方外す | 84_cb | 作り直し1回目 | できた(工程3から作り直し) | 773 |
| 2026-12-04 10:35 | 日本と韓国の矯正治療の違い | いつもの | 2回目(完成動画とクセ帳は型が無い時だけ)・型の指示文の実験 ①②両方外す | 84_cb | 作り直し1回目 | できた(工程3から作り直し) | 937 |
| 2026-12-04 10:51 | 治したほうがいい症状ランキング | いつもの | 2回目(完成動画とクセ帳は型が無い時だけ)・型を作らないver | 84_cb | 作り直し1回目 | できた(工程3から作り直し) | 869 |
| 2026-12-04 11:05 | 日本と韓国の矯正治療の違い | いつもの | 2回目(完成動画とクセ帳は型が無い時だけ)・型を作らないver | 84_cb | 作り直し1回目 | できた(工程3から作り直し) | 1318 |
| 2026-12-04 12:08 | 治したほうがいい症状ランキング | いつもの | 3回目(強調は文字スタイル170個から)・型の指示文の実験 通常版 | 84_cb | 作り直し2回目 | できた(工程6から作り直し) | 675 |
| 2026-12-04 12:19 | 日本と韓国の矯正治療の違い | いつもの | 3回目(強調は文字スタイル170個から)・型の指示文の実験 通常版 | 84_cb | 作り直し2回目 | できた(工程6から作り直し) | 907 |
| 2026-12-04 12:34 | 治したほうがいい症状ランキング | いつもの | 3回目(強調は文字スタイル170個から)・型の指示文の実験 ①場面の絵を外す | 84_cb | 作り直し2回目 | できた(工程6から作り直し) | 652 |
| 2026-12-04 12:45 | 日本と韓国の矯正治療の違い | いつもの | 3回目(強調は文字スタイル170個から)・型の指示文の実験 ①場面の絵を外す | 84_cb | 作り直し2回目 | できた(工程6から作り直し) | 966 |
| 2026-12-04 13:01 | 治したほうがいい症状ランキング | いつもの | 3回目(強調は文字スタイル170個から)・型の指示文の実験 ②見た目の行を外す | 84_cb | 作り直し2回目 | できた(工程6から作り直し) | 762 |
| 2026-12-04 13:14 | 日本と韓国の矯正治療の違い | いつもの | 3回目(強調は文字スタイル170個から)・型の指示文の実験 ②見た目の行を外す | 84_cb | 作り直し2回目 | できた(工程6から作り直し) | 863 |
| 2026-12-04 13:28 | 治したほうがいい症状ランキング | いつもの | 3回目(強調は文字スタイル170個から)・型の指示文の実験 ①②両方外す | 84_cb | 作り直し2回目 | できた(工程6から作り直し) | 829 |
| 2026-12-04 13:42 | 日本と韓国の矯正治療の違い | いつもの | 3回目(強調は文字スタイル170個から)・型の指示文の実験 ①②両方外す | 84_cb | 作り直し2回目 | できた(工程6から作り直し) | 924 |
| 2026-12-04 13:58 | 治したほうがいい症状ランキング | いつもの | 3回目(強調は文字スタイル170個から)・型を作らないver | 84_cb | 作り直し2回目 | できた(工程6から作り直し) | 740 |
| 2026-12-04 14:10 | 日本と韓国の矯正治療の違い | いつもの | 3回目(強調は文字スタイル170個から)・型を作らないver | 84_cb | 作り直し2回目 | できた(工程6から作り直し) | 858 |
| 2026-12-04 16:41 | 治したほうがいい症状ランキング | いつもの | 4回目(通常テロップは手本のRGB・強調は文字スタイルそのまま)・型の指示文の実験 通常版 | 84_cb | 作り直し3回目 | できた(工程5から作り直し) | 799 |
| 2026-12-04 16:55 | 日本と韓国の矯正治療の違い | いつもの | 4回目(通常テロップは手本のRGB・強調は文字スタイルそのまま)・型の指示文の実験 通常版 | 84_cb | 作り直し3回目 | できた(工程5から作り直し) | 1025 |
| 2026-12-04 17:12 | 治したほうがいい症状ランキング | いつもの | 4回目(通常テロップは手本のRGB・強調は文字スタイルそのまま)・型の指示文の実験 ①場面の絵を外す | 84_cb | 作り直し3回目 | できた(工程5から作り直し) | 752 |
| 2026-12-04 17:24 | 日本と韓国の矯正治療の違い | いつもの | 4回目(通常テロップは手本のRGB・強調は文字スタイルそのまま)・型の指示文の実験 ①場面の絵を外す | 84_cb | 作り直し3回目 | できた(工程5から作り直し) | 955 |
| 2026-12-04 17:40 | 治したほうがいい症状ランキング | いつもの | 4回目(通常テロップは手本のRGB・強調は文字スタイルそのまま)・型の指示文の実験 ②見た目の行を外す | 84_cb | 作り直し3回目 | できた(工程5から作り直し) | 971 |
| 2026-12-04 17:56 | 日本と韓国の矯正治療の違い | いつもの | 4回目(通常テロップは手本のRGB・強調は文字スタイルそのまま)・型の指示文の実験 ②見た目の行を外す | 84_cb | 作り直し3回目 | できた(工程5から作り直し) | 1127 |
| 2026-12-04 18:15 | 治したほうがいい症状ランキング | いつもの | 4回目(通常テロップは手本のRGB・強調は文字スタイルそのまま)・型の指示文の実験 ①②両方外す | 84_cb | 作り直し3回目 | できた(工程5から作り直し) | 1112 |
| 2026-12-04 18:34 | 日本と韓国の矯正治療の違い | いつもの | 4回目(通常テロップは手本のRGB・強調は文字スタイルそのまま)・型の指示文の実験 ①②両方外す | 84_cb | 作り直し3回目 | できた(工程5から作り直し) | 1064 |
| 2026-12-04 18:52 | 治したほうがいい症状ランキング | いつもの | 4回目(通常テロップは手本のRGB・強調は文字スタイルそのまま)・型を作らないver | 84_cb | 作り直し3回目 | できた(工程5から作り直し) | 1051 |
| 2026-12-04 19:09 | 日本と韓国の矯正治療の違い | いつもの | 4回目(通常テロップは手本のRGB・強調は文字スタイルそのまま)・型を作らないver | 84_cb | 作り直し3回目 | できた(工程5から作り直し) | 1154 |
| 2026-12-04 21:09 | 治したほうがいい症状ランキング | いつもの | 月曜送信用 型なし・A_変更点1だけ | 84_cb | 作り直し(3回目から工程5) | できた(工程5から作り直し) | 977 |
| 2026-12-04 21:26 | 日本と韓国の矯正治療の違い | いつもの | 月曜送信用 型なし・A_変更点1だけ | 84_cb | 作り直し(3回目から工程5) | できた(工程5から作り直し) | 1207 |
| 2026-12-04 21:46 | 治したほうがいい症状ランキング | いつもの | 月曜送信用 型なし・B_変更点2だけ | 84_cb | 作り直し(3回目から工程5) | できた(工程5から作り直し) | 831 |
| 2026-12-04 22:00 | 日本と韓国の矯正治療の違い | いつもの | 月曜送信用 型なし・B_変更点2だけ | 84_cb | 作り直し(3回目から工程5) | できた(工程5から作り直し) | 979 |
| 2026-12-04 22:16 | 治したほうがいい症状ランキング | いつもの | 月曜送信用 型なし・C_両方 | 84_cb | 作り直し(3回目から工程5) | できた(工程5から作り直し) | 1105 |
| 2026-12-04 22:34 | 日本と韓国の矯正治療の違い | いつもの | 月曜送信用 型なし・C_両方 | 84_cb | 作り直し(3回目から工程5) | できた(工程5から作り直し) | 1206 |
| 2026-12-04 22:54 | 治したほうがいい症状ランキング | いつもの | 月曜送信用 型あり通常版・A_変更点1だけ | 84_cb | 作り直し(3回目から工程5) | できた(工程5から作り直し) | 1101 |
| 2026-12-04 23:13 | 日本と韓国の矯正治療の違い | いつもの | 月曜送信用 型あり通常版・A_変更点1だけ | 84_cb | 作り直し(3回目から工程5) | できた(工程5から作り直し) | 1503 |
| 2026-12-04 23:38 | 治したほうがいい症状ランキング | いつもの | 月曜送信用 型あり通常版・B_変更点2だけ | 84_cb | 作り直し(3回目から工程5) | できた(工程5から作り直し) | 1384 |
| 2026-12-05 00:01 | 日本と韓国の矯正治療の違い | いつもの | 月曜送信用 型あり通常版・B_変更点2だけ | 84_cb | 作り直し(3回目から工程5) | できた(工程5から作り直し) | 1630 |
| 2026-12-05 00:28 | 治したほうがいい症状ランキング | いつもの | 月曜送信用 型あり通常版・C_両方 | 84_cb | 作り直し(3回目から工程5) | できた(工程5から作り直し) | 1392 |
| 2026-12-05 00:51 | 日本と韓国の矯正治療の違い | いつもの | 月曜送信用 型あり通常版・C_両方 | 84_cb | 作り直し(3回目から工程5) | できた(工程5から作り直し) | 1687 |
| 2026-12-07 22:39 | 治したほうがいい症状ランキング | いつもの | 12/8 型あり通常版・通常テロップ5色と白縁・強調を絞る | 84 | 新規 | 失敗(工程5から。書き出しの束ねが一時ファイルの片付けで消えていて、書き出しで止まった。5b94f55で直した) | - |
| 2026-12-07 23:00 | 治したほうがいい症状ランキング | いつもの | 12/8 型あり通常版・通常テロップ5色と白縁・強調を絞る | 84 | 作り直し1回目 | 失敗(工程5から。書き出しの束ねが一時ファイルの片付けで消えていて、書き出しで止まった。5b94f55で直した) | - |
| 2026-12-07 23:10 | 治したほうがいい症状ランキング | いつもの | 12/8 型あり通常版・通常テロップ5色と白縁・強調を絞る | 84 | 作り直し2回目 | できた(工程5から作り直し) | 1312 |
| 2026-12-07 23:31 | 日本と韓国の矯正治療の違い | いつもの | 12/8 型あり通常版・通常テロップ5色と白縁・強調を絞る | 84 | 作り直し(3回目から工程5) | できた(工程5から作り直し) | 2098 |
| 2026-12-08 07:55 | 治したほうがいい症状ランキング | いつもの | 12/8 MASAKIさん確認の直し(通常と強調を分けた型・通常テロップの使い分けと色を変える言葉・強調の上限なし・順位・帯なし) | 85 | 作り直し(1208の版から工程2) | できた(工程2から作り直し) | 1578 |
| 2026-12-08 08:21 | 日本と韓国の矯正治療の違い | いつもの | 12/8 MASAKIさん確認の直し(通常と強調を分けた型・通常テロップの使い分けと色を変える言葉・強調の上限なし・順位・帯なし) | 85 | 作り直し(1208の版から工程2) | できた(工程2から作り直し) | 1940 |
| 2026-12-08 08:54 | 治したほうがいい症状ランキング | いつもの | 12/8 MASAKIさん確認の直し・2回目(別の見た目の色の重なりと順位の締めを直した。通常と強調を分けた型・通常テロップの使い分けと色を変える言葉・強調の上限なし・順位・帯なし) | 85 | 作り直し(確認の直し1回目から工程5) | できた(工程5から作り直し) | 963 |
| 2026-12-08 09:10 | 日本と韓国の矯正治療の違い | いつもの | 12/8 MASAKIさん確認の直し・2回目(別の見た目の色の重なりと順位の締めを直した。通常と強調を分けた型・通常テロップの使い分けと色を変える言葉・強調の上限なし・順位・帯なし) | 85 | 作り直し(確認の直し1回目から工程5) | できた(工程5から作り直し) | 1030 |
| 2026-12-08 11:58 | 治したほうがいい症状ランキング | いつもの | 12/8 訂正パターン(通常テロップは水色・白縁だけ。強調の色は意味で決める・比べる物は1つ目青・2つ目赤) | 85 | 作り直し(確認の直し2から工程5) | できた(工程5から作り直し) | 921 |
| 2026-12-08 12:13 | 日本と韓国の矯正治療の違い | いつもの | 12/8 訂正パターン(通常テロップは水色・白縁だけ。強調の色は意味で決める・比べる物は1つ目青・2つ目赤) | 85 | 作り直し(確認の直し2から工程5) | できた(工程5から作り直し) | 1104 |
| 2026-12-09 00:23 | 治したほうがいい症状ランキング | いつもの | 12/8 影は一番下と白縁の角丸(描き方だけ。書き出しだけ作り直し) | 85 | 作り直し(訂正パターンから書き出しだけ) | 書き出したが、アプリが直す前の描き方を覚えたままで、描き方が変わっていなかった(画素が訂正パターンと同じ)。使わない | 1444 |
| 2026-12-09 00:47 | 日本と韓国の矯正治療の違い | いつもの | 12/8 影は一番下と白縁の角丸(描き方だけ。書き出しだけ作り直し) | 85 | 作り直し(訂正パターンから書き出しだけ) | 書き出したが、アプリが直す前の描き方を覚えたままで、描き方が変わっていなかった(画素が訂正パターンと同じ)。使わない | 938 |
| 2026-12-09 01:06 | 治したほうがいい症状ランキング | いつもの | 12/8 影は一番下と白縁の角丸(描き方だけ。書き出しだけ作り直し) | 85 | 作り直し(訂正パターンから書き出しだけ・2回目) | できた(書き出しだけ作り直し。Geminiは使っていない) | 417 |
| 2026-12-09 01:13 | 日本と韓国の矯正治療の違い | いつもの | 12/8 影は一番下と白縁の角丸(描き方だけ。書き出しだけ作り直し) | 85 | 作り直し(訂正パターンから書き出しだけ・2回目) | できた(書き出しだけ作り直し。Geminiは使っていない) | 827 |
| 2026-12-09 08:13 | 治したほうがいい症状ランキング | いつもの | 12/9 タイトルも同じ描き方(描き方だけ。書き出しだけ作り直し) | 85 | 作り直し(訂正パターンから書き出しだけ) | できた(書き出しだけ作り直し。Geminiは使っていない) | 268 |
| 2026-12-09 08:17 | 日本と韓国の矯正治療の違い | いつもの | 12/9 タイトルも同じ描き方(描き方だけ。書き出しだけ作り直し) | 85 | 作り直し(訂正パターンから書き出しだけ) | できた(書き出しだけ作り直し。Geminiは使っていない) | 292 |
| 2026-12-09 22:20 | 治したほうがいい症状ランキング | いつもの | 12/9 パターン1(オブジェクトの影 なし。描き方だけ。書き出しだけ作り直し) | 85 | 作り直し(訂正パターンから書き出しだけ) | できた(書き出しだけ作り直し。Geminiは使っていない) | 258 |
| 2026-12-09 22:25 | 日本と韓国の矯正治療の違い | いつもの | 12/9 パターン1(オブジェクトの影 なし。描き方だけ。書き出しだけ作り直し) | 85 | 作り直し(訂正パターンから書き出しだけ) | できた(書き出しだけ作り直し。Geminiは使っていない) | 287 |
| 2026-12-09 22:30 | 治したほうがいい症状ランキング | いつもの | 12/9 パターン2(オブジェクトの影 あり。描き方だけ。書き出しだけ作り直し) | 85 | 作り直し(訂正パターンから書き出しだけ) | できた(書き出しだけ作り直し。Geminiは使っていない) | 273 |
| 2026-12-09 22:34 | 日本と韓国の矯正治療の違い | いつもの | 12/9 パターン2(オブジェクトの影 あり。描き方だけ。書き出しだけ作り直し) | 85 | 作り直し(訂正パターンから書き出しだけ) | できた(書き出しだけ作り直し。Geminiは使っていない) | 297 |
| 2026-12-10 07:23 | 治したほうがいい症状ランキング | いつもの | 12/10 タイトルの白を直す(灰色に測った白を白に。工程3から) | 85 | 作り直し(訂正パターンから工程3) | できた(工程3から作り直し) | 612 |
| 2026-12-10 07:33 | 日本と韓国の矯正治療の違い | いつもの | 12/10 タイトルの白を直す(灰色に測った白を白に。工程3から) | 85 | 作り直し(訂正パターンから工程3) | できた(工程3から作り直し) | 610 |
| 2026-12-10 22:56 | 治したほうがいい症状ランキング | いつもの | 12/10 手本の黄色い帯を戻す(タイトルの白を直した上に。工程3から) | 85 | 作り直し(訂正パターンから工程3) | できた(工程3から作り直し) | 575 |
| 2026-12-10 23:06 | 治したほうがいい症状ランキング | いつもの | 12/10 パターン2(オブジェクトの影 あり。帯を戻した・白を直した版から書き出しだけ) | 85 | 作り直し(帯・白を直した版から書き出しだけ) | できた(書き出しだけ作り直し) | 283 |
| 2026-12-10 23:11 | 日本と韓国の矯正治療の違い | いつもの | 12/10 パターン2(オブジェクトの影 あり。帯を戻した・白を直した版から書き出しだけ) | 85 | 作り直し(帯・白を直した版から書き出しだけ) | できた(書き出しだけ作り直し) | 302 |
| 2026-12-11 19:32 | この症状病院に | いつもの | 12/11 6タイトル パターン1(オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 21回・約198円) | 1597 |
| 2026-12-11 19:59 | この症状病院に | いつもの | 12/11 6タイトル パターン2(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(パターン1から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 207 |
| 2026-12-11 20:02 | 日本と韓国の矯正治療の違い | いつもの | 12/11 6タイトル パターン1(オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 15回・約79円) | 830 |
| 2026-12-11 20:16 | 日本と韓国の矯正治療の違い | いつもの | 12/11 6タイトル パターン2(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(パターン1から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 302 |
| 2026-12-11 20:21 | 有名人の歯 | いつもの | 12/11 6タイトル パターン1(オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 20回・約186円) | 1288 |
| 2026-12-11 20:43 | 有名人の歯 | いつもの | 12/11 6タイトル パターン2(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(パターン1から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 283 |
| 2026-12-11 20:48 | 治したほうがいい症状ランキング | いつもの | 12/11 6タイトル パターン1(オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 15回・約76円) | 765 |
| 2026-12-11 21:00 | 治したほうがいい症状ランキング | いつもの | 12/11 6タイトル パターン2(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(パターン1から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 313 |
| 2026-12-11 21:05 | 看護師ならわかる | いつもの | 12/11 6タイトル パターン1(オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 21回・約108円) | 914 |
| 2026-12-11 21:21 | 看護師ならわかる | いつもの | 12/11 6タイトル パターン2(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(パターン1から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 92 |
| 2026-12-11 21:22 | ５分でできるインプラント | いつもの | 12/11 6タイトル パターン1(オブジェクトの影 なし) | 85 | 新規 | 失敗(工程3で止まった。Geminiの前払いの残高切れ 402 RESOURCE_EXHAUSTED。型の読み取りも同じ理由で失敗。止まる前にGemini 5回・約50円) | - |
| 2026-12-12 02:18 | ５分でできるインプラント | いつもの | 12/11 6タイトル パターン1(オブジェクトの影 なし) | 85 | 作り直し1回目 | できた(Gemini 16回・約86円。残高を足した後に工程1から) | 1334 |
| 2026-12-12 02:40 | ５分でできるインプラント | いつもの | 12/11 6タイトル パターン2(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(パターン1から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 474 |
| 2026-12-13 06:13 | 日本と韓国の矯正治療の違い | いつもの | 12/13 パターン1・新しい太さ(直し1の影なし＋直し2の細い通常テロップ) | 85 | 作り直し(工程1から) | できた(Gemini 23回・約279円。うち手本の型の測り直し 約174円) | 1309 |
| 2026-12-13 06:35 | 治したほうがいい症状ランキング | いつもの | 12/13 パターン1・新しい太さ(直し1の影なし＋直し2の細い通常テロップ) | 85 | 作り直し(工程1から) | できた(Gemini 22回・約212円) | 1090 |
| 2026-12-13 06:54 | 日本と韓国の矯正治療の違い | いつもの | 12/13 パターン1・前の太さ(通常テロップだけ直し2の前。見比べ用。書き出しだけ) | 85 | 作り直し(新しい太さの版から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 263 |
| 2026-12-13 06:58 | 治したほうがいい症状ランキング | いつもの | 12/13 パターン1・前の太さ(通常テロップだけ直し2の前。見比べ用。書き出しだけ) | 85 | 作り直し(新しい太さの版から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 242 |
| 2026-12-13 07:14 | 日本と韓国の矯正治療の違い | いつもの | 12/13 パターン1・新しい太さ・字幕5か所を音声どおりに(書き出しだけ) | 85 | 作り直し(新しい太さの版から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 268 |
| 2026-12-13 08:05 | 日本と韓国の矯正治療の違い | いつもの | 12/13 パターン1・前の太さ・字幕5か所を音声どおりに(見比べ用。書き出しだけ) | 85 | 作り直し(新しい太さ・字幕直しの版から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 263 |
| 2026-12-13 08:10 | この症状病院に | いつもの | 12/13 4タイトル パターン1・新しい太さ(オブジェクトの影 なし) | 85 | 作り直し(工程1から) | できた(Gemini 18回・約156円。手本の型の測り直しを含む) | 863 |
| 2026-12-13 08:24 | この症状病院に | いつもの | 12/13 4タイトル パターン2・新しい太さ(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(パターン1から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 172 |
| 2026-12-13 08:27 | 有名人の歯 | いつもの | 12/13 4タイトル パターン1・新しい太さ(オブジェクトの影 なし) | 85 | 作り直し(工程1から) | できた(Gemini 23回・約284円。手本の型の測り直しを含む) | 1514 |
| 2026-12-13 08:52 | 有名人の歯 | いつもの | 12/13 4タイトル パターン2・新しい太さ(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(パターン1から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 248 |
| 2026-12-13 08:56 | 看護師ならわかる | いつもの | 12/13 4タイトル パターン1・新しい太さ(オブジェクトの影 なし) | 85 | 作り直し(工程1から) | できた(Gemini 19回・約139円。手本の型の測り直しを含む) | 678 |
| 2026-12-13 09:08 | 看護師ならわかる | いつもの | 12/13 4タイトル パターン2・新しい太さ(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(パターン1から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 82 |
| 2026-12-13 09:09 | ５分でできるインプラント | いつもの | 12/13 4タイトル パターン1・新しい太さ(オブジェクトの影 なし) | 85 | 作り直し(工程1から) | できた(Gemini 22回・約189円。手本の型の測り直しを含む) | 1376 |
| 2026-12-13 09:32 | ５分でできるインプラント | いつもの | 12/13 4タイトル パターン2・新しい太さ(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(パターン1から書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 378 |
| 2026-12-13 13:24 | この症状病院に | いつもの | 12/13 4タイトル パターン1・型の直し(オブジェクトの影 なし) | 85 | 作り直し(工程1から) | できた(Gemini 14回・約103円) | 714 |
| 2026-12-13 13:36 | 有名人の歯 | いつもの | 12/13 4タイトル パターン1・型の直し(オブジェクトの影 なし) | 85 | 作り直し(工程1から) | できた(Gemini 20回・約194円) | 1148 |
| 2026-12-13 13:55 | 看護師ならわかる | いつもの | 12/13 4タイトル パターン1・型の直し(オブジェクトの影 なし) | 85 | 作り直し(工程1から) | できた(Gemini 15回・約95円) | 726 |
| 2026-12-13 14:07 | ５分でできるインプラント | いつもの | 12/13 4タイトル パターン1・型の直し(オブジェクトの影 なし) | 85 | 作り直し(工程1から) | できた(Gemini 18回・約144円) | 986 |
| 2026-12-13 14:25 | この症状病院に | いつもの | 12/13 4タイトル パターン1・直しの所だけやり直し(工程6から・オブジェクトの影 なし) | 85 | 作り直し(工程6から) | できた(工程6から作り直し。Gemini 4回・約36円) | 379 |
| 2026-12-13 14:31 | 有名人の歯 | いつもの | 12/13 4タイトル パターン1・直しの所だけやり直し(工程11から・オブジェクトの影 なし) | 85 | 作り直し(書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 248 |
| 2026-12-13 14:35 | 看護師ならわかる | いつもの | 12/13 4タイトル パターン1・直しの所だけやり直し(工程11から・オブジェクトの影 なし) | 85 | 作り直し(書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 77 |
| 2026-12-13 14:36 | この症状病院に | いつもの | 12/13 4タイトル パターン1・直しの所だけやり直し(工程6から・オブジェクトの影 なし) | 85 | 作り直し(工程6から) | できた(工程6から作り直し。Gemini 4回・約41円) | 342 |
| 2026-12-13 14:43 | 有名人の歯 | いつもの | 12/13 4タイトル パターン1・字幕の改行の直し(書き出しだけ・オブジェクトの影 なし) | 85 | 作り直し(書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 244 |
| 2026-12-13 14:47 | この症状病院に | いつもの | 12/13 4タイトル パターン2・型の直し(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 192 |
| 2026-12-13 14:50 | 有名人の歯 | いつもの | 12/13 4タイトル パターン2・型の直し(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 258 |
| 2026-12-13 14:54 | 看護師ならわかる | いつもの | 12/13 4タイトル パターン2・型の直し(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 81 |
| 2026-12-13 14:56 | ５分でできるインプラント | いつもの | 12/13 4タイトル パターン2・型の直し(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 378 |
| 2026-12-13 15:20 | 看護師ならわかる | いつもの | 12/13 看護師ならわかる パターン1・用語を白い板の中に(工程6から・オブジェクトの影 なし) | 85 | 作り直し(工程6から) | できた(工程6から作り直し。Gemini 2回・約8円) | 162 |
| 2026-12-13 15:23 | 看護師ならわかる | いつもの | 12/13 看護師ならわかる パターン2・用語を白い板の中に(オブジェクトの影 あり。パターン1から書き出しだけ) | 85 | 作り直し(書き出しだけ) | できた(書き出しだけ作り直し。Gemini 0回・0円) | 76 |
| 2026-12-15 14:57 | この症状病院に | いつもの | 12/15 6タイトル パターン1(話す人ごとの色・効果音の11分類・文字スタイルの整理・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 16回・約82.9円)。手本の再現テスト: 3回で、手本と違う所が0になりました | 747 |
| 2026-12-15 15:09 | 日本と韓国の矯正治療の違い | いつもの | 12/15 6タイトル パターン1(話す人ごとの色・効果音の11分類・文字スタイルの整理・オブジェクトの影 なし) | 85 | 新規 | 失敗(Gemini 10回・約175.3円。工程2で止まりました: 手本の再現テストが合っていないので、ここで止めました(6) | - |
| 2026-12-15 15:23 | 有名人の歯 | いつもの | 12/15 6タイトル パターン1(話す人ごとの色・効果音の11分類・文字スタイルの整理・オブジェクトの影 なし) | 85 | 新規 | 途中で止めた(順番を変えるため。内藤さんの指示。Gemini 11回・約207.5円) | - |
| 2026-12-15 15:41 | この症状病院に | いつもの | 12/15 6タイトル パターン1(ネガティブ/ポジティブの分け方・話す人ごとの色・効果音の11分類・文字スタイルの整理・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 16回・約92.2円)。手本の再現テスト: 3回で、手本と違う所が0になりました | 789 |
| 2026-12-15 15:54 | 日本と韓国の矯正治療の違い | いつもの | 12/15 6タイトル パターン1(ネガティブ/ポジティブの分け方・話す人ごとの色・効果音の11分類・文字スタイルの整理・オブジェクトの影 なし) | 85 | 新規 | 途中で止めた(内藤さんの指示。Gemini 10回・約46.6円) | - |
| 2026-12-15 16:19 | 日本と韓国の矯正治療の違い | いつもの | 12/15 6タイトル パターン1(ネガティブ/ポジティブの分け方・話す人ごとの色・効果音の11分類・文字スタイルの整理・オブジェクトの影 なし) | 85 | 作り直し1回目 | 始めてすぐ止めた(内藤さんの指示。Gemini 0回・0円) | - |
| 2026-12-15 16:23 | この症状病院に | いつもの | 12/15 試し1本 パターン1(振り分けは演者だけ・型の用意を工程の前に・止まった時の表示・オブジェクトの影 なし) | 85 | 新規 | できた(この時間のGeminiは、同じアプリで別に動かした分と混ざって合わせて29回・約208.1円。この1本だけの数は分けられない)。手本の再現テスト: 3回で、手本と違う所が0になりました | 1275 |
| 2026-12-15 17:07 | この症状病院に | いつもの | 12/15 この症状 パターン1 1本(型は12/14の物に戻した・振り分けは演者だけ・オブジェクトの影 なし) | 85 | 新規 | できた。手本の再現テスト: 3回で、手本と違う所が0になりました | 564 |
| 2026-12-15 17:31 | この症状病院に | いつもの | 12/15 この症状 パターン1 1本(12/14の型を新しい再現テストで直した型=タイトルの書体 Noto Sans JP・効果音は次のテロップまでにフェードアウト・違い3つは内藤さんの指示で承知・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 17回・約144.1円)。手本の再現テスト: 違う所が3つ残ったまま、承知のうえで進めました(タイトル1行目の字の形(書体)(手本 重なりの良さ0.8以上 / 再現 0.77)、タイトル2行目の字の形(書体)(手本 重なりの良さ0.8以上 / 再現 0.72)、カード2の名前の縁の太さ(手本 8.5px / 再現 5.5px)) | 853 |
| 2026-12-15 17:50 | 治したほうがいい症状ランキング | いつもの | 12/15 パターン1 1本(型を手本から作り直し・厳しい再現テスト・効果音は次のテロップまでにフェードアウト・オブジェクトの影 なし) | 85 | 新規 | 失敗(工程1で止まりました: 手本の再現テストが合っていないので、ここで止めました(4) | - |
| 2026-12-15 18:07 | 日本と韓国の矯正治療の違い | いつもの | 12/15 パターン1 1本(型を手本から作り直し・厳しい再現テスト・効果音は次のテロップまでにフェードアウト・オブジェクトの影 なし) | 85 | 新規 | 失敗(工程1で止まりました: 手本の再現テストが合っていないので、ここで止めました(6) | - |
| 2026-12-15 18:30 | 治したほうがいい症状ランキング | いつもの | 12/15 パターン1 1本(手本から作り直した型・厳しい再現テストの違いは内藤さんの指示で承知・効果音は次のテロップまでにフェードアウト・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 18回・約143.9円。書き出しの部品が開発サーバーの古い物のままで、効果音のフェードアウトは入っていなかった)。手本の再現テスト: 違う所が20つ残ったまま、承知のうえで進めました(タイトル2行目の字の大きさ(手本 描いた字の108% / 再現 100%)、タイトル2行目の幅(手本 80.8% / 再現 76.4%)、字幕の横の位置(手本 中心70.9% / 再現 中心70%)、字幕の字の形(書体)(手本 重なりの良さ0.8以上 | 1131 |
| 2026-12-15 18:49 | 日本と韓国の矯正治療の違い | いつもの | 12/15 パターン1 1本(手本から作り直した型・厳しい再現テストの違いは内藤さんの指示で承知・効果音は次のテロップまでにフェードアウト・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 19回・約131.4円。書き出しの部品が開発サーバーの古い物のままで、効果音のフェードアウトは入っていなかった)。手本の再現テスト: 違う所が12つ残ったまま、承知のうえで進めました(タイトル1行目の字の形(書体)(手本 重なりの良さ0.8以上 / 再現 0.79)、タイトル2行目の縁の色(手本 #212626 / 再現 縁なし)、冒頭のタイトル1行目の字の形(書体)(手本 重なりの良さ0.8以上 / 再現 0.78)、冒頭のタイ | 1028 |
| 2026-12-15 19:24 | 治したほうがいい症状ランキング | いつもの | 12/15 パターン1 1本(ランキングへの指摘の直し=効果音のフェードアウトが書き出しに入る・タイトルの帯を測り直し・テロップは顎先から1cm下・最後の一言の書体 Noto Serif JP。再現テストの違いは承知・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 16回・約95.8円)。手本の再現テスト: 違う所が26つ残ったまま、承知のうえで進めました(タイトル2行目の字の大きさ(手本 描いた字の108% / 再現 100%)、タイトル2行目の幅(手本 80.8% / 再現 76.4%)、字幕の横の位置(手本 中心70.9% / 再現 中心70%)、字幕の字の形(書体)(手本 重なりの良さ0.8以上 | 985 |
| 2026-12-15 23:03 | 日本と韓国の矯正治療の違い | いつもの | 12/15 パターン1 1本(ランキングへの指摘の直しを入れた=効果音のフェードアウトが書き出しに入る・タイトルの帯の測り方・テロップは顎先から1cm下・最後の一言も再現テストで比べる。再現テストの違いは承知・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 16回・約102.9円(型の再現テストの1回・約1.9円は別。確かめ用の道具がブラウザを閉じず、生成の始まりが19:46から23:03まで遅れた))。手本の再現テスト: 違う所が12つ残ったまま、承知のうえで進めました(タイトル1行目の字の形(書体)(手本 重なりの良さ0.8以上 / 再現 0.79)、タイトル2行目の縁の色(手本 #212626 / 再現 縁なし)、冒頭のタイトル1行目の字の形(書体)(手本 重なりの良さ0.8以上 / 再現 0.78)、冒頭のタイ | 861 |
| 2026-12-15 23:17 | 治したほうがいい症状ランキング | いつもの | 12/15 パターン1 1本(指摘直しの1本の工程4から作り直し=字幕の高さを顎先から1cm下にそろえる直しを工程5にも入れた・オブジェクトの影 なし) | 85 | 新規 | できた(工程4から作り直し。Gemini 7回・約55.7円。テロップの高さは段階の名前では1cmだが、12/15の0.5cmへの変更が入った後に作ったので顎先から0.5cm下=46.5%。寄りは強調したテロップの7か所だけ・効果音13個すべてフェードアウト付き)。手本の再現テスト: 違う所が26つ残ったまま、承知のうえで進めました(タイトル2行目の字の大きさ(手本 描いた字の108% / 再現 100%)、タイトル2行目の幅(手本 80.8% / 再現 76.4%)、字幕の横の位置(手本 中心70.9% / 再現 中心70%)、字幕の字の形(書体)(手本 重なりの良さ0.8以上 | 470 |
| 2026-12-15 23:26 | 治したほうがいい症状ランキング | いつもの | 12/15 速度の件・直す前の基準(今のランキングの型・工程ごとの秒数を測る・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 16回・約82.2円。準備46秒・工程2 76秒・工程3 48秒・工程5 110秒・工程6 36秒・工程10 32秒・書き出し231秒)。手本の再現テスト: 違う所が26つ残ったまま、承知のうえで進めました(タイトル2行目の字の大きさ(手本 描いた字の108% / 再現 100%)、タイトル2行目の幅(手本 80.8% / 再現 76.4%)、字幕の横の位置(手本 中心70.9% / 再現 中心70%)、字幕の字の形(書体)(手本 重なりの良さ0.8以上 | 605 |
| 2026-12-15 23:49 | 治したほうがいい症状ランキング | いつもの | 12/15 速度の件・並列化の後(書き出しを同時4コマ・Geminiを同時3件・工程2の顔を同時に測る。同じランキングの型・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 16回・約89.3円。工程2 28秒・書き出し116秒。3位の項目の見出しの字幕が「八重歯は2位　出っ歯」とまとまり、3位の絵が入らなかった)。手本の再現テスト: 違う所が26つ残ったまま、承知のうえで進めました(タイトル2行目の字の大きさ(手本 描いた字の108% / 再現 100%)、タイトル2行目の幅(手本 80.8% / 再現 76.4%)、字幕の横の位置(手本 中心70.9% / 再現 中心70%)、字幕の字の形(書体)(手本 重なりの良さ0.8以上 | 512 |
| 2026-12-15 23:59 | 治したほうがいい症状ランキング | いつもの | 12/15 速度の件・並列化の後の2本目(1本目でランキングの3位の絵が抜けたので、揺れか確かめる。同じランキングの型・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 15回・約91.3円(手本のクセのメモを使い回し)。工程2 112秒(顔の問い合わせ1回が返らず聞き直し)。画像12枚)。手本の再現テスト: 違う所が26つ残ったまま、承知のうえで進めました(タイトル2行目の字の大きさ(手本 描いた字の108% / 再現 100%)、タイトル2行目の幅(手本 80.8% / 再現 76.4%)、字幕の横の位置(手本 中心70.9% / 再現 中心70%)、字幕の字の形(書体)(手本 重なりの良さ0.8以上 | 554 |
| 2026-12-16 00:10 | 治したほうがいい症状ランキング | いつもの | 12/15 速度の件・顔の測りを同じ動画なら使い回す(並列化の後・同じランキングの型・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 9回・約81.3円(同じ時間に、絵選び・誤字探しのモデルの見比べで別に24回・約58.8円)。工程2 1.5秒(保存した顔の値を使った)・全体435秒)。手本の再現テスト: 違う所が26つ残ったまま、承知のうえで進めました(タイトル2行目の字の大きさ(手本 描いた字の108% / 再現 100%)、タイトル2行目の幅(手本 80.8% / 再現 76.4%)、字幕の横の位置(手本 中心70.9% / 再現 中心70%)、字幕の字の形(書体)(手本 重なりの良さ0.8以上 | 435 |
| 2026-12-16 00:18 | 治したほうがいい症状ランキング | いつもの | 12/15 速度の件・枠の絵選びを速いモデルに(並列化・顔の使い回しの後・同じランキングの型・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 10回・約85.7円。速いモデルの絵選びが18.8秒で、重いモデル(7.5〜9.6秒)より遅かったので、この直しは戻した)。手本の再現テスト: 違う所が26つ残ったまま、承知のうえで進めました(タイトル2行目の字の大きさ(手本 描いた字の108% / 再現 100%)、タイトル2行目の幅(手本 80.8% / 再現 76.4%)、字幕の横の位置(手本 中心70.9% / 再現 中心70%)、字幕の字の形(書体)(手本 重なりの良さ0.8以上 | 507 |
| 2026-12-16 01:07 | 看護師ならわかる | いつもの | 12/16 パターン1 1本(看護師の型に縦に積んだ2つの箱・札・問題の番号を足した後・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 16回・約124.1円。工程2 115.7秒(初めての動画で顔を測った)・工程10でAIの返事が遅く止まり5分待って押し直し 620.6秒。1問目の箱が空・5問目の下の箱に「分かる方は」・字幕が上の箱の後ろに隠れた)。手本の再現テスト: 違う所が5つ残ったまま、承知のうえで進めました(「転倒と書かれた赤い丸の印・浮腫と書かれた赤い丸の印など」(横50%・縦75%)は手本の4場面に出ているのに、型に入れ物が無い、字幕の文言(手本 選んだ場面に、ふつうの字幕が出ていない / 再現 -)、カード1の名前の字の大きさ(手本 描いた字の104 | 945 |
| 2026-12-16 01:24 | 看護師ならわかる | いつもの | 12/16 パターン1 1本(縦の箱の1本の工程6から作り直し=札と1問目の言葉が同じ字幕でも残す・言っていない意味は箱を空に・オブジェクトの影 なし) | 85 | 新規 | できた(Gemini 3回・約19.7円。1問目の箱に「DM」「糖尿病」・5問目は上の箱「IM」・下の箱は空)(工程6から作り直し)。手本の再現テスト: 違う所が5つ残ったまま、承知のうえで進めました(「転倒と書かれた赤い丸の印・浮腫と書かれた赤い丸の印など」(横50%・縦75%)は手本の4場面に出ているのに、型に入れ物が無い、字幕の文言(手本 選んだ場面に、ふつうの字幕が出ていない / 再現 -)、カード1の名前の字の大きさ(手本 描いた字の104 | 136 |
| 2026-12-16 07:50 | 看護師ならわかる | いつもの | 12/16 パターン1 1本(縦の箱2の工程6から作り直し=箱が出ている間は字幕を描かない・最後の話題の後に箱を消す・オブジェクトの影 なし) | 85 | 新規 | 失敗(工程6から・ENOENT: no such file or directory, copyf) | - |
| 2026-12-16 07:57 | 看護師ならわかる | いつもの | 12/16 パターン1 1本(縦の箱2の工程6から作り直し=箱が出ている間は字幕を描かない・最後の話題の後に箱を消す・オブジェクトの影 なし) | 85 | 作り直し1回目 | 失敗(工程6から・ENOENT: no such file or directory, copyf) | - |
| 2026-12-16 08:03 | 看護師ならわかる | いつもの | 12/16 パターン1 1本(縦の箱2の工程6から作り直し=箱が出ている間は字幕を描かない・最後の話題の後に箱を消す・オブジェクトの影 なし) | 85 | 作り直し2回目 | 書き出しはできた・写しで失敗(素材のフォルダーが「1119ツール生成動画」から「手本動画が違う動画」に名前が変わっていて、出し先が無かった。書き出した動画を手で新しい場所の生成動画へ写した。3回合わせて Gemini 9回・約40.7円。箱が出ている間は字幕なし・最後の問題の後に箱が消える) | - |
| 2026-12-16 18:22 | このワードが出たら要注意な歯医者さん | いつもの | 12/16 パターン1 1本(6タイトルの型を再現テストで違う所0にした後) | 85 | 新規 | 失敗(工程1で止まりました: 手本の再現テストが合っていないので、ここで止めました(3)(Gemini 11回・約189.4円・再現テストで止まるまで。新しい型を手本から測った分を含む) | - |
| 2026-12-16 18:32 | この症状病院に | いつもの | 12/16 パターン1 1本(6タイトルの型を再現テストで違う所0にした後) | 85 | 新規 | できた。手本の再現テスト: 3回で、手本と違う所が0になりました(Gemini 15回・約77円) | 547 |
| 2026-12-16 18:41 | 日本と韓国の矯正治療の違い | いつもの | 12/16 パターン1 1本(6タイトルの型を再現テストで違う所0にした後) | 85 | 新規 | できた。手本の再現テスト: 4回で、手本と違う所が0になりました(Gemini 17回・約86.2円) | 692 |
| 2026-12-16 18:52 | 有名人の歯 | いつもの | 12/16 パターン1 1本(6タイトルの型を再現テストで違う所0にした後) | 85 | 新規 | できた。手本の再現テスト: 4回で、手本と違う所が0になりました(Gemini 16回・約89.8円) | 844 |
| 2026-12-16 19:07 | 歯が欠けやすくなるNG習慣 | いつもの | 12/16 パターン1 1本(6タイトルの型を再現テストで違う所0にした後) | 85 | 新規 | 失敗(工程1で止まりました: 手本の再現テストが合っていないので、ここで止めました(5)(Gemini 10回・約185.3円・再現テストで止まるまで。新しい型を手本から測った分を含む) | - |
| 2026-12-16 19:17 | 治したほうがいい症状ランキング | いつもの | 12/16 パターン1 1本(6タイトルの型を再現テストで違う所0にした後) | 85 | 新規 | できた。手本の再現テスト: 5回で、手本と違う所が0になりました(Gemini 10回・約96.1円) | 570 |
| 2026-12-16 19:26 | 看護師ならわかる | いつもの | 12/16 パターン1 1本(6タイトルの型を再現テストで違う所0にした後) | 85 | 新規 | できた。手本の再現テスト: 3回で、手本と違う所が0になりました(Gemini 7回・約38.2円) | 250 |
| 2026-12-16 19:30 | ５分でできるインプラント | いつもの | 12/16 パターン1 1本(6タイトルの型を再現テストで違う所0にした後) | 85 | 新規 | できた。手本の再現テスト: 3回で、手本と違う所が0になりました(Gemini 16回・約85.2円) | 1024 |
| 2026-12-16 20:04 | このワードが出たら要注意な歯医者さん | いつもの | 12/16 パターン1 1本(新しい2タイトル・再現テストの違いを承知で進んだ) | 85 | 新規 | できた。手本の再現テスト: 違う所が9つ残ったまま、承知のうえで進めました(タイトルの消える時(手本 78.4秒で消える / 再現 最後まで出ている)、字幕の横の位置(手本 中心66.6% / 再現 中心65.2%)、字幕の縦の位置(手本 中心46.9% / 再現 中心46.2%)、字幕の字の大きさ(手本 描いた字の96% /(Gemini 17回・約116.7円) | 685 |
| 2026-12-16 20:15 | 歯が欠けやすくなるNG習慣 | いつもの | 12/16 パターン1 1本(新しい2タイトル・再現テストの違いを承知で進んだ) | 85 | 新規 | できた。手本の再現テスト: 違う所が20つ残ったまま、承知のうえで進めました(タイトル1行目の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.47(0.5以上で同じ字))、枠3の右の辺(手本 36.9% / 再現 36%)、枠4の右の辺(手本 36.9% / 再現 36%)、枠1の番号の横の位置(手本 中心2(Gemini 19回・約115.5円) | 703 |
| 2026-12-16 21:02 | このワードが出たら要注意な歯医者さん | いつもの | 12/16 パターン1 1本(新しい2タイトルの型を再現テストで違う所0にした後) | 85 | 新規 | できた。手本の再現テスト: 3回で、手本と違う所が0になりました(Gemini 10回・約77.3円) | 683 |
| 2026-12-16 21:13 | 歯が欠けやすくなるNG習慣 | いつもの | 12/16 パターン1 1本(新しい2タイトルの型を再現テストで違う所0にした後) | 85 | 新規 | できた。手本の再現テスト: 4回で、手本と違う所が0になりました(Gemini 11回・約112.1円) | 803 |
| 2026-12-16 22:22 | このワードが出たら要注意な歯医者さん | いつもの | 12/17 鈴木さんへの再送 1本(字幕を顔と画面の物に重ねない直しの後・型は違う所0の保存から) | 85 | 新規 | できた。手本の再現テスト: 3回で、手本と違う所が0になりました(Gemini 10回・約86円) | 739 |
| 2026-12-16 22:34 | 日本と韓国の矯正治療の違い | いつもの | 12/17 鈴木さんへの再送 1本(字幕を顔と画面の物に重ねない直しの後・型は違う所0の保存から) | 85 | 新規 | できた。手本の再現テスト: 4回で、手本と違う所が0になりました(Gemini 8回・約42円。工程3が40分で終わらず開き直し1回) | 3408 |
| 2026-12-16 23:31 | 有名人の歯 | いつもの | 12/17 鈴木さんへの再送 1本(字幕を顔と画面の物に重ねない直しの後・型は違う所0の保存から) | 85 | 新規 | できた。手本の再現テスト: 4回で、手本と違う所が0になりました(Gemini 9回・約73円) | 488 |
| 2026-12-16 23:39 | 歯が欠けやすくなるNG習慣 | いつもの | 12/17 鈴木さんへの再送 1本(字幕を顔と画面の物に重ねない直しの後・型は違う所0の保存から) | 85 | 新規 | できた。手本の再現テスト: 4回で、手本と違う所が0になりました(Gemini 11回・約105円) | 567 |
| 2026-12-16 23:49 | 治したほうがいい症状ランキング | いつもの | 12/17 鈴木さんへの再送 1本(字幕を顔と画面の物に重ねない直しの後・型は違う所0の保存から) | 85 | 新規 | できた。手本の再現テスト: 5回で、手本と違う所が0になりました(Gemini 10回・約88円) | 490 |
| 2026-12-17 09:09 | この症状病院に | いつもの | 12/17 鈴木さんへの再送 1本(字幕を顔と画面の物に重ねない直しの後・型は違う所0の保存から・8本そろえる分) | 85 | 新規 | できた。手本の再現テスト: 3回で、手本と違う所が0になりました(Gemini 9回・約79円) | 412 |
| 2026-12-17 09:16 | 看護師ならわかる | いつもの | 12/17 鈴木さんへの再送 1本(字幕を顔と画面の物に重ねない直しの後・型は違う所0の保存から・8本そろえる分) | 85 | 新規 | できた。手本の再現テスト: 3回で、手本と違う所が0になりました(Gemini 7回・約32円) | 222 |
| 2026-12-17 09:20 | ５分でできるインプラント | いつもの | 12/17 鈴木さんへの再送 1本(字幕を顔と画面の物に重ねない直しの後・型は違う所0の保存から・8本そろえる分) | 85 | 新規 | できた。手本の再現テスト: 3回で、手本と違う所が0になりました(Gemini 9回・約84円) | 547 |
| 2026-12-18 00:19 | 有名人の歯 | いつもの | 12/18 見比べの直しの後の作り直し(関係する5本) | 85 | 新規 | できた(工程2から作り直し)。手本の再現テスト: 4回で、手本と違う所が0になりました。この型には、直っていない悪い所が1件あります(6.7秒ごろ、下を向いた顔に字幕が重なる(顔の位置を1つで持っていたため))。見比べ: 6.2・6.7秒の字幕が縦約52%→約62%に下がり、うつむいた顔の下に出た。工程10の字幕と顔は合格。字幕と声は合わない27/56(ずれ2)(Gemini 97回・約83.3円) | 1017 |
| 2026-12-18 00:36 | 日本と韓国の矯正治療の違い | いつもの | 12/18 見比べの直しの後の作り直し(関係する5本) | 85 | 新規 | できた(工程2から作り直し)。手本の再現テスト: 違う所が2つ残ったまま、承知のうえで進めました(カードの大きさのそろいのカード2とカード1の幅の差(手本 0.9% / 再現 0%)、カード1の名前の縦の位置(手本 中心78.8% / 再現 中心78%))。この型には、直っていない悪い所が2件あります(日本と韓国のカードの大きさがそろわない(日本 。見比べ: カードは幅362・361pxでそろったが、上の辺は日本58.9%・韓国60.2%、高さ381・366pxのまま(手本は2枚とも423×408px・上60.3%)。字幕と声は合わない24/62(ずれ1)。前回は28個のうち合う0(Gemini 108回・約93.7円) | 963 |
| 2026-12-18 00:52 | このワードが出たら要注意な歯医者さん | いつもの | 12/18 見比べの直しの後の作り直し(関係する5本) | 85 | 新規 | できた(工程2から作り直し)。手本の再現テスト: 3回で、手本と違う所が0になりました。この型には、直っていない悪い所が4件あります(枠の中の歯のイラストが出ない(4枠とも空) / 強調の赤枠が黒枠より左にずれて、二重に見える / タイトルの文字が白い帯からはみ出す ほか)。見比べ: 赤い枠が黒い枠と重なった・4枠とも作った絵が入った・タイトルは帯の中に収まった。枠の名前は Kosugi Maru のまま(細め400 0.87・Kosugi Maru 0.92)。字幕と声は合わない57/95(ずれ2)(Gemini 157回・約167.7円。うち作った絵4枚 約53.7円は1Mトークン60ドルの見積もり) | 1050 |
| 2026-12-18 01:10 | 歯が欠けやすくなるNG習慣 | いつもの | 12/18 見比べの直しの後の作り直し(関係する5本) | 85 | 新規 | できた(工程2から作り直し)。手本の再現テスト: 4回で、手本と違う所が0になりました。この型には、直っていない悪い所が1件あります(枠のアイコン・写真が出ない(1つ目の枠がいつも空、手本の口元の写真が出ない))。見比べ: 4枠とも作った絵が入った(枠1も)。工程10の絵の確かめで「硬いもの」の絵(金づちで叩かれた歯)は合わない。字幕と声は合わない62/90(ずれ2)(Gemini 151回・約174.1円。うち作った絵4枚 約51.1円は見積もり) | 1025 |
| 2026-12-18 01:27 | 治したほうがいい症状ランキング | いつもの | 12/18 見比べの直しの後の作り直し(関係する5本) | 85 | 新規 | できた(工程2から作り直し)。手本の再現テスト: 5回で、手本と違う所が0になりました。この型には、直っていない悪い所が4件あります(「圧倒的に1位」の強調が出る時、1つ目の枠が空 / 字幕の1つだけ白字に黒ふちで、ほかと違う / 空の1つ目の枠が顔の左端に重なる ほか)。見比べ: 「圧倒的に1位」(40.9秒)で開咬の絵が1位の枠へ入った。「5位にしますか」(31.3秒)でも5位の枠へ入った。顔は枠の列にかからなくなった。字幕と声は合わない34/67(ずれ7)(Gemini 116回・約104.4円) | 1010 |
| 2026-12-20 08:46 | 看護師ならわかる | いつもの | 12/20 全8タイトル(案2・案3の字幕の区切り・型の2回読み・絵の確かめと作り直し) | 85 | 新規 | できた(工程2から作り直し)。手本の再現テスト: 3回で、手本と違う所が0になりました。字幕と声は合わない2/9(時刻のずれ0)(Gemini 23回・約49.3円) | 255 |
| 2026-12-20 08:51 | この症状病院に | いつもの | 12/20 全8タイトル(案2・案3の字幕の区切り・型の2回読み・絵の確かめと作り直し) | 85 | 新規 | できた(工程2から作り直し)。手本の再現テスト: 2回で、手本と違う所が0になりました。この型には、直っていない悪い所が2件あります(カードの絵が小さく上に寄り、下半分が空く(手本は真ん中に大きく) / 胸の痛み・片側の手足の絵が見出しと合わない、体調悪化の絵が無い)。工程6 置く前の絵の確かめ: 5枚のうち合わない1枚(「胸の痛み」の棚の絵)→作り直した絵にした。字幕と声は合わない3/31(時刻のずれ0)(Gemini 74回・約106.5円。うち作った絵2枚) | 481 |
| 2026-12-20 09:02 | 日本と韓国の矯正治療の違い | いつもの | 12/20 全8タイトル(案2・案3の字幕の区切り・型の2回読み・絵の確かめと作り直し) | 85 | 新規 | できた(工程2から作り直し)。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(カードの大きさのそろいのカード2とカード1の幅の差(手本 -0.8% / 再現 0%))。この型には、直っていない悪い所が3件あります(日本と韓国のカードの大きさがそろわない(日本 349×392・韓国 344×366、下端はそろう) / 字幕と声が合。工程6 置く前の絵の確かめ: 2枚とも合う。字幕と声は合わない45/63(時刻のずれ6)(Gemini 115回・約142.9円) | 727 |
| 2026-12-20 09:14 | ５分でできるインプラント | いつもの | 12/20 全8タイトル(案2・案3の字幕の区切り・型の2回読み・絵の確かめと作り直し) | 85 | 新規 | できた(工程2から作り直し)。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(タイトル2行目の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.44(0.5以上で同じ字)))。字幕と声は合わない25/53(時刻のずれ3)(Gemini 94回・約122.9円) | 723 |
| 2026-12-20 09:26 | 治したほうがいい症状ランキング | いつもの | 12/20 全8タイトル(案2・案3の字幕の区切り・型の2回読み・絵の確かめと作り直し) | 85 | 新規 | できた(工程2から作り直し)。手本の再現テスト: 違う所が2つ残ったまま、承知のうえで進めました(字幕の字の大きさ(手本 描いた字の104% / 再現 100%)、枠2の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.48(0.5以上で同じ字)))。この型には、直っていない悪い所が1件あります(開咬・小さい歯の絵が見出しと合。工程6 置く前の絵の確かめ: 6枚のうち合わない1枚(「開咬」の棚の絵)→作り直した絵にした。字幕と声は合わない28/63(時刻のずれ1)(Gemini 117回・約116.0円。うち作った絵1枚) | 768 |
| 2026-12-20 09:39 | このワードが出たら要注意な歯医者さん | いつもの | 12/20 全8タイトル(案2・案3の字幕の区切り・型の2回読み・絵の確かめと作り直し) | 85 | 新規 | できた(工程2から作り直し)。手本の再現テスト: 違う所が6つ残ったまま、承知のうえで進めました(枠2の下の辺(手本 48.5% / 再現 47.9%)、枠3の上の辺(手本 50.5% / 再現 49.9%)、枠3の下の辺(手本 60.5% / 再現 63.6%)、枠4の番号の縦の位置(手本 中心72% / 再現 中心72.6%)、枠1の名前の縦の。工程6 置く前の絵の確かめ: 3枚とも合う。字幕と声は合わない54/91(時刻のずれ1)(Gemini 148回・約108.6円) | 685 |
| 2026-12-20 09:50 | 歯が欠けやすくなるNG習慣 | いつもの | 12/20 全8タイトル(案2・案3の字幕の区切り・型の2回読み・絵の確かめと作り直し) | 85 | 新規 | できた(工程2から作り直し)。手本の再現テスト: 違う所が4つ残ったまま、承知のうえで進めました(枠1の下の辺(手本 28.6% / 再現 30.5%)、枠2の上の辺(手本 30.6% / 再現 32.5%)、枠2の下の辺(手本 43.5% / 再現 45.6%)、枠3の上の辺(手本 45.5% / 再現 47.6%))。この型には、直っていない悪。工程6 置く前の絵の確かめ: 4枚のうち合わない2枚(「固いもの」→作り直した絵、「炭酸」→作り直しも合わず項目名の文字)。字幕と声は合わない43/81(時刻のずれ1)(Gemini 141回・約121.2円。うち作った絵2枚) | 730 |
| 2026-12-20 10:02 | 有名人の歯 | いつもの | 12/20 全8タイトル(案2・案3の字幕の区切り・型の2回読み・絵の確かめと作り直し) | 85 | 新規 | できた(工程2から作り直し)。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(タイトル1行目の字の形(書体)(手本 重なりの良さ0.8以上 / 再現 0.79))。字幕と声は合わない32/43(時刻のずれ9)(Gemini 77回・約94.9円) | 637 |
| 2026-12-21 18:49 | このワードが出たら要注意な歯医者さん | いつもの | 12/21 鈴木さんの3点の直し(字幕を動かさず物に重なる時だけ縮める・強調の色・悪い物の項目名はネガティブ)・型を育てる形 | 85 | 新規 | できた(工程6から作り直し)。手本の再現テスト: 違う所が6つ残ったまま、承知のうえで進めました(枠2の下の辺(手本 48.5% / 再現 47.9%)、枠3の上の辺(手本 50.5% / 再現 49.9%)、枠3の下の辺(手本 60.5% / 再現 63.6%)、枠4の番号の縦の位置(手本 中心72% / 再現 中心72.6%)、枠1の名前の縦の。字幕のずらし0・縮め0。強調はネガティブ6・ポジティブ4(文字スタイル56・86)。5.4・70.0秒の字幕は、まだ大きな絵の上の端に触れていた(Gemini 101回・約42.5円) | 868 |
| 2026-12-21 19:04 | 歯が欠けやすくなるNG習慣 | いつもの | 12/21 鈴木さんの3点の直し(字幕を動かさず物に重なる時だけ縮める・強調の色・悪い物の項目名はネガティブ)・型を育てる形 | 85 | 新規 | できた(工程6から作り直し)。手本の再現テスト: 違う所が4つ残ったまま、承知のうえで進めました(枠1の下の辺(手本 28.6% / 再現 30.5%)、枠2の上の辺(手本 30.6% / 再現 32.5%)、枠2の下の辺(手本 43.5% / 再現 45.6%)、枠3の上の辺(手本 45.5% / 再現 47.6%))。この型には、直っていない悪。字幕のずらし0・縮め0。強調6個ともネガティブ(文字スタイル58。赤)。16.3秒の字幕は大きな絵に重ならなくなった(Gemini 95回・約58.7円。うち作った絵1枚) | 711 |
| 2026-12-21 19:16 | 有名人の歯 | いつもの | 12/21 鈴木さんの3点の直し(字幕を動かさず物に重なる時だけ縮める・強調の色・悪い物の項目名はネガティブ)・型を育てる形 | 85 | 新規 | できた(工程6から作り直し)。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(タイトル1行目の字の形(書体)(手本 重なりの良さ0.8以上 / 再現 0.79))。字幕のずらし0(前は12個)。20〜24秒も字幕は約52%のまま。強調6個ともポジティブ(文字スタイル77)(Gemini 46回・約29.7円) | 763 |
| 2026-12-21 19:31 | このワードが出たら要注意な歯医者さん | いつもの | 12/21 鈴木さんの3点の直し(2回目: 縮めても重なる時は短い間だけ出る大きな絵を動かす・字幕の見積もりに縁の分) | 85 | 新規 | できた(工程6から作り直し)。手本の再現テスト: 違う所が6つ残ったまま、承知のうえで進めました(枠2の下の辺(手本 48.5% / 再現 47.9%)、枠3の上の辺(手本 50.5% / 再現 49.9%)、枠3の下の辺(手本 60.5% / 再現 63.6%)、枠4の番号の縦の位置(手本 中心72% / 再現 中心72.6%)、枠1の名前の縦の。項目を言った時の大きな絵3つを61%→62.4%へ動かした(字幕は動かさない)。5.4・26.0・70.0秒の字幕と大きな絵は離れた(すき間は1%ほど)。強調7個ともネガティブ(文字スタイル56)(Gemini 101回・約48.1円) | 490 |
| 2026-12-22 14:41 | 歯が欠けやすくなるNG習慣 | いつもの | 12/22 指示4つの組み込み後(工程3から) | 85 | 新規 | 止めた(工程9まで進んだ所で、11分類の音だけにする直しを先に入れるため。ピースさんの指示。動画はできていない)(Gemini 141回・約159円) | - |
| 2026-12-22 14:57 | 歯が欠けやすくなるNG習慣 | いつもの | 12/22 指示4つと11分類の音だけの組み込み後(工程3から) | 85 | 新規 | 止めた(工程5の始まり。MASAKIさんの指示で「治したほうがいい症状ランキング」を先に作るため。動画はできていない)(Gemini 49回・約91円) | - |
| 2026-12-22 15:03 | 治したほうがいい症状ランキング | いつもの | 12/22 指示4つと11分類の音だけの組み込み後(工程3から) | 85 | 新規 | できた(工程3から作り直し)。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(枠2の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.48(0.5以上で同じ字)))。この型には、直っていない悪い所が1件あります(開咬・小さい歯の絵が見出しと合わない(絵の確かめで食い違い))(Gemini 132回・約164円) | 1108 |
| 2026-12-22 15:21 | 歯が欠けやすくなるNG習慣 | いつもの | 12/22 指示4つと11分類の音だけの組み込み後(工程3から) | 85 | 新規 | できた(工程3から作り直し)。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(枠1の名前の字の大きさ(手本 描いた字の105% / 再現 100%))。この型には、直っていない悪い所が1件あります(作った「硬いもの」の絵(金づちで叩かれてひびが入った歯)が、工程10の確かめで項目の言葉に合わないと出た)(Gemini 144回・約161円) | 717 |
| 2026-12-22 15:33 | このワードが出たら要注意な歯医者さん | いつもの | 12/22 指示4つと11分類の音だけの組み込み後(工程3から) | 85 | 新規 | できた(工程3から作り直し)。手本の再現テスト: 違う所が3つ残ったまま、承知のうえで進めました(枠2の番号の横の位置(手本 中心22.6% / 再現 中心18.7%)、枠3の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.39(0.5以上で同じ字))、枠4の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良(Gemini 160回・約141円) | 874 |
| 2026-12-22 15:48 | 有名人の歯 | いつもの | 12/22 指示4つと11分類の音だけの組み込み後(工程3から) | 85 | 新規 | できた(工程3から作り直し)。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(タイトル1行目の字の形(書体)(手本 重なりの良さ0.8以上 / 再現 0.79))(Gemini 88回・約167円) | 767 |
| 2026-12-22 16:14 | 治したほうがいい症状ランキング | いつもの | 12/22 開咬の絵を決めた絵にして工程6から作り直し | 85 | 新規 | できた(工程6から作り直し)。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(枠2の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.48(0.5以上で同じ字)))。この型には、直っていない悪い所が1件あります(開咬・小さい歯の絵が見出しと合わない(絵の確かめで食い違い))(Gemini 77回・約42円) | 466 |
| 2026-12-22 17:36 | 歯が欠けやすくなるNG習慣 | いつもの | 12/22 型の保存の直し・あとどれくらい・字幕を光らせない後(工程1から) | 85 | 新規 | できた。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(枠1の名前の字の大きさ(手本 描いた字の105% / 再現 100%))。この型には、直っていない悪い所が1件あります(作った「硬いもの」の絵(金づちで叩かれてひびが入った歯)が、工程10の確かめで項目の言葉に合わないと出た)(Gemini 169回・約558円。うち作った絵1枚。この20分のGeminiの数を全部足した物で、同じ時間にローカルで別の作業をしていた場合はそれも入っている) | 1136 |
| 2026-12-22 18:00 | 歯が欠けやすくなるNG習慣 | いつもの | 12/22 鈴木さん動画一覧のカットと完成動画(工程1から) | 85 | 新規 | 失敗(工程1で止まりました: 手本の再現テストが合っていないので、ここで止めました(1回試して、違う所が4つ残った。枠3の下の辺・枠4の上の辺・枠2の番号の字の色・枠3の番号の字の大きさ))(Gemini 3回・約79円) | 758 |
| 2026-12-23 07:55 | 歯が欠けやすくなるNG習慣 | いつもの | 12/23 高速化(flashの列・書き出し8コマ)と字幕と声の確かめ方の直しの後(工程1から) | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました。この型には、直っていない悪い所が1件あります(作った「硬いもの」の絵(金づちで叩かれてひびが入った歯)が、工程10の確かめで項目の言葉に合わないと出た)(Gemini 139回・約115円) | 973 |
| 2026-12-23 08:12 | 歯が欠けやすくなるNG習慣 | いつもの | 12/23 書き出しの同時の数を4に戻して書き出しだけ(AIなし) | 85 | 新規 | できた(書き出しだけ作り直し)。手本の再現テスト: 1回で、手本と違う所が0になりました。この型には、直っていない悪い所が1件あります(作った「硬いもの」の絵(金づちで叩かれてひびが入った歯)が、工程10の確かめで項目の言葉に合わないと出た)(Gemini 0回・0円) | 173 |
| 2026-12-23 08:16 | 歯が欠けやすくなるNG習慣 | いつもの | 12/23 高速化2(flashの列24件・読みを同時に・書き出し4コマ)の後(工程1から) | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました。この型には、直っていない悪い所が1件あります(作った「硬いもの」の絵(金づちで叩かれてひびが入った歯)が、工程10の確かめで項目の言葉に合わないと出た)(Gemini 146回・約132円) | 612 |
| 2026-12-23 08:28 | 歯が欠けやすくなるNG習慣 | いつもの | 12/23 高速化3(先にアップロード・読みを分けて同時に)の後(工程1から) | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました。この型には、直っていない悪い所が1件あります(作った「硬いもの」の絵(金づちで叩かれてひびが入った歯)が、工程10の確かめで項目の言葉に合わないと出た)(Gemini 150回・約126円) | 595 |
| 2026-12-23 08:40 | 歯が欠けやすくなるNG習慣 | いつもの | 12/23 高速化4(手本の見どころを先に・待ち時間25秒)の後(工程1から) | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました。この型には、直っていない悪い所が1件あります(作った「硬いもの」の絵(金づちで叩かれてひびが入った歯)が、工程10の確かめで項目の言葉に合わないと出た)(Gemini 151回・約157円) | 604 |
| 2026-12-23 08:50 | 歯が欠けやすくなるNG習慣 | いつもの | 12/23 高速化5(書き起こしの聞き直し分を同時に)の後(工程1から) | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました。この型には、直っていない悪い所が1件あります(作った「硬いもの」の絵(金づちで叩かれてひびが入った歯)が、工程10の確かめで項目の言葉に合わないと出た)(Gemini 152回・約137円) | 504 |
| 2026-12-23 09:04 | 歯が欠けやすくなるNG習慣 | いつもの | 12/23 鈴木さん向け(高速化・字幕と声の確かめ方・初回の扱いの後)(工程1から) | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました。この型には、直っていない悪い所が1件あります(作った「硬いもの」の絵(金づちで叩かれてひびが入った歯)が、工程10の確かめで項目の言葉に合わないと出た)(Gemini 322回・約312円) | 829 |
| 2026-12-23 09:17 | 治したほうがいい症状ランキング | いつもの | 12/23 鈴木さん向け(高速化・字幕と声の確かめ方・初回の扱いの後)(工程1から) | 85 | 新規 | できた。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(枠2の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.48(0.5以上で同じ字)))。この型には、直っていない悪い所が1件あります(開咬・小さい歯の絵が見出しと合わない(絵の確かめで食い違い))(Gemini 268回・約294円) | 813 |
| 2026-12-23 09:31 | このワードが出たら要注意な歯医者さん | いつもの | 12/23 鈴木さん向け(高速化・字幕と声の確かめ方・初回の扱いの後)(工程1から) | 85 | 新規 | できた。手本の再現テスト: 違う所が3つ残ったまま、承知のうえで進めました(枠2の番号の横の位置(手本 中心22.6% / 再現 中心18.7%)、枠3の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.39(0.5以上で同じ字))、枠4の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良(Gemini 334回・約327円) | 932 |
| 2026-12-23 09:59 | 歯が欠けやすくなるNG習慣 | いつもの | 12/23 画面での再生成の試し(工程6から) | 85 | 新規 | 失敗(工程6から・工程10で止まりました: 工程10「チェック項目を確かめる」で止まりました。原因) | - |
| 2026-12-23 10:06 | 歯が欠けやすくなるNG習慣 | いつもの | 12/23 画面での再生成の試し(工程6から) | 85 | 作り直し1回目 | 失敗(工程10から・工程10で止まりました: 工程10「チェック項目を確かめる」で止まりました。原因)(Gemini 10回・約19円は工程6〜10の3回分の合計) | - |
| 2026-12-23 10:11 | 歯が欠けやすくなるNG習慣 | いつもの | 12/23 画面での再生成の試し(工程6から) | 85 | 作り直し2回目 | 失敗(工程10から・工程10で止まりました: 工程10「チェック項目を確かめる」で止まりました。原因) | - |
| 2026-12-23 16:03 | 看護師ならわかる | いつもの | 12/23 鈴木さん向け(必須3本の後) | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました(Gemini 44回・約66円) | 313 |
| 2026-12-23 16:08 | ５分でできるインプラント | いつもの | 12/23 鈴木さん向け(必須3本の後) | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました(Gemini 199回・約303円) | 1253 |
| 2026-12-23 16:29 | 有名人の歯 | いつもの | 12/23 鈴木さん向け(必須3本の後) | 85 | 新規 | できた。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(タイトル1行目の字の形(書体)(手本 重なりの良さ0.8以上 / 再現 0.79))(Gemini 94回・約181円) | 899 |
| 2026-12-24 00:30 | このワードが出たら要注意な歯医者さん | いつもの | 12/24 鈴木さんの指示3つの後(枠に収める・絵と強調の音・字幕1行) | 85 | 新規 | 失敗(書き出しを始められませんでした: 入力内容が不正です [{"origin":"a) | - |
| 2026-12-24 00:41 | このワードが出たら要注意な歯医者さん | いつもの | 12/24 鈴木さんの指示3つの後(枠に収める・絵と強調の音・字幕1行) | 85 | 作り直し1回目 | 失敗(書き出しを始められませんでした: 入力内容が不正です [{"origin":"a) | - |
| 2026-12-24 00:52 | このワードが出たら要注意な歯医者さん | いつもの | 12/24 鈴木さんの指示3つの後(枠に収める・絵と強調の音・字幕1行) | 85 | 作り直し2回目 | 失敗(書き出しを始められませんでした: 入力内容が不正です [{"origin":"a) (3回分の合計 Gemini 642回・約481円。字幕を1行にして字幕が120個を超え、書き出しの上限に当たった) | - |
| 2026-12-24 00:59 | 歯が欠けやすくなるNG習慣 | いつもの | 12/24 鈴木さんの指示3つの後(枠に収める・絵と強調の音・字幕1行) | 85 | 新規 | 失敗(書き出しを始められませんでした: 入力内容が不正です [{"origin":"a) | - |
| 2026-12-24 01:12 | 歯が欠けやすくなるNG習慣 | いつもの | 12/24 鈴木さんの指示3つの後(枠に収める・絵と強調の音・字幕1行) | 85 | 作り直し1回目 | 失敗(書き出しを始められませんでした: 入力内容が不正です [{"origin":"a) | - |
| 2026-12-24 01:24 | 歯が欠けやすくなるNG習慣 | いつもの | 12/24 鈴木さんの指示3つの後(枠に収める・絵と強調の音・字幕1行) | 85 | 作り直し2回目 | 失敗(書き出しを始められませんでした: 入力内容が不正です [{"origin":"a) (3回分の合計 Gemini 626回・約546円。同じ理由で書き出しの上限に当たった) | - |
| 2026-12-24 01:31 | 住宅 | いつもの | 12/24 鈴木さんの指示3つの後(枠に収める・絵と強調の音・字幕1行) | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました (型づくりと再現テストを含めて Gemini 232回・約446円) | 1338 |
| 2026-12-24 06:12 | このワードが出たら要注意な歯医者さん | いつもの | 12/24 鈴木さんの指示3つの後・字幕の上限300 | 85 | 新規 | できた。手本の再現テスト: 違う所が3つ残ったまま、承知のうえで進めました(枠2の番号の横の位置(手本 中心22.6% / 再現 中心18.7%)、枠3の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.39(0.5以上で同じ字))、枠4の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良 (Gemini 219回・約157円) | 615 |
| 2026-12-24 06:22 | 歯が欠けやすくなるNG習慣 | いつもの | 12/24 鈴木さんの指示3つの後・字幕の上限300 | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました。この型には、直っていない悪い所が1件あります(作った「硬いもの」の絵(金づちで叩かれてひびが入った歯)が、工程10の確かめで項目の言葉に合わないと出た) (Gemini 193回・約174円) | 704 |
| 2026-12-24 18:42 | このワードが出たら要注意な歯医者さん | いつもの | 12/24 原価の内訳の記録を入れた後(記録だけ・作る物は同じ) | 85 | 新規 | できた。手本の再現テスト: 違う所が3つ残ったまま、承知のうえで進めました(枠2の番号の横の位置(手本 中心22.6% / 再現 中心18.7%)、枠3の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.39(0.5以上で同じ字))、枠4の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良 (Gemini 230回・183.7円。新しい記録の1回ずつの費用の合計・flash は公式の今の値) | 530 |
| 2026-12-24 18:51 | 歯が欠けやすくなるNG習慣 | いつもの | 12/24 原価の内訳の記録を入れた後(記録だけ・作る物は同じ) | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました。この型には、直っていない悪い所が1件あります(作った「硬いもの」の絵(金づちで叩かれてひびが入った歯)が、工程10の確かめで項目の言葉に合わないと出た) (Gemini 204回・185.3円。同じ数え方) | 558 |
| 2026-12-24 19:00 | 住宅 | いつもの | 12/24 原価の内訳の記録を入れた後(記録だけ・作る物は同じ) | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました (Gemini 109回・106.9円。同じ数え方) | 372 |
| 2026-12-24 20:08 | このワードが出たら要注意な歯医者さん | いつもの | 12/24 flashの同時数36(ほかは18:42と同じ) | 85 | 新規 | できた。手本の再現テスト: 違う所が3つ残ったまま、承知のうえで進めました(枠2の番号の横の位置(手本 中心22.6% / 再現 中心18.7%)、枠3の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.39(0.5以上で同じ字))、枠4の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良 | 586 |
| 2026-12-24 20:18 | このワードが出たら要注意な歯医者さん | いつもの | 12/24 flashの同時数48(ほかは18:42と同じ) | 85 | 新規 | 途中で止めた(工程6で止まりました: Geminiの前払いのチャージ残高がなくなった(402)。20:23:08 から、工程5のクリップごとの顔の途中で402。道具が5分おきに頼み直すので 20:40 に止めた)(Gemini 57回・96.7円。うち402の失敗37回・0円) | - |
| 2026-12-24 21:00 | このワードが出たら要注意な歯医者さん | いつもの | 12/24 flashの同時数48・やり直し(ほかは18:42と同じ) | 85 | 新規 | できた。手本の再現テスト: 違う所が3つ残ったまま、承知のうえで進めました(枠2の番号の横の位置(手本 中心22.6% / 再現 中心18.7%)、枠3の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.39(0.5以上で同じ字))、枠4の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良 | 537 |
| 2026-12-28 13:44 | 治したほうがいい症状ランキング | いつもの | 12/28 工程6(強調)だけClaude Codeがファイルで答える試し | 85 | 新規 | できた。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(枠2の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.48(0.5以上で同じ字)))。この型には、直っていない悪い所が1件あります(開咬・小さい歯の絵が見出しと合わない(絵の確かめで食い違い)) (工程6の強調の呼び出しだけ Claude Code がファイルで答えた: 待った42秒・答えの形の崩れ0回。ほかの Gemini 175回・156.3円) | 489 |
| 2026-12-28 18:56 | 治したほうがいい症状ランキング | いつもの | 12/28 工程6(強調)を見張り役(claude -p)が答える試し | 85 | 新規 | できた。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(枠2の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.48(0.5以上で同じ字)))。この型には、直っていない悪い所が1件あります(開咬・小さい歯の絵が見出しと合わない(絵の確かめで食い違い)) (工程6の強調の呼び出しは見張り役が claude -p で答えた: 待った22秒・答えの形の崩れ0回・claude $0.185。ほかの Gemini 168回・143.5円) | 527 |
| 2026-12-28 23:38 | このワードが出たら要注意な歯医者さん | いつもの | 12/28 ローカルだけの生成(手順6のつなぎの確かめ。Gemini なし) | 85 | 新規 | できた。手本の再現テスト: 違う所が3つ残ったまま、承知のうえで進めました(枠2の番号の横の位置(手本 中心22.6% / 再現 中心18.7%)、枠3の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.39(0.5以上で同じ字))、枠4の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良 (Gemini 0回(記録 10,547行のまま)。Claude は準備で回1・回2(回1 69.1秒・回2 18.2秒)。答えを用意していない呼び出しは止めて先へ進んだ: 字幕ごとの聞き直し139・枠の絵の確かめ8・読みの照らし合わせ1・効果音の選び1・見た目の読み取り1。工程10の満たしていない項目9・確かめ4。188秒は準備・工程1〜10・書き出し136秒で、Whisper の書き起こし・聞き直し・回1・回2は前もって済ませていて入っていない) | 188 |
| 2026-12-29 00:33 | このワードが出たら要注意な歯医者さん | いつもの | 12/29 ローカルだけの生成 手順7(回4 の前) | 85 | 新規 | できた。手本の再現テスト: 違う所が3つ残ったまま、承知のうえで進めました(枠2の番号の横の位置(手本 中心22.6% / 再現 中心18.7%)、枠3の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.39(0.5以上で同じ字))、枠4の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良 | 229 |
| 2026-12-29 00:38 | 治したほうがいい症状ランキング | いつもの | 12/29 ローカルだけの生成 手順7(回4 の前) | 85 | 新規 | 失敗(書き出しを始められませんでした: 確認が済んでいない言葉があるので、書き出しを止) | - |
| 2026-12-29 00:39 | 歯が欠けやすくなるNG習慣 | いつもの | 12/29 ローカルだけの生成 手順7(回4 の前) | 85 | 新規 | 失敗(書き出しを始められませんでした: 確認が済んでいない言葉があるので、書き出しを止) | - |
| 2026-12-29 00:42 | ５分でできるインプラント | いつもの | 12/29 ローカルだけの生成 手順7(回4 の前) | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました | 213 |
| 2026-12-29 01:29 | このワードが出たら要注意な歯医者さん | いつもの | 12/29 ローカルだけの生成 誤りを入れた写しの見つかる数(項目5) | 85 | 新規 | できた(書き出しだけ作り直し)。手本の再現テスト: 違う所が3つ残ったまま、承知のうえで進めました(枠2の番号の横の位置(手本 中心22.6% / 再現 中心18.7%)、枠3の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.39(0.5以上で同じ字))、枠4の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良 | 518 |
| 2026-12-29 01:43 | 有名人の歯 | いつもの | 12/29 ローカルだけの生成 項目8 有名人の歯(回4 の前) | 85 | 新規 | できた。手本の再現テスト: 違う所が1つ残ったまま、承知のうえで進めました(タイトル1行目の字の形(書体)(手本 重なりの良さ0.8以上 / 再現 0.79)) | 202 |
| 2026-12-29 02:17 | このワードが出たら要注意な歯医者さん | いつもの | 12/29 ローカルだけの生成 データ比べの後の新しい誤り10個 | 85 | 新規 | できた(書き出しだけ作り直し)。手本の再現テスト: 違う所が3つ残ったまま、承知のうえで進めました(枠2の番号の横の位置(手本 中心22.6% / 再現 中心18.7%)、枠3の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良さ0.39(0.5以上で同じ字))、枠4の番号の重なり(手本 手本の画面で見つからない / 再現 重なりの良 | 148 |
| 2026-12-29 09:33 | ５分でできるインプラント | いつもの | 12/29 型を見る・直すの確かめ(手で直した型: 字幕の色と書体) | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました。型のプレビュー画面で直して保存した型を使いました(2026-12-29 00:32 保存) | 241 |
| 2026-12-29 14:06 | ５分でできるインプラント | いつもの | 12/29 字幕の色は話す人ごとの色固定の確かめ | 85 | 新規 | できた。手本の再現テスト: 1回で、手本と違う所が0になりました | 288 |
| 2026-12-30 00:21 | 矯正した方がいい歯の症状ランキング | 新しい手本(矯正している割合が高い国ランキング・299061…) | 12/30 ボタンだけの通し試験 1本目(新しい型) | local | 新規 | できた。画面から作って書き出した。型の再現テストは違う所4を承知で進めた | 2700 |
| 2026-12-30 00:36 | 矯正している人が多い職業ランキング | 1本目と同じ手本・同じ型 | 12/30 ボタンだけの通し試験 2本目(出来ている型) | local | 新規 | できた。画面から作って書き出した。工程1でローカルの準備(聞き直し)が止まり、直してから続けた | 870 |
| 2026-12-30 02:49 | 矯正した方がいい歯の症状ランキング | こんな歯になりたいランキング(e386…・型をローカルで新しく作った) | 12/30 材料を替えた通し試験(ボタンだけ) | local | 新規 | できた。型の再現テストは違う所2(字幕の行の分け方・枠1の番号の書体)を承知で進めた。合格ではない | 3180 |
| 2026-12-30 11:37 | 有名人の歯どう治療する? | この歯になりたい(5ba96f7e…・型をローカルで新しく作った) | 12/30 作る画面の4段の確かめ1(新しい手本で1→4) | local | 新規 | できた。型の再現テストは違う所3を承知で進めた。合格ではない | 1720 |
| 2026-12-30 11:42 | 矯正した方がいい歯の症状ランキング | こんな歯になりたいランキング(e386…・前に作った型を選んだ) | 12/30 作る画面の4段の確かめ2(前に作った型) | local | 新規 | できた。型の再現テストは違う所2を承知済みのまま進めた。合格ではない | 230 |
| 2026-12-30 12:20 | 矯正した方がいい歯の症状ランキング | こんな歯になりたいランキング(e386…・前に作った型) | 12/30 AIに修正を頼む(ローカル)の確かめ(依頼1・2を反映して書き出し) | local | 直し | できた。字幕3と題の大きさを claude -p の直しで変えて書き出した | 480 |
| 2026-12-30 19:50 | 矯正した方がいい歯の症状ランキング | こんな歯になりたいランキング(e386…・前に作った型) | 12/30 AIに修正を頼む(ローカル)で文字と丸を足した確かめ | local | 直し | できた。画面の文字1つと丸1つを claude -p の直しで足して書き出した | 180 |
| 2026-12-31 05:35 | 矯正した方がいい歯の症状ランキング | こんな歯になりたいランキング(e386…・前に作った型) | 12/31 テロップの高さの直しの試し1(確かめ2の写し・上の端で置く) | local | 直し | できた。高さだけ変えて書き出した(1行目の上の端 約47.4%) | 120 |
| 2026-12-31 05:45 | 矯正した方がいい歯の症状ランキング | こんな歯になりたいランキング(e386…・前に作った型) | 12/31 テロップの高さの直しの試し2(字の上の余白を引く) | local | 直し | できた。高さだけ変えて書き出した | 120 |
| 2026-12-31 05:52 | 矯正した方がいい歯の症状ランキング | こんな歯になりたいランキング(e386…・前に作った型) | 12/31 テロップの高さの直しの試し3(縮めた字幕も上の端をそろえる) | local | 直し | できた。ふつうのテロップの上の端 46.61〜46.98% | 120 |
| 2026-12-31 15:31 | 歯科医師が答える「矯正した方がいい」歯ランキング | こんな歯になりたいランキング(e386…・前に作った型) | 12/31 12/30 02:49 の動画のプロジェクトを作り直し(直す前のコード・残っていた回1・回2) | local | 新規 | できた。書き出した動画は 12/30 02:49 の動画と0.5秒ごとの絵143枚で違い0 | 480 |
| 2026-12-31 15:34 | 歯科医師が答える「矯正した方がいい」歯ランキング | こんな歯になりたいランキング(e386…・前に作った型) | 12/31 テロップの高さだけ計算し直し(鈴木さんへ送り直す物) | local | 直し | できた。ふつうのテロップ67個の1行目の上の端 46.61〜46.88%(顎先+4%=46.68%) | 120 |
| 2026-12-31 15:38 | 歯科医師が答える「矯正した方がいい」歯ランキング | こんな歯になりたいランキング(e386…・前に作った型) | 12/31 昨日のプロジェクトを今のコードで書き出し(比べるため) | local | 直し | できた。12/30 02:49 の動画と絵の違い0 | 120 |
| 2026-12-31 20:17 | 矯正した方がいい歯の症状ランキング | こんな歯になりたいランキング(写し 60ff…・12/31 新しく作った型) | 12/31 全動画を型から作り直し 1本目 | local | 新規 | できた(要確認_)。型は未合格(直し1回)。字幕と枠・絵の重なり23場面 | 1080 |
| 2027-01-01 16:28 | このワードが出たら要注意な歯医者さん | 将来歯が残ってない歯並び(写し cda3…・12/31 新しく作った型) | 12/31〜 全動画を型から作り直し 2本目 | local | 新規 | できた。型は記録だけの違い2つ(行の分け方・字幕の重なり)。重なり1場面 | 4620 |
| 2027-01-01 19:20 | この症状病院に行った方がいい？ | マウスピースが向いてる(写し 84bd…・1/1 新しく作った型) | 12/31〜 全動画を型から作り直し 3本目 | local | 新規 | できた(要確認_)。工程8で話をランキングと判断し比べるカードを使わず、空の枠2つ。重なり0場面 | 2100 |
| 2027-01-01 20:02 | 日本と韓国の矯正治療の違い | 矯正治療どちらがおすすめ(写し e2c6…・1/1 新しく作った型) | 12/31〜 全動画を型から作り直し 4本目 | local | 新規 | できた(要確認_)。工程8で話をランキングと判断し比べるカードを使わず、空の枠2つ。重なり1場面 | 2400 |
| 2027-01-01 20:49 | 矯正した方がいい歯の症状ランキング | こんな歯になりたいランキング(写し 60ff…) | 1/1 要確認の作り直し(絵・名前・最後の一言を線の中へ) | local | 直し | できた(要確認_)。枠は手本と同じ幅。字幕が小さく枠に隠れる所が残る。重なり23場面 | 900 |
| 2027-01-01 20:53 | この症状病院に行った方がいい？ | マウスピースが向いてる(写し 84bd…) | 1/1 要確認の作り直し(比べるカード) | local | 直し | できた。比べるカード2枚・たまる札・見出し | 600 |
| 2027-01-01 21:10 | 日本と韓国の矯正治療の違い | 矯正治療どちらがおすすめ(写し e2c6…) | 1/1 要確認の作り直し(比べるカード・名前の付け先) | local | 直し | できた。日本・韓国のカードと見出し。確認待ちの印はブラウザー書き出しでは止まらない | 900 |
| 2027-01-01 21:39 | 有名人の歯どう治療する？ | この歯になりたい(写し 88ee…・1/1 新しく作った型) | 12/31〜 全動画を型から作り直し 5本目 | local | 新規 | できた(要確認_)。型は未合格(直し3回・名前の札の入れ物が無い)。写真と図が出ない。重なり1場面 | 5700 |
| 2027-01-01 22:49 | 看護師ならわかる医療用語5選 | 変換チャレンジ(写し 0101b・積んだ箱を足した型) | 12/31〜 全動画を型から作り直し 6本目 | local | 新規 | できた。積んだ箱・札(略語/意味)・問題の数1/5〜5/5 | 4200 |
| 2027-01-01 23:14 | 5分でできるインプラント治療 | 鶴田先生(写し 1f04…) | 12/31〜 全動画を型から作り直し 7本目 | local | 新規 | できた(要確認_)。縦書きのタイトルは冒頭4秒だけ。重なり5場面 | 1500 |
| 2027-01-01 23:45 | 住宅(サンプル動画_カット) | カラー24(写し 3505…) | 12/31〜 全動画を型から作り直し 8本目 | local | 新規 | できた(要確認_)。型は未合格(直し3回)。タイトル1行目が読めない・強調がはみ出す | 2100 |
| 2027-01-02 00:33 | 歯が欠けやすくなるNG習慣(カット動画) | 完成動画(写し・1/1 新しく作った型) | 12/31〜 全動画を型から作り直し 9本目 | local | 新規 | できた(要確認_)。5つ目の枠「炭酸ばっか」に絵が無い(素材集に無い)。重なり0場面 | 2800 |
| 2027-01-02 14:25 | 矯正した方がいい歯の症状ランキング | こんな歯になりたいランキング(写し 60ff…) | 1/2 手本に近づける 1回目(字幕の位置・幅・縮め・分け) | local | 直し | できた(要確認_)。字幕65.5px・枠との重なり0 | 120 |
| 2027-01-02 14:32 | 有名人の歯どう治療する？ | この歯になりたい(写し 88ee…) | 1/2 手本に近づける 1回目(名前の札・白い箱・絵3枚) | local | 直し | できた。要確認_を外した | 120 |
| 2027-01-02 14:38 | 住宅(サンプル動画_カット) | カラー24(写し 3505…) | 1/2 手本に近づける 1回目(タイトルの色・字幕) | local | 直し | できた(要確認_)。焼き込みの文字の端が切れるのは残る | 120 |
| 2027-01-02 14:39 | 5分でできるインプラント治療 | 鶴田先生(写し 1f04…) | 1/2 手本に近づける 1回目(縦書き4.35秒・冒頭の字幕) | local | 直し | できた(要確認_)。冒頭の重なり0 | 120 |
| 2027-01-02 14:43 | 歯が欠けやすくなるNG習慣(カット動画) | 完成動画(写し) | 1/2 手本に近づける 1回目(5つ目の枠の絵) | local | 直し | できた(要確認_) | 120 |
| 2027-01-02 14:45 | このワードが出たら要注意な歯医者さん | 将来歯が残ってない歯並び(写し cda3…) | 1/2 手本に近づける 1回目(字幕の分け・カードの絵) | local | 直し | できた | 120 |
| 2027-01-02 14:50 | この症状病院に行った方がいい？ | マウスピースが向いてる(写し 84bd…) | 1/2 手本に近づける 1回目(左上の絵・カードの絵) | local | 直し | できた | 150 |
| 2027-01-02 15:01 | 日本と韓国の矯正治療の違い | 矯正治療どちらがおすすめ(写し e2c6…) | 1/2 手本に近づける 1回目(0102埋め合わせ・カードの幅) | local | 直し | できた。書き出し2回(1回目は縮んだ) | 240 |
| 2027-01-02 15:08 | 看護師ならわかる医療用語5選 | 変換チャレンジ(写し 0101b) | 1/2 手本に近づける 1回目(問題の数の縁・赤丸) | local | 直し | できた。書き出し3回 | 300 |
| 2027-01-02 15:10 | このワードが出たら要注意な歯医者さん | 将来歯が残ってない歯並び(写し cda3…) | 1/2 手本に近づける 2回目(大きな札の字) | local | 直し | できた。カードの縮め0.967→1 | 120 |
| 2027-01-02 15:14 | 有名人の歯どう治療する？ | この歯になりたい(写し 88ee…) | 1/2 手本に近づける 2回目(絵のカードの大きさ・縁) | local | 直し | できた | 120 |
