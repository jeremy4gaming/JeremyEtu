#!/bin/zsh
# Runs a Blender script headless. Heavy renders (Cycles, big EEVEE frames) take a shared lock so that several
# agents never fight over the one GPU. Light scripts (model export, tiny previews) may call Blender directly.
# usage: tools/blender/run.sh tools/blender/foo.py [-- args]
LOCK=/private/var/folders/kf/cqw7c6bs04n20twj9_xwlt6w0000gn/T/opencode/render.lock
while ! mkdir "$LOCK" 2>/dev/null; do
  if [ -d "$LOCK" ] && [ -n "$(find "$LOCK" -maxdepth 0 -mmin +25 2>/dev/null)" ]; then rmdir "$LOCK" 2>/dev/null; fi
  sleep 2
done
trap 'rmdir "$LOCK" 2>/dev/null' EXIT INT TERM
~/Applications/BlenderLTS/Blender.app/Contents/MacOS/Blender --background --python "$@"
