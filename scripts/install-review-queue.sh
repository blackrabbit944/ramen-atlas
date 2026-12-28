#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
root=$PWD
label=com.xiuyuan.ramen.review-queue
plist=$HOME/Library/LaunchAgents/$label.plist
test -f .env.deploy
test -x /Applications/Ollama.app/Contents/Resources/ollama
test ! -e "$plist" || { echo 'Service already installed' >&2; exit 1; }
node scripts/review-moderation.mjs --probe
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
umask 077
python3 - "$plist" "$root" "$(dirname "$(command -v node)")" "$label" <<'PY'
from pathlib import Path
from sys import argv
import plistlib
_,plist,root,node,label=argv
log=Path.home()/'Library'/'Logs'/(label+'.log')
with open(plist,'xb') as out:
 plistlib.dump(dict(Label=label,ProgramArguments=['/bin/bash',root+'/scripts/run-review-queue.sh'],
  WorkingDirectory=root,EnvironmentVariables={'PATH':node+':/usr/bin:/bin:/usr/sbin:/sbin'},
  RunAtLoad=True,StartInterval=120,ProcessType='Background',StandardOutPath=str(log),
  StandardErrorPath=str(log)),out)
PY
plutil -lint "$plist"
launchctl bootstrap "gui/$(id -u)" "$plist"
