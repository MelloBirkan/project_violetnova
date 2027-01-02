# VioletNova 3D

O [VioletNova](../README.md) inteiro em 3D realista, para jogar no navegador do computador ou do celular. Da Terra a Netuno, cada mundo tem o próprio chão, o próprio céu e a própria gravidade: é ela que muda o jeito de pilotar.

**Segure** a barra de espaço, o dedo ou o mouse para subir e **solte** para descer. Passe pelos vãos até somar os pontos do mundo; a nave segue sozinha para o próximo.

| Tecla | O que faz |
| --- | --- |
| Espaço, seta para cima, clique ou toque | Liga o motor |
| W | Atira, com a arma ativa |
| C | Troca o modo de controle: segurar, ou um impulso por toque |
| Esc | Pausa. Ali se regulam os volumes da música, dos efeitos e das vozes, com o dedo, o mouse ou as setas para os lados. Na viagem, volta ao menu |
| M | Liga e desliga o som |

## Rodar

```bash
bun install
bun run dev      # http://localhost:5173
bun test
bun run build    # gera dist/, um site estático
```

## Onde mexer

- `src/config.ts`: os números que mudam a sensação do jogo (motor, vãos, velocidade, câmera, sol).
- `src/data/`: mundos, níveis, falas da NOVA-22, conversa de abertura, curiosidades, músicas e créditos. As fontes da ciência estão em [docs/ciencia.md](docs/ciencia.md).
- `src/sim/`: a física, os portais, os itens e a arma, sem nada de desenho.
- `src/flow/`: que tela vem depois de qual, o progresso guardado e quando a NOVA-22 fala.
- `src/worlds/<mundo>/`: o que é de cada mundo. `src/worlds/kit/` tem as peças que eles dividem.
- `src/render/`: nave, câmera, itens, tiros, luz e imagem final.
- `src/scenes/`: as cenas com a Violet, que só aparece fora do voo.
- `src/ui/`: placar e telas.
- `src/audio/`: música, vozes e efeitos. Os volumes de cada som estão em `volume.ts`; os que a pessoa regula, em `src/data/volumes.ts`.
- `src/app.ts` e `src/flight.ts`: onde tudo isso se encontra.
- `src/pace.ts` e `src/quality.ts`: o que segura a taxa de quadros. O próximo mundo é montado aos poucos atrás da cabine, e num aparelho lento a nitidez desce um degrau de cada vez.
- `scripts/`: o que gera os arquivos de `public/`. Cada um explica no começo do que precisa.

## Endereços úteis

| Endereço | O que faz |
| --- | --- |
| `?mundo=marte` | Abre direto no voo daquele mundo |
| `?nivel=medio` | Escolhe o nível: `facil`, `medio` ou `dificil` |
| `?controle=toque` | Um impulso por toque, em vez de segurar |
| `?livre` | Voo sem fim, com recorde próprio |
| `?q=0`, `?q=1`, `?q=2` | Força o gráfico leve, médio ou completo |
| `?piloto` | O jogo joga sozinho |
| `?semente=7` | Repete sempre o mesmo percurso |

`nivel` e `controle` valem junto de `mundo`, `livre` ou `piloto`. Nenhum endereço mexe no progresso guardado.

## O que vem do jogo original

Os nove mundos na mesma ordem, com a mesma gravidade e os mesmos pontos; os três níveis, com as vidas e as chances de cada item; os tempos entre um obstáculo e outro; a arma, o escudo depois da batida e os dois modos de controle. A física usa os números do pygame (`CFG.original` em `src/config.ts`), convertidos de pixels para metros.

O que é diferente:

- **Não há quiz.** Com os pontos do mundo completos, a nave viaja direto para o seguinte. As explicações das perguntas viraram curiosidades, que o módulo de dados azul faz a NOVA-22 contar.
- **A força do motor mudou em quatro mundos.** Em Mercúrio, em Marte e na Lua ela é menor, porque um toque curto levava a nave quase de uma borda à outra. Em Júpiter também: com a força original, segurar um instante a mais já jogava a nave na rocha.
- **Os vãos são sempre possíveis.** No original, alguns nasciam encostados no chão ou no teto, e a altura era sorteada sem olhar a do vão anterior. Aqui cada um fica ao alcance de quem sai do outro: no Médio e no Difícil, o sobe e desce é menor.
- **Atravessar o vão é mais rápido.** A altura livre é a mesma, mas a rocha é menos comprida. Na Terra a nave passava 0,8 s lá dentro, e aqui passa 0,4; em Netuno, 0,5 e 0,3. No Difícil a nave ainda corre mais, para uma rocha não colar na outra, e passa em 0,3 e 0,15. O tempo entre um obstáculo e outro não mudou.
- **Os itens são maiores e sempre dá para buscá-los.** No original eles podiam nascer em cima da rocha ou longe demais.
- **Cada mundo espera o primeiro aperto.** No original a nave já começava caindo.
- **Encostar no teto não tira vida.**
- **A rocha em que a nave bate, com vida de sobra, se desfaz.**
- **O jogo lembra mais coisas:** o nível, o modo de controle, os volumes e o recorde de cada mundo. O mundo mais distante e as músicas que ele abre valem em qualquer nível; o lugar onde a pessoa parou, só no Fácil, como no original.
- **Há pausa, e o menu tem música.** A do Player continua tocando para quem sai dele.

## Publicar na Vercel

Este jogo mora numa pasta do repositório. Ao importar o repositório na Vercel, escolha `jogo-3d` em **Root Directory**. O resto (Vite, Bun e a pasta `dist`) ela reconhece sozinha. O endereço da imagem que aparece quando alguém manda o link (`public/convite.jpg`) também sai dela, na hora de montar. O caminho é esse: pelo comando `vercel`, o plano gratuito recusa pastas acima de 100 MB, e esta passa disso.

## Créditos

- Violet, NOVA-22 e a arte original: Daniela Brazolin Flauto. Programação do jogo original: Marcello Gonzatto Birkan.
- As cenas com a Violet e os céus dos mundos foram gerados no Higgsfield, a partir dessa arte. A nave é construída por `scripts/nave.py`; as fotos de estúdio usadas na pintura dela também vieram de lá.
- As músicas, as vozes, os miados, o impulso, a batida e a explosão vêm do jogo original. O resto do som é feito em código.
- Rochas e chão: partes escaneadas do [Poly Haven](https://polyhaven.com) (CC0) e relevo da Lua da NASA. A Terra vista da Lua é uma foto da NASA.
- A lista completa, com as licenças, está em `public/licencas.txt`.

© 2025 Nebula Dream Interactive. Todos os direitos reservados.
