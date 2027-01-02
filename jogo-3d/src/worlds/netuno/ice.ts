import { FrontSide, type Color, type IUniform, type Vector3 } from 'three';
import type { Tier } from '../../render/types';
import { Arches } from '../kit/arches';
import type { Assets } from '../kit/assets';
import { TONES_GLSL, veiledGlsl, type CloudSea, type SeaOptions, type Weather } from '../kit/clouds';
import { RUINS } from '../kit/rock';
import type { Air } from '../kit/sky';
import { frost } from './frost';

export interface IceOptions {
  tier: Tier;
  assets: Assets;
  air: Air;
  gravity: number;
  weather: Weather;
  /** O mar de onde o gelo sai. */
  sea: CloudSea;
  /** O céu e o mar que o gelo espelha. */
  mirror: { zenith: Color; horizon: Color; ground: Color };
  /** Onde está o fogo dos motores. */
  fire: IUniform<Vector3>;
}

/**
 * O mar que se veria através do pé do gelo: as contas de `sea`, em kit/clouds.ts, com a esteira e o redemoinho, menos as sombras.
 * `level` é a altura do mar ali.
 */
const behindGlsl = (tier: Tier, { size, detail, calm = 0.6, deep = 0 }: SeaOptions) => /* glsl */ `
uniform sampler2D uDrawing, uBaked, uDetail, uSwirl; uniform vec4 uVeil, uWide; uniform vec2 uRun;
${TONES_GLSL}
${veiledGlsl({ detail })}
vec2 onMap(vec2 p) { return p / vec2(${size.map((n) => n.toFixed(1)).join(', ')}) + 0.5; }
vec3 behind(vec3 ray, float level) {
  vec2 p = cameraPosition.xz + ray.xz * (cameraPosition.y - level) / max(-ray.y, 0.2);
  vec3 swirl = texture2D(uSwirl, onMap(p)).rgb;
  float fine = (texture2D(uDetail, p * ${(1 / detail[0]).toFixed(6)}).r - 0.5) * (1.0 - ${calm.toFixed(2)} * swirl.b);
  ${
    tier > 0
      ? /* glsl */ `vec2 run = (swirl.rg - 0.5) * uVeil.w * 12.0;
  float a = fract(uTime / 6.0), b = fract(a + 0.5);
  float tone = mix(texture2D(uDrawing, onMap(p - run * (a - 0.5))).r, texture2D(uDrawing, onMap(p - run * (b - 0.5))).r, abs(a * 2.0 - 1.0));`
      : 'float tone = texture2D(uDrawing, onMap(p)).r;'
  }
  float region = (textureLod(uDrawing, onMap(p.yx * vec2(0.23, 0.41) + 90.0), 5.0).r - 0.42) * 5.0;
  float thin = 1.0 - ${deep.toFixed(3)} * smoothstep(0.02, 0.5, -ray.y / length(ray));
  float light = texture2D(uBaked, onMap(p)).r * (1.0 + fine * uVeil.z) * thin;
  vec3 c = cloud(clamp(tone + mix(uWide.z, uWide.w, smoothstep(-45.0, 45.0, p.x)) + 0.1 * region + 0.1 * fine, 0.0, 1.0), light);
  return veiled(c, p, ray.xz / max(-ray.y, 0.05), fine, 0.55 * region + 0.3 * (tone - 0.45) - 0.6 * swirl.b, uVeil.y, 1.0, thin);
}`;

/**
 * Portais de Netuno: paredões de gelo rachado. O gelo não é transparente de verdade: a luz que chega a cada ponto por dentro
 * dele foi traçada raio a raio e vem na folha, e as bolhas e rachaduras lá dentro são o mesmo ladrilho, lido mais fundo.
 */
