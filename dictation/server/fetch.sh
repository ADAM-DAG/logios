#!/bin/bash
set -eu
mkdir -p ~/.local/share/logios-dictation
cd ~/.local/share/logios-dictation
fetch() {
  if ! echo "$2  $1" | sha256sum -c --status 2>/dev/null; then
    curl -fsSL --retry 3 "$3" -o "$1.part"
    echo "$2  $1.part" | sha256sum -c -
    mv "$1.part" "$1"
  fi
}
fetch runtime.tar.gz 0dc8f26fade208a5fdd87381f6b8ea35a7f76fecc718243ccc3badff4ff60db8 https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.61/crispasr-linux-x86_64-cuda13.tar.gz
if [[ ! -f .runtime-0.8.61 ]]; then
  tar xf runtime.tar.gz
  touch .runtime-0.8.61
fi
fetch nano.gguf 190d17c4cc5eb57cea55d4b8dae41ec1c033c6f7e8a7bd1efcd526d0cc4e9037 https://huggingface.co/cstr/cohere-transcribe-2.0-nano-GGUF/resolve/e6ea048e799a67d0d41085ccb48d72f34a6aaecb/cohere-transcribe-2-nano-q8_0.gguf
fetch 2b.gguf 4f9e7fa9b5af1f4f993d6984f2218ffa38502a8578dc821f99aecefbea561820 https://huggingface.co/cstr/cohere-transcribe-2.0-GGUF/resolve/22225efed010d41d55c7b6e188111088fab07be4/cohere-transcribe-2-q8_0.gguf
