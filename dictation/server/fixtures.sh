#!/bin/bash
set -eu
python3 samples.py
cd ~/.local/share/logios-dictation
curl -fsSL https://raw.githubusercontent.com/ggml-org/whisper.cpp/master/samples/jfk.wav -o jfk.wav
cd samples
apt download espeak-ng libespeak-ng1 espeak-ng-data libpcaudio0 libsonic0 libasound2t64 libpulse0 libsndfile1 libflac12t64 libmp3lame0 libmpg123-0t64 libogg0 libopus0 libvorbis0a libvorbisenc2 libasyncns0
for f in *.deb; do dpkg-deb -x "$f" .; done
LD_LIBRARY_PATH=$PWD/usr/lib/x86_64-linux-gnu:$PWD/usr/lib/x86_64-linux-gnu/pulseaudio \
  usr/bin/espeak-ng --path="$PWD/usr/lib/x86_64-linux-gnu" -v en -w en.wav "Um, so uh, I, I think we should, um, send this tomorrow."
