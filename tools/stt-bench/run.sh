#!/usr/bin/env bash
# Benchmarks each model in its own container, on four CPU cores.
#   tools/stt-bench/run.sh [model...]     (BENCH_PORT, BENCH_NAME to change the port and container name)
set -euo pipefail
cd "$(dirname "$0")"
image=onerahmet/openai-whisper-asr-webservice:v1.10.0
port="${BENCH_PORT:-9000}"
name="${BENCH_NAME:-lh-stt-bench}"
models=("${@:-}")
[ -n "${models[0]}" ] || models=(small medium large-v3-turbo)
mkdir -p models out
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT

for model in "${models[@]}"; do
  docker run -d --name "$name" --cpus 4 -p "127.0.0.1:$port:9000" -v "$PWD/models:/root/.cache" \
    -e ASR_MODEL="$model" -e ASR_ENGINE=faster_whisper "$image" >/dev/null
  # The first start downloads the model.
  curl -sf --noproxy '*' -o /dev/null --retry 600 --retry-delay 2 --retry-all-errors "http://127.0.0.1:$port/docs"
  echo "$model: load average before $(cut -d' ' -f1-3 /proc/loadavg)"
  node bench.mjs --url "http://127.0.0.1:$port" --label "$model" --out "out/$model.json"
  echo "$model: memory $(docker stats --no-stream --format '{{.MemUsage}}' "$name"), load average after $(cut -d' ' -f1-3 /proc/loadavg)"
  docker rm -f "$name" >/dev/null
done
