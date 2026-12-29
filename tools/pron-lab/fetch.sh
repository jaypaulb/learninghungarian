#!/usr/bin/env bash
# Fetches the lab's speech, clips and models, at fixed versions, into $PRON_LAB. Skips what is there.
set -euo pipefail
lab=${PRON_LAB:-$HOME/.cache/magyarul/z02}
hf=https://huggingface.co
mkdir -p "$lab"/data/{fleurs,cv17,bundles,clips} "$lab"/hf/{letters,phones}
get() { [ -s "$2" ] || { curl -fL --progress-bar -o "$2.part" "$1" && mv "$2.part" "$2"; }; }

fleurs=$hf/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/hu_hu
for split in test train; do
  get "$fleurs/$split.tsv" "$lab/data/fleurs-$split.tsv"
  get "$fleurs/audio/$split.tar.gz" "$lab/data/fleurs-$split.tar.gz"
  tar -xzf "$lab/data/fleurs-$split.tar.gz" -C "$lab/data/fleurs" --no-same-owner --strip-components=1 --skip-old-files
done

voice=$hf/datasets/fixie-ai/common_voice_17_0/resolve/34f78a43893414e7b6e271ba94c1d5e05f18b239/hu
for n in 0 1 2 3 4 5 6 7; do
  get "$voice/test/chunk-range-000000000-000011435/test-0000$n-of-00008.parquet" "$lab/data/cv17/test-$n.parquet"
  get "$voice/train/chunk-range-000000000-000037140/train-0000$n-of-00008.parquet" "$lab/data/cv17/train-$n.parquet"
done

for bundle in p08-sound-pairs sound-pairs-zsofia-attila p08-commons dict-1 dict-2; do
  tar=audio-$bundle.tar
  [ -s "$lab/data/bundles/$tar" ] || gh release download "audio-$bundle" -R jaypaulb/learninghungarian-assets --pattern "$tar" -D "$lab/data/bundles"
  tar -xf "$lab/data/bundles/$tar" -C "$lab/data/clips" --no-same-owner
done

for file in config.json preprocessor_config.json vocab.json pytorch_model.bin; do
  get "$hf/jonatasgrosman/wav2vec2-large-xlsr-53-hungarian/resolve/2bd0786e71cad097c4e6ce9b3e45b40c74ad8f37/$file" "$lab/hf/letters/$file"
  get "$hf/facebook/wav2vec2-xlsr-53-espeak-cv-ft/resolve/2c733782da5604684829819a5eb744c193fe9398/$file" "$lab/hf/phones/$file"
done
sha256sum --check <<SUMS
9ab6510ff7c1c59ff751c63047eba527956df889284321f87a73cbf322012932  $lab/hf/letters/pytorch_model.bin
04366b6c8d24099ef313cf02f0e58d26f5dddfda16edbfc8eb2c713d94a9f551  $lab/hf/phones/pytorch_model.bin
SUMS
