# VioletNova 3D

Protótipo de uma fase (a Lua) do [VioletNova](../README.md) em 3D realista, para jogar no navegador do computador ou do celular. Serve para responder a uma pergunta: isto é bonito e divertido o bastante para refazer o jogo inteiro?

Um comando só, o modo SEGURAR do jogo original: segure a barra de espaço, o dedo ou o mouse para subir e solte para descer. A tecla M liga e desliga o som.

## Rodar

```bash
bun install
bun run dev      # http://localhost:5173
bun test
bun run build    # gera dist/, um site estático
```

## Onde mexer

- `src/config.ts`: todos os números que mudam a sensação do jogo (gravidade, força do motor, vãos, velocidade, câmera, sol).
- `src/sim/`: a física e os portais, sem nada de desenho. É o que os testes cobrem.
- `src/render/`: chão, rochas, céu, nave, poeira e câmera.
- `src/ui/` e `src/audio.ts`: placar e som.
- `scripts/fotos.cjs`: fotos do jogo em momentos exatos, para comparar versões.
- `scripts/modelos.sh`: como os modelos 3D foram comprimidos.

## Endereços úteis

| Endereço | O que faz |
| --- | --- |
| `?mundo=terra` | Mesma fase com a gravidade da Terra |
| `?q=0`, `?q=1`, `?q=2` | Força o gráfico leve, médio ou completo |
| `?piloto` | O jogo joga sozinho |
| `?forca=1` | Motor com a força do original (o recorde fica separado) |
| `?semente=7` | Repete sempre o mesmo percurso |

## O que vem do jogo original

A física usa os mesmos números do pygame (`CFG.original` em `src/config.ts`), convertidos de pixels para metros:

| | Original | Aqui |
| --- | --- | --- |
| Gravidade | 0,25 na Terra e 0,04 na Lua | igual |
| Apertar | tranco de 3,5, somado à velocidade | igual na Terra, 30% na Lua |
| Segurar | 0,6 por quadro, sem parar | igual na Terra, 30% na Lua |
| Folga no vão | 196 px em volta da nave | a mesma, em metros |
| Tempo entre obstáculos | 3,1 s na Lua, modo Fácil | igual |
| Tempo para atravessar | 0,5 s dentro do obstáculo | 0,3 s: a rocha é mais fina |
| Altura dos vãos | sorteada, até encostar no chão ou no teto | sorteada, mas sempre com rocha embaixo e em cima |
| Dificuldade | não muda durante a fase | igual |

A força do motor na Lua é a única mudança no voo. O original usa na Lua a mesma força da Terra, e lá um toque de um décimo de segundo leva a nave quase da base ao topo da tela. Para sentir a diferença, abra `?forca=1`.

O que também é diferente:

- Uma batida acaba o voo; o original dá 3 vidas no Fácil.
- Encostar no teto não machuca.
- Nunca aparece um vão fora do alcance da nave.
- O voo não tem fim: no original, a Lua acaba com 3 pontos e um quiz.
- Não há itens para pegar nem arma.
- Segurar também vale para o mouse; no original, só a barra de espaço segura.

## Publicar na Vercel

Este jogo mora numa pasta do repositório. Ao importar o repositório na Vercel, escolha `jogo-3d` em **Root Directory**. O resto (Vite, Bun e a pasta `dist`) ela reconhece sozinha.

## Créditos

- Violet, a NOVA-22 e a arte original são da Daniela. Os modelos 3D foram gerados no Higgsfield a partir dessa arte.
- A música, a voz, os miados, o impulso e a batida vêm do jogo original; os sinos, o motor e as lascas são feitos em código.
- Fonte: [Jersey 15](https://fonts.google.com/specimen/Jersey+15), licença OFL. [three.js](https://threejs.org), licença MIT. Os textos estão em `public/licencas.txt`.

© 2025 Nebula Dream Interactive. Todos os direitos reservados.
