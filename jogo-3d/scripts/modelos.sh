#!/bin/bash
# Gera e comprime os modelos 3D da nave, com a malha em meshopt.
#   scripts/modelos.sh <pasta com as fotos de estúdio da nave>
# A nave é construída por scripts/nave.py; em PYTHON, um Python com numpy, scipy, pillow e bpy.
set -euo pipefail
src=$1
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/public/models"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
gt() { npx --yes @gltf-transform/cli@4.5.1 "$@" 2>&1 >/dev/null | grep -v "^npm warn" || true; }

mkdir -p "$out"
# Uma nave para cada nível: computador, celular e aparelho fraco.
"${PYTHON:-python3}" -B "$root/scripts/nave.py" "$src" "$tmp"
for n in nave nave-media nave-leve; do
  gt meshopt "$tmp/$n.glb" "$out/$n.glb" --quantize-texcoord 14
done
ls -l "$out"
