import { FrontSide, type Color, type IUniform, type Vector3 } from 'three';
import type { Tier } from '../../render/types';
import { Arches } from '../kit/arches';
import type { Assets } from '../kit/assets';
import { RUINS } from '../kit/rock';
import type { Air } from '../kit/sky';
import { frost } from './frost';

export interface IceOptions {
  tier: Tier;
  assets: Assets;
  air: Air;
  gravity: number;
  ground: (x: number, z: number) => number;
  /** O céu e o mar que o gelo espelha: as cores de `look.mirror`. */
  mirror: { zenith: Color; horizon: Color; ground: Color };
  /** Onde está o fogo dos motores. */
  fire: IUniform<Vector3>;
}

/**
 * Portais de Netuno: paredões de gelo rachado. O gelo não é transparente de verdade: a luz que chega a cada ponto por dentro
 * dele foi traçada raio a raio e vem na folha, e as bolhas e rachaduras lá dentro são o mesmo ladrilho, lido mais fundo.
 */
export const iceArches = ({ tier, assets, air, gravity, ground, mirror, fire }: IceOptions): Arches =>
  new Arches({
    tier,
    assets,
    ground,
    gravity,
    material: (patch) =>
      air.material({
        vertexColors: true,
        shadowSide: FrontSide,
        key: `portal${tier}`,
        patch: (shader) => {
          Object.assign(shader.uniforms, { uZenith: { value: mirror.zenith }, uHorizon: { value: mirror.horizon }, uSea: { value: mirror.ground }, uFire: fire });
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
    leaves: async (uniforms) => frost(tier, await assets.texture(`geada-${tier}.webp`, { anisotropy: [1, 4, 8][tier] }), uniforms, gravity, air, mirror.horizon),
    skin: {
      grain: 2.6,
      head: 'uniform vec3 uZenith, uHorizon, uSea, uFire; varying float vAge;',
      paint: /* glsl */ `
        vec3 eye = normalize(vViewPosition * mat3(viewMatrix));
        float front = clamp(dot(eye, rockN), 0.0, 1.0);
        // Lá dentro: o ladrilho de rachaduras e bolhas a um metro de fundo, que anda com o olhar.
        vec3 deep = (vRockP - (eye - rockN * (front - 0.66)) * 1.3) * 0.137;
        vec3 side = abs(facing);
        float veil = texture2D(uGrain, side.z > max(side.x, side.y) ? deep.xy : side.x > side.y ? deep.zy : deep.xz).z;
        // Luz que atravessou o gelo até aqui. O vermelho morre primeiro: fino é azul-piscina, fundo é petróleo, e o miolo, quase preto.
        float through = inner > 0.5 ? 0.3 + 0.5 * veil : 1.25 * pow(sheet.b, 3.0);
        // O relevo miúdo quebra o brilho, mas mal escurece a face: a luz volta espalhada de dentro dela.
        sun += 0.6 * dot(g, vPieceSun.xyz) * (1.7 - 0.9 * dust) * smoothstep(0.0, 0.3, sun);
        // O sol também entra pela face e se espalha logo abaixo dela.
        through = clamp((through + 0.05 * sun) * (0.45 + 1.7 * veil) * (0.85 + 0.45 * m), 0.0, 1.0);
        vec3 glow = pow(vec3(through), vec3(1.2, 1.0, 0.92)) * vec3(0.42, 0.88, 1.2) + vec3(0.005, 0.012, 0.024) * veil;
        // O vão é a parte mais clara: é por ele que a luz do horizonte entra.
        if (inner > 0.5) glow *= 0.35 + 1.5 * exp(-1.6 * vAge);
        // Neve nos patamares, e geada áspera onde o vento bate.
        float snow = (1.0 - inner) * smoothstep(0.62, 0.8, dust + 0.4 * (m - 0.32));
        float rime = (1.0 - inner) * smoothstep(0.12, 0.6, dust + 0.5 * (m - 0.32)) * (1.0 - snow);
        // O gelo limpo quase não devolve luz; a pele gasta pelo vento, ao sol, é quase branca.
        vec3 body = vec3(0.085, 0.108, 0.12) * (0.65 + 1.1 * m);
        diffuseColor.rgb = mix(mix(body, vec3(0.36, 0.42, 0.47) * (0.8 + 0.6 * m), 0.8 * rime), vec3(0.64, 0.72, 0.78) * (0.9 + 0.3 * m), snow) * vColor.rgb;
        float clear = 1.0 - max(0.9 * snow, 0.45 * rime);
        glow *= clear;
        // Rente ao olho o gelo espelha: o clarão do horizonte, o alto escuro ou o mar.
        vec3 bent = normalize(rockN + 0.35 * g);
        vec3 away = reflect(-eye, bent);
        vec3 seen = mix(uHorizon, away.y > 0.0 ? uZenith : uSea, smoothstep(0.0, 0.55, abs(away.y)));
        glow += seen * (0.02 + 0.5 * pow(1.0 - clamp(dot(eye, bent), 0.0, 1.0), 4.0)) * clear * (0.25 + 0.75 * rockBounce);
        // À sombra, a luz do céu entra no gelo limpo em vez de voltar: só a neve e a geada a devolvem.
        rockBounce *= 1.0 - 0.72 * clear;
        // O sol acende só as facetas que o devolvem para a câmera: o brilho é seco e quebrado.
        vec3 half_ = normalize(eye + vPieceSun.xyz);
        float glint = pow(clamp(dot(normalize(rockN + 2.0 * g), half_), 0.0, 1.0), 60.0) * sun * (1.0 - 0.6 * snow);
        glow += vec3(0.95, 1.05, 1.2) * glint * (0.35 + 1.5 * m);
        // O fogo dos motores pinta de leve o gelo por onde passa.
        vec3 flame = uFire - (cameraPosition - vViewPosition * mat3(viewMatrix));
        glow += vec3(1.0, 0.42, 0.14) * (0.12 + 0.5 * diffuseColor.r) * (0.35 + 0.65 * max(0.0, dot(normalize(flame), rockN))) * 1.6 / (1.0 + dot(flame, flame) * 0.35);
        // O portal depois do próximo fica mais pálido: o olho sabe qual vem antes.
        float later = smoothstep(uNext + 4.0, uNext + 46.0, vViewPosition.z);
        diffuseColor.rgb *= 1.0 - 0.5 * later;
        totalEmissiveRadiance += mix(glow, vec3(0.035, 0.085, 0.2), 0.55 * later);`,
    },
  });
