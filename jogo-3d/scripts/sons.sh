#!/bin/bash
# Prepara os sons gravados a partir do jogo original: tira o silêncio das pontas, iguala o volume e comprime.
#   scripts/sons.sh [faixa de Marte]
# A música de Marte é nova e não está em assets/. Sem o argumento, fica a que já existe. Precisa do ffmpeg.
set -euo pipefail
mars=${1:-}
root="$(cd "$(dirname "$0")/.." && pwd)"
assets="$root/../assets"
out="$root/public/audio"
mkdir -p "$out"/{musica,voz,efeito}

# edges <limiar do silêncio> <saída, s>: sobram 50 ms de cada lado, e as rampas evitam estalo nas pontas.
edges() {
  local cut="silenceremove=start_periods=1:start_threshold=$1:start_silence=0.05"
  echo "$cut,afade=d=0.01,areverse,$cut,afade=d=$2,areverse"
}

# pack <original> <saída> <volume, LUFS> <filtros> <opções do mp3...>
pack() {
  local from=$1 to=$2 target=$3 filters=$4 level
  shift 4
  level=$(ffmpeg -nostdin -hide_banner -i "$from" -map 0:a -af "$filters,ebur128" -f null - 2>&1 | awk '/^ +I:/ { level = $2 } END { print level }')
  # Um ganho só, do começo ao fim: a dinâmica da gravação fica como é.
  ffmpeg -nostdin -v error -y -i "$from" -map 0:a -map_metadata -1 \
    -af "$filters,volume=$(awk "BEGIN { print $target - $level }")dB" -ar 44100 -c:a libmp3lame -compression_level 0 "$@" "$to"
}

# song <original> <nome no jogo> [fim da introdução, s]
# Quatro faixas passam meio minuto bem abaixo do resto, e um voo dura quase isso: a introdução delas sobe 3 dB.
song() {
  pack "$1" "$out/musica/$2.mp3" -16 "$(edges -50dB 4),volume='pow(10, 0.15 * clip((${3:-0} - t) / 4, 0, 1))':eval=frame" -b:a 112k
}
song "$assets/musics/Cosmic Dreams.mp3" cosmic-dreams 39
song "$assets/musics/Adorable Walk.mp3" adorable-walk 55
song "$assets/musics/Aurora's Lullaby.mp3" auroras-lullaby
if [ -n "$mars" ]; then song "$mars" marte; fi
song "$assets/musics/Interstellar Odyssey.mp3" interstellar-odyssey 33
song "$assets/musics/Odyssey.mp3" odyssey 31
song "$assets/musics/Lunar Tides.mp3" lunar-tides
song "$assets/musics/Stellar Journey.mp3" stellar-journey
song "$assets/musics/Cosmic Dreams-2.mp3" cosmic-dreams-2

# voice <original> <nome no jogo> <filtros>
voice() {
  pack "$1" "$out/voz/$2.mp3" -19 "$3" -ac 1 -b:a 80k
}
speech=$(edges -50dB 0.05)
for world in terra mercurio venus marte jupiter saturno lua urano; do
  voice "$assets/sounds/welcome/$world.mp3" "bem-vindo-$world" "$speech"
done
voice "$assets/sounds/welcome/Netuno.mp3" bem-vindo-netuno "$speech"
for line in 1 2 3 4 5 6 7 8 10; do
  voice "$assets/sounds/dialog/nova/$line.mp3" "nova-$line" "$speech"
done
# A segunda frase desta fala anuncia o quiz, que só o jogo original tem: o corte cai na pausa entre as duas.
voice "$assets/sounds/dialog/nova/9.mp3" nova-9 "atrim=end=3.15,$speech"
# Os miados foram gravados com um ronco grave por baixo.
for meow in 1 2 3; do
  voice "$assets/sounds/dialog/violet/miau$meow.mp3" "miau-$meow" "highpass=f=220,highpass=f=220,$(edges -38dB 0.05)"
done

# effect <original> <nome no jogo> <começo, s> <fim, s> <saída, s> <canais>
effect() {
  pack "$assets/sounds/$1.mp3" "$out/efeito/$2.mp3" -18 \
    "atrim=$3:$4,asetpts=PTS-STARTPTS,afade=d=0.002,areverse,afade=d=$5,areverse" -ac "$6" -b:a "$((96 * $6))k"
}
effect thrust impulso 0.083 1.35 0.1 1
effect hitting_obstacle batida 0.041 1.02 0.1 1
effect exploding explosao 0.021 1.02 0.3 2

ls -l "$out"/*
