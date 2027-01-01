#!/bin/bash
# Comprime os modelos 3D: menos triângulos, texturas WebP e malha em meshopt.
#   scripts/modelos.sh <pasta com ship.glb e violet.glb originais>
set -euo pipefail
src=$1
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/public/models"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
gt() { npx --yes @gltf-transform/cli@4.5.1 "$@" 2>&1 >/dev/null | grep -v "^npm warn" || true; }

# pack <entrada> <saída> <fração de triângulos> <erro máximo> <lado da textura>
pack() {
  gt weld "$src/$1.glb" "$tmp/a.glb"
  # O jogo só usa a cor. Na nave as normais também saem: são refeitas com vincos ao carregar.
  if [ "$1" = ship ]; then
    gt unlit "$tmp/a.glb" "$tmp/a.glb"
    gt prune "$tmp/a.glb" "$tmp/a.glb" --keep-attributes false
    gt weld "$tmp/a.glb" "$tmp/a.glb"
  else
    gt resize "$tmp/a.glb" "$tmp/a.glb" --pattern '{normal,Image_1}' --width 4 --height 4
  fi
  gt simplify "$tmp/a.glb" "$tmp/b.glb" --ratio "$3" --error "$4"
  gt resize "$tmp/b.glb" "$tmp/c.glb" --width "$5" --height "$5"
  gt webp "$tmp/c.glb" "$tmp/d.glb" --quality 85
  gt meshopt "$tmp/d.glb" "${6:-$out}/$2.glb"
}

mkdir -p "$out"
pack ship nave 0.5 0.004 1024
pack violet violet 0.4 0.002 1024 "$root/cutscenes"
# Versões leves, para aparelhos fracos.
pack ship nave-leve 0.2 0.01 512
pack violet violet-leve 0.2 0.01 512 "$root/cutscenes"
ls -l "$out"
