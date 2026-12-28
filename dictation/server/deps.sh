#!/bin/bash
set -euo pipefail
umask 077
repo=$PWD
cd ~/.local/share/logios-dictation
python3 -m venv --without-pip env
curl --proto '=https' -fsSL https://files.pythonhosted.org/packages/81/58/267b69da183283de67d6f1567dca30b7725f556a5a96451a096e426097e4/pip-26.3.1-py3-none-any.whl -o pip.whl.part
echo '5a08f47025d7d2502ca1434017098ba9ad26ab253cbfde8065aa4accc0d22afb  pip.whl.part' | sha256sum -c -
mv pip.whl.part pip.whl
PYTHONPATH=pip.whl env/bin/python -m pip --isolated --disable-pip-version-check install --only-binary=:all: --require-hashes -r "$repo/requirements.txt"
