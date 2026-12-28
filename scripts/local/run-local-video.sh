#!/bin/zsh
# ローカルだけの生成で1本を通しで作る(2026-12-29 手順7)。
#   作る(工程1〜10・書き出し) → 回4 仕上がり確認 → 直しがあれば作り直して回5 → 直しがあれば作り直して回6(確かめだけ)
# 前もって: 回1・回2 の答え(data/local-gen/rounds/<id>/)・LOCAL_GEN=1 の開発サーバー(:3000)・確かめ用ブラウザ(CDP :9333)
# 使い方: scripts/local/run-local-video.sh <id> <ジャンル名> <記録のフォルダー> <出力の印(例 _1229ローカル)>
set -u
ID=$1; GENRE=$2; LOGDIR=$3; TAG=$4
ROOT_DIR="/Users/naito/Downloads/動画生成/手本動画が違う動画"
cd /Users/naito/SNSapp
mkdir -p "$LOGDIR"
make_one() {  # $1=出力の印 $2=段階の名前
  ONLY="$GENRE" EC_TAG="$1" GEN_STAGE="$2" npx vite-node --config vitest.config.ts scripts/regenerate-steps.ts -- "$ROOT_DIR" "$LOGDIR/log$1.json" 2>&1 | tee -a "$LOGDIR/out.txt" | grep -E "開始|できました|失敗|書き出し:|止めました"
}
for ROUND in 4 5 6; do
  SUFFIX=$TAG; [ $ROUND -gt 4 ] && SUFFIX="${TAG}_回${ROUND}"
  make_one "$SUFFIX" "${STAGE_NAME:-12/29 ローカルだけの生成 手順7}(回$ROUND の前)"
  VIDEO=$(ls "$ROOT_DIR/$GENRE/生成動画/"*"_工程順${SUFFIX}.mp4" 2>/dev/null | head -1)
  PROJECT=$(ls "$LOGDIR/"*"_工程順${SUFFIX}.json" 2>/dev/null | head -1)
  if [ -z "$VIDEO" ]; then echo "書き出せませんでした(回$ROUND の前)"; exit 2; fi
  N=$(npx vite-node --config vitest.config.ts scripts/local/run-round4.ts -- "$ID" "$VIDEO" "$PROJECT" $ROUND 2>&1 | tee -a "$LOGDIR/round$ROUND.txt" | grep '^APPLIED' | awk '{print $2}')
  grep '^{' "$LOGDIR/round$ROUND.txt" | tail -1
  if [ "${N:-0}" = "0" ] || [ $ROUND -eq 6 ]; then echo "終わり: $VIDEO"; exit 0; fi
done
