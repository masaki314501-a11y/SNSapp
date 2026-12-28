"""ローカルの書き起こし(faster-whisper)。Gemini を使わない作り(2026-12-28〜)の素材カルテの元。

使い方: .local-tools/venv/bin/python scripts/local/transcribe.py <動画> <出力.json> [設定名 A|B] [モデル]
  設定 A: beam 5・声の無い所を飛ばす(VAD)・前の文に引きずられない
  設定 B: beam 1・温度を上げながらやり直す・VAD なし・前の文を手がかりにする
出力: {"setting", "model", "seconds", "language", "segments": [{start, end, text, words: [{start, end, word, prob}]}]}
"""
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parents[2]
FFMPEG = ROOT / "node_modules/@remotion/compositor-darwin-arm64/ffmpeg"

SETTINGS = {
    "A": dict(beam_size=5, vad_filter=True, condition_on_previous_text=False, temperature=0.0),
    "B": dict(beam_size=1, vad_filter=False, condition_on_previous_text=True, temperature=[0.0, 0.2, 0.4, 0.6]),
}


def to_wav(video: str, out: str) -> None:
    env = {"DYLD_LIBRARY_PATH": str(FFMPEG.parent)}
    subprocess.run([str(FFMPEG), "-y", "-loglevel", "error", "-i", video, "-vn", "-ac", "1", "-ar", "16000", out], check=True, env=env)


def main() -> None:
    video, output = sys.argv[1], sys.argv[2]
    setting = sys.argv[3] if len(sys.argv) > 3 else "A"
    model_name = sys.argv[4] if len(sys.argv) > 4 else "large-v3"
    started = time.time()
    with tempfile.TemporaryDirectory() as tmp:
        wav = str(Path(tmp) / "a.wav")
        to_wav(video, wav)
        model = WhisperModel(model_name, device="cpu", compute_type="int8")
        segments, info = model.transcribe(wav, language="ja", word_timestamps=True, **SETTINGS[setting])
        result = []
        for seg in segments:
            result.append({
                "start": round(seg.start, 2), "end": round(seg.end, 2), "text": seg.text.strip(),
                "words": [{"start": round(w.start, 2), "end": round(w.end, 2), "word": w.word.strip(), "prob": round(w.probability, 3)} for w in (seg.words or [])],
            })
    Path(output).write_text(json.dumps({"setting": setting, "model": model_name, "seconds": round(time.time() - started, 1), "language": info.language, "segments": result}, ensure_ascii=False, indent=1))
    print(f"{output}: {len(result)} かたまり・{round(time.time() - started, 1)}秒")


if __name__ == "__main__":
    main()
