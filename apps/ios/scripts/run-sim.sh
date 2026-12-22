#!/bin/sh
# Build for the simulator. Install and launch with the T3 agent-device command.
set -e
cd "$(dirname "$0")/.."
xcodegen generate -q >/dev/null
xcodebuild -project Logios.xcodeproj -scheme Logios -destination 'generic/platform=iOS Simulator' -derivedDataPath build/dd build 2>&1 | grep -E "error:|BUILD" | sort -u
