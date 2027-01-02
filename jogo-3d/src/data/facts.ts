import type { WorldId } from './worlds';

/**
 * O texto de chegada de cada mundo, com as palavras da voz de boas-vindas, e as curiosidades que a NOVA-22 conta quando
 * a nave pega um módulo de dados. As fontes estão em docs/ciencia.md, e também como atualizar o número de luas, que
 * muda quase todo ano.
 */
export const FACTS: Record<WorldId, { arrival: string; facts: readonly string[] }> = {
  terra: {
    arrival: 'Bem-vindo à Terra, nosso lar, com gravidade padrão e atmosfera rica em oxigênio.',
    facts: [
      'A atmosfera da Terra bloqueia boa parte da radiação perigosa que vem do Sol.',
      'Cerca de 71% da superfície da Terra é coberta por água.',
      'Quase toda a água da Terra é salgada: cerca de 97% dela está nos oceanos.',
      'O gás mais comum no ar da Terra é o nitrogênio, com 78%. O oxigênio vem depois, com 21%.',
      'O campo magnético da Terra desvia a maior parte do vento solar, um sopro de partículas que vem do Sol.',
      'Os outros planetas têm nomes de deuses gregos e romanos. O nosso tem o mesmo nome do chão: terra.',
      'A rotação da Terra vai ficando mais lenta: em média, o dia cresce 1,7\u00a0milissegundo por século.',
      'A Terra dá uma volta em torno de si em 23\u00a0h\u00a056\u00a0min. O dia tem 24\u00a0h porque ela também anda em volta do Sol.',
      'Até hoje, a Terra é o único lugar conhecido com vida.',
    ],
  },
  mercurio: {
    arrival: 'Chegamos a Mercúrio. Cuidado com as extremas variações de temperatura e a gravidade reduzida.',
    facts: [
      'Mercúrio chega a 430\u00a0°C de dia e a −180\u00a0°C de noite: quase não tem ar para guardar o calor.',
      'Mercúrio é o menor planeta do Sistema Solar: tem pouco mais de um terço do diâmetro da Terra.',
      'Mercúrio gira devagar: leva 59\u00a0dias terrestres para dar uma volta em torno de si.',
      'O ano de Mercúrio é o mais curto dos oito planetas: a volta em torno do Sol leva 88\u00a0dias terrestres.',
      'Em Mercúrio, um dia dura dois anos de lá: de um nascer do Sol ao outro passam 176\u00a0dias terrestres.',
      'O núcleo de Mercúrio, de metal, é enorme: ocupa cerca de 80% do raio do planeta.',
      'Mercúrio não tem luas nem anéis.',
      'Mercúrio é o planeta mais próximo do Sol: fica, em média, a 58\u00a0milhões de km. A Terra, a 150\u00a0milhões.',
    ],
  },
  venus: {
    arrival: 'Vênus alcançado. Cuidado com a pressão atmosférica esmagadora e o calor extremo.',
    facts: [
      'Vênus gira ao contrário da Terra e da maioria dos planetas: lá, o Sol nasce no oeste.',
      'Dos oito planetas, Vênus é o que gira mais devagar: uma volta leva 243\u00a0dias terrestres, mais que o ano dele.',
      'Vênus é o planeta mais quente do Sistema Solar, com cerca de 465\u00a0°C: o ar de lá prende o calor.',
      'Vênus não tem luas nem campo magnético próprio.',
      'O ar de Vênus tem 96,5% de gás carbônico. No chão, a pressão é cerca de 90\u00a0vezes a da Terra.',
      'As nuvens de Vênus cobrem o planeta inteiro e têm gotas de ácido sulfúrico.',
      'Vênus é chamado de planeta irmão da Terra: tem 95% do diâmetro dela e pouco mais de 80% da massa.',
    ],
  },
  marte: {
    arrival: 'Marte alcançado. O Planeta Vermelho tem aproximadamente 40% da gravidade terrestre.',
    facts: [
      'O Olympus Mons, em Marte, é o vulcão mais alto que se conhece: tem uns 22\u00a0km, mais que o dobro do Everest.',
      'Marte tem duas luas pequenas, Fobos e Deimos. A maior, Fobos, tem uns 27\u00a0km de ponta a ponta.',
      'Fobos, lua de Marte, chega 3,8\u00a0cm mais perto dele a cada ano. Um dia vai bater no planeta ou virar um anel.',
      'Marte tem estações como a Terra, mas com quase o dobro da duração: o ano de lá tem 687\u00a0dias terrestres.',
      'As calotas polares de Marte são principalmente de gelo de água. No inverno, gás carbônico congela por cima.',
      'Marte é vermelho porque o ferro das rochas enferrujou e virou uma poeira que o vento espalhou pelo planeta.',
      'Um estudo de 2025 indica que a ferrugem que deixa Marte vermelho se formou com água fria, há bilhões de anos.',
      'As tempestades de poeira de Marte são as maiores do Sistema Solar: às vezes cobrem o planeta inteiro.',
    ],
  },
  jupiter: {
    arrival: 'Chegamos a Júpiter. Atenção à gravidade intensa, de 240% comparada à Terra.',
    facts: [
      'Nenhum outro planeta do Sistema Solar tem um campo magnético tão forte quanto o de Júpiter.',
      'Júpiter tem 115 luas confirmadas (em 2026). Galileu descobriu as quatro maiores em 1610.',
      'A Grande Mancha Vermelha de Júpiter é uma tempestade tão larga quanto a Terra, observada desde 1831.',
      'Júpiter é um gigante gasoso. Sem chão para frear os ventos, uma tempestade lá pode durar mais de um século.',
      'Júpiter também tem anéis. São de poeira e tão fracos que só foram descobertos em 1979, pela sonda Voyager\u00a01.',
      'Júpiter é feito quase só de hidrogênio e hélio, como o Sol. Faltou massa para ele virar uma estrela.',
      'Júpiter tem o dia mais curto dos oito planetas: dá uma volta em torno de si em 9\u00a0h\u00a055\u00a0min.',
      'O giro rápido de Júpiter cria ventos fortes, que separam as nuvens em faixas claras e escuras.',
      'Júpiter é o maior planeta do Sistema Solar: tem mais que o dobro da massa de todos os outros juntos.',
    ],
  },
  saturno: {
    arrival: 'Saturno alcançado. Observe os majestosos anéis, compostos principalmente de gelo e poeira.',
    facts: [
      'Os anéis de Saturno são quase só gelo de água, com um pouco de rocha e poeira.',
      'Os anéis de Saturno têm bilhões de pedaços, do tamanho de um grão de areia ao de uma casa.',
      'Saturno é o único planeta do Sistema Solar menos denso que a água: em um oceano gigante, ele flutuaria.',
      'Saturno tem 293 luas confirmadas (em 2026), mais que todos os outros planetas juntos.',
      'Titã, a maior lua de Saturno, é a única lua do Sistema Solar com atmosfera densa.',
      'Os anéis principais de Saturno têm uns 270\u00a0mil\u00a0km de ponta a ponta, mas só uns 10\u00a0m de espessura.',
      'Sete anéis de Saturno têm nome de letra, de A a G, mas fora de ordem: o mais perto do planeta é o D.',
      'Saturno é um gigante gasoso, feito quase só de hidrogênio e hélio: não tem chão onde pousar.',
    ],
  },
  lua: {
    arrival: 'Chegamos à Lua. Aproveite a gravidade de apenas 16% da Terra para manobras impressionantes.',
    facts: [
      'A Lua se afasta da Terra 3,8\u00a0cm por ano, por causa das marés.',
      'A Lua quase não tem atmosfera: sem vento nem chuva, as pegadas dos astronautas continuam lá.',
      'Na Lua, de um nascer do Sol ao outro passam cerca de 29,5\u00a0dias terrestres.',
      'Na Lua, você pesaria cerca de um sexto do que pesa na Terra.',
      'O chão da Lua é de regolito: poeira fina e pedaços de rocha, moídos por bilhões de anos de impactos.',
      'A Lua fica, em média, a 384.400\u00a0km da Terra. Nesse espaço caberiam umas 30 Terras em fila.',
      'Neil Armstrong foi a primeira pessoa a pisar na Lua, em 20 de julho de 1969, na missão Apollo\u00a011.',
      'As fases da Lua não são sombra da Terra: vemos a metade iluminada de um ângulo diferente a cada noite.',
      'A Lua tem pouco mais de um quarto do diâmetro da Terra.',
    ],
  },
  urano: {
    arrival: 'Chegamos a Urano. Este planeta gira deitado, com inclinação de 98\u00a0graus.',
    facts: [
      'Urano gira deitado, talvez por causa de uma batida com algo do tamanho da Terra, há muito tempo.',
      'Em Urano, cada estação dura uns 21\u00a0anos. No auge do inverno, quase metade do planeta não vê o Sol.',
      'Urano tem 29 luas conhecidas (em 2026). A maioria tem nome de personagem de Shakespeare.',
      'Urano é azul-esverdeado porque o metano da atmosfera absorve a luz vermelha.',
      'Urano é um gigante de gelo, mas esse “gelo” é um fluido quente e denso de água, metano e amônia.',
      'Urano tem 13 anéis conhecidos. Quase todos são escuros, e dez são bem estreitos.',
      'Urano foi o primeiro planeta descoberto com telescópio, em 1781. William Herschel achou que era um cometa.',
    ],
  },
  netuno: {
    arrival: 'Netuno alcançado. O planeta mais distante tem ventos de até 2.100\u00a0km/h, os mais fortes do Sistema Solar.',
    facts: [
      'A luz do Sol em Netuno é umas 900\u00a0vezes mais fraca que na Terra, mas os ventos de lá passam de 2.000\u00a0km/h.',
      'Netuno tem 16 luas conhecidas (em 2026). Tritão, com 2.700\u00a0km de diâmetro, é de longe a maior.',
      'A lua Tritão orbita Netuno ao contrário do giro do planeta: provavelmente foi capturada por ele.',
      'O metano deixa Netuno azul-claro, parecido com Urano. As fotos da Voyager\u00a02 exageravam o azul.',
      'Em 1989, Netuno tinha uma tempestade do tamanho da Terra. Em 1994, ela já tinha sumido. Depois vieram outras.',
      'A órbita de Netuno é quase um círculo: a distância até o Sol varia só uns 2%.',
      'Desvios na órbita de Urano denunciaram Netuno. Em 1846, ele foi achado bem perto de onde a matemática previa.',
    ],
  },
};