export const iceArches = ({ tier, assets, air, gravity, weather, sea, mirror, fire }: IceOptions): Arches =>
  new Arches({
    tier,
    assets,
    ground: (x, z) => sea.height(x, z),
    gravity,
    // No nível 0 quem se parte é a malha de longe: a outra, aberta em pedaços, passa do que ele aguenta.
    lean: tier === 0,
    material: (patch) =>
      air.material({
        vertexColors: true,
        shadowSide: FrontSide,
        key: `portal${tier}`,
        patch: (shader) => {
          Object.assign(shader.uniforms, sea.uniforms, weather.uniforms, { uZenith: { value: mirror.zenith }, uHorizon: { value: mirror.horizon }, uSea: { value: mirror.ground }, uFire: fire });
          patch(shader);
          // Há quantos segundos o pedaço se soltou: o miolo se acende e apaga.
          shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vAge;').replace(
            'vPieceSun = breakUp(transformed);',
            /* glsl */ `vPieceSun = breakUp(transformed);
            vAge = 0.0;
            for (int i = 0; i < ${RUINS}; i++) if (uBreak[i].y >= 0.0 && abs(uBreak[i].x - getIndirectIndex(gl_DrawID)) < 0.5) vAge = uBreak[i].y;`,
          );
        },
      }),
    // Dali em diante o ar já virou céu. No nível mais leve, a troca pela malha simples vem antes.
    gone: 400,
    near: [60, 120, 150][tier],
    farShade: tier === 0 || 20,
    leaves: async (uniforms) => frost(tier, await assets.texture(`geada-${Math.min(1, tier)}.webp`, { anisotropy: [1, 4, 8][tier] }), uniforms, gravity, air, mirror.horizon),
    skin: {
      grain: 2.6,
      head: `uniform vec3 uZenith, uHorizon, uSea, uFire; varying float vAge;\n${behindGlsl(tier, sea.options)}`,
      paint: /* glsl */ `
        vec3 eye = normalize(vViewPosition * mat3(viewMatrix));
        // Por dentro, a fratura do gelo é em concha: curva e ondulada. A normal da parede, alisada, desfaz as dobras dos triângulos.
        float depth = clamp(-vSheet.y - 1.0, 0.0, 1.0);
        if (inner > 0.5) {
          float wave = dot(vRockP, vec3(5.1, 3.7, 4.3)) + 4.0 * sin(dot(vRockP, vec3(1.3, -1.1, 0.9)));
          facing = rockN = normalize(0.06 * facing + vRockN + 0.14 * cos(wave) * vec3(0.63, 0.45, 0.53));
        }
        float front = clamp(dot(eye, rockN), 0.0, 1.0);
        // Lá dentro: o ladrilho de rachaduras e bolhas a um metro de fundo, que anda com o olhar.
        vec3 deep = (vRockP - (eye - rockN * (front - 0.66)) * 1.3) * 0.137;
        vec3 side = abs(facing);
        bool flank = side.x > side.y && side.x > side.z, flat_ = !flank && side.y > side.z;
        float veil = texture2D(uGrain, flank ? deep.zy : flat_ ? deep.xz : deep.xy).z;
        ${
          tier > 0
            ? /* glsl */ `// A folha tem 6 cm por ponto e, de perto, viraria borrão: o ladrilho entra outra vez, miúdo, com lascas, trincas e bolhas.
        float close = smoothstep(20.0, 8.0, length(vViewPosition));
        // Torcido e sem as manchas grandes, ele não se repete à vista numa parede lisa.
        vec3 fleck = vRockP.yzx * 0.41 + 0.1 * sin(vRockP.zxy * 1.7 + 1.9 * sin(vRockP.yzx * 0.7));
        vec2 spot = flank ? fleck.xy : flat_ ? fleck.yz : fleck.xz;
        vec3 bit = texture2D(uGrain, spot).xyz;
        vec2 dent = (bit.xy * 2.0 - 1.0) * close;
        bit.z = (bit.z - texture2D(uGrain, spot, 5.0).z) * close;
        g += 7.0 * (flank ? vec3(0.0, dent) : flat_ ? vec3(dent.y, 0.0, dent.x) : vec3(dent.y, dent.x, 0.0));
        // A borda da sombra quebra nas lascas em vez de descer lisa.
        light += light * (1.0 - light) * (9.0 * dent.x + 4.0 * bit.z);
        m = clamp(m + 2.2 * bit.z, 0.0, 1.0);
        veil = clamp(veil + 1.2 * bit.z, 0.0, 1.0);`
            : ''
        }
        // Luz que atravessou o gelo até aqui. O vermelho morre primeiro: fino é azul-piscina, fundo é petróleo, e o miolo, quase preto.
        // No pedaço solto ela entra por todos os lados, e a face que era funda clareia.
        float whole = (1.0 - inner) * (1.0 - vPieceSun.w);
        float through = inner > 0.5 ? mix(0.4, 0.1, smoothstep(0.0, 0.4, depth)) + 0.35 * veil : mix(0.16 + 0.3 * veil, 1.5 * pow(sheet.b, 4.0), whole);
        // O sol da folha, relido sem o ladrilho: na pedra ele morde a beirada da sombra, e no gelo liso isso viraria grão de areia.
        float plane = mix(smoothstep(0.26, 0.36, light) * max(0.0, light - 0.28) / 0.72, max(0.0, dot(rockN, vPieceSun.xyz)), vPieceSun.w);
        // A parede em volta do vão é gelo limpo e fundo: escura, ela faz as bordas e a luz que vem de trás saltarem à vista.
        float wall = whole * smoothstep(0.4, 0.9, rockN.z) * smoothstep(9.5, 5.0, length(vRockP.xy * vec2(0.75, 1.0)));
        // No caminho da nave, o peitoril é claro e a face debaixo dele é funda: nos dois a asa se recorta, e num tom do meio sumiria.
        float lane = whole * smoothstep(7.0, 4.0, abs(vRockP.x)), sill = lane * smoothstep(0.35, 0.75, rockN.y) * smoothstep(0.9, 0.4, abs(vRockP.y + 2.7));
        lane *= smoothstep(0.2, 0.6, rockN.z) * smoothstep(-2.7, -3.1, vRockP.y) * (1.0 - sill);
        // Numa face grande e escura, o ladrilho do relevo apareceria repetido.
        g *= 1.0 - 0.5 * wall;
        // O relevo miúdo mal escurece a face: a luz volta espalhada de dentro dela.
        sun = max(0.0, plane - 0.2 * dot(g, vPieceSun.xyz) * smoothstep(0.0, 0.3, plane));
        // O sol também entra pela face e se espalha logo abaixo dela.
        through = clamp((through + 0.1 * plane) * (0.3 + 2.2 * veil), 0.0, 1.0);
        vec3 glow = pow(vec3(through), vec3(1.3, 1.0, 0.92)) * vec3(0.52, 0.9, 1.16);
        // Nem a fresta mais funda é preta: o gelo inteiro guarda um resto de azul, e é nele que se veem as trincas.
        glow += vec3(0.006, 0.022, 0.04) * (0.35 + 2.2 * veil) * (1.0 - through);
        // A face que acabou de se abrir brilha, e logo esfria.
        if (inner > 0.5) glow *= 0.5 + 0.9 * exp(-1.6 * vAge);
        // Neve nos patamares, e geada fosca onde o vento bate. Ela cresce por baixo do relevo: a beirada é um degradê, não um recorte.
        // Nas bordas do vão quase não assenta: ali o gelo tem de acender.
        float bare = (1.0 - inner) * (1.0 - 0.8 * smoothstep(1.1, 0.2, abs(abs(vRockP.y) - 2.7)) * smoothstep(7.5, 5.5, abs(vRockP.x)));
        float snow = bare * smoothstep(0.62, 0.8, dust + 0.25 * (m - 0.32));
        float rime = bare * smoothstep(0.32, 0.8, dust + 0.14 * (m - 0.3)) * (1.0 - snow) * (1.0 - 0.7 * wall);
        // O gelo limpo quase não devolve luz, fora as rachaduras, que são brancas; a pele gasta pelo vento é de um cinza frio.
        vec3 body = mix(vec3(0.014, 0.036, 0.055), vec3(0.13, 0.18, 0.22), smoothstep(0.3, 0.8, m)) * vColor.rgb;
        diffuseColor.rgb = mix(mix(body, vec3(0.13, 0.185, 0.25) * (0.85 + 0.5 * m), rime), vec3(0.37, 0.47, 0.58) * (0.72 + 0.8 * m), snow);
        // De frente para o voo o sol só raspa: a face fica funda, e as que se viram para ele acendem ao lado dela.
        float turned = smoothstep(0.5, 0.82, plane + 0.35 * dot(g, vPieceSun.xyz));
        diffuseColor.rgb *= (0.5 + 0.75 * turned) * (1.0 - 0.58 * wall) * (1.0 - 0.65 * lane);
        // Onde o gelo é fino, a luz passa também pela neve: sem isso ela viraria mancha cinza na borda acesa do vão.
        float clear = 1.0 - max(0.9 * snow, 0.6 * rime) * (1.0 - 0.7 * whole * sheet.b * sheet.b);
        glow *= clear * (1.0 - 0.4 * wall) * (1.0 - 0.75 * lane) * (1.0 + 0.6 * sill);
        // Rente ao olho o gelo espelha: o clarão do horizonte, o alto escuro ou o mar.
        vec3 bent = normalize(rockN + 0.25 * g);
        vec3 away = reflect(-eye, bent);
        vec3 seen = mix(uHorizon, away.y > 0.0 ? uZenith : uSea, smoothstep(0.0, 0.55, abs(away.y)));
        glow += seen * (0.02 + 0.5 * pow(1.0 - clamp(dot(eye, bent), 0.0, 1.0), 4.0)) * clear * (0.25 + 0.75 * rockBounce);
        // À sombra, a luz do céu entra no gelo limpo em vez de voltar: só a neve e a geada a devolvem.
        rockBounce *= 1.0 - 0.72 * clear;
        // A lasca virada para o sol vira prata, e a vizinha continua funda: é isso que diz que o gelo é liso e partido em planos.
        vec3 half_ = normalize(eye + vPieceSun.xyz);
        float silver = smoothstep(0.5, 0.92, plane + 0.4 * dot(g, half_));
        float spark = pow(clamp(dot(normalize(rockN + 2.0 * g), half_), 0.0, 1.0), 90.0);
        glow += vec3(0.9, 1.0, 1.12) * plane * (1.0 - 0.8 * snow) * (1.0 - 0.6 * wall) * (0.3 * silver * silver * (0.7 + 0.8 * m) + 0.3 * spark);
        // O fogo dos motores pinta de leve o gelo por onde passa.
        vec3 place = cameraPosition - vViewPosition * mat3(viewMatrix), flame = uFire - place;
        glow += vec3(0.35, 0.6, 1.0) * (0.06 + 0.4 * diffuseColor.r) * (0.35 + 0.65 * max(0.0, dot(normalize(flame), rockN))) * 1.6 / (1.0 + dot(flame, flame) * 0.35);
        // O portal depois do próximo fica mais pálido: o olho sabe qual vem antes. Mas não tanto quanto a nave, que passa na frente dele.
        float later = smoothstep(uNext + 4.0, uNext + 46.0, vViewPosition.z);
        glow = mix(glow, vec3(0.055, 0.12, 0.27), 0.75 * later);
        // Rente ao mar o gelo some dentro da névoa: nada de linha onde um entra no outro.
        float rise = mix(vRockY, place.y + 0.5, vPieceSun.w), low = 0.0;
        if (rise < 3.5) {
          vec3 beyond = behind(-vViewPosition * mat3(viewMatrix), place.y - rise);
          float puff = texture2D(uDetail, vec2(place.x * 0.05 + 0.012 * uTime, place.z * 0.05 + rise * 0.08 - 0.02 * uTime)).r - 0.5;
          low = 1.0 - smoothstep(0.3, 2.3, rise + 1.6 * puff * smoothstep(0.0, 1.2, rise));
          // A esteira que passa rente ao pé acende o gelo de baixo para cima.
          glow = mix(glow + 0.4 * beyond * exp(-0.9 * rise) * smoothstep(3.5, 2.5, rise), beyond, low);
        }
        diffuseColor.rgb *= (1.0 - 0.7 * later) * (1.0 - low);
        totalEmissiveRadiance += glow;`,
    },
  });
