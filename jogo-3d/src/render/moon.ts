import {
  MeshLambertMaterial,
  Vector2,
  type Material,
  type MeshLambertMaterialParameters,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';

/**
 * A Lua não tem ar: nada some na névoa. Para os objetos não aparecerem do nada, o chão se curva
 * e eles sobem por trás do horizonte. Só o desenho é curvado; a física e as sombras não.
 */
const BEND_GLSL = /* glsl */ `
float bendDist = length(mvPosition.xz);
float bendExtra = max(0.0, bendDist - 300.0);
mvPosition.xyz -= (bendDist * bendDist / 16000.0 + bendExtra * bendExtra * 0.0025) * viewMatrix[1].xyz;
gl_Position = projectionMatrix * mvPosition;
`;

/**
 * Como a poeira lunar reflete a luz (Lunar-Lambert mais o brilho de oposição em volta da sombra
 * de quem olha). O Lambert comum deixa a Lua com cara de gesso.
 */
const BRDF_GLSL = /* glsl */ `
float moonPhase(float x) { return 0.30 + 0.70 * exp(-1.1 * x) + 0.10 * exp(-9.0 * x); }
void RE_Direct_Moon(const in IncidentLight l, const in vec3 p, const in vec3 n, const in vec3 v,
  const in vec3 cc, const in LambertMaterial m, inout ReflectedLight r) {
  float mu0 = saturate(dot(n, l.direction));
  float mu = max(dot(n, v), 0.05);
  float x = sqrt(max(0.0, 2.0 - 2.0 * dot(v, l.direction)));
  float L = saturate(1.0 - x * (1.13 - x * (0.86 - 0.33 * x)));
  float D = mix(mu0, min(2.0 * mu0 / (mu0 + mu), 1.5), L);
  r.directDiffuse += l.color * m.diffuseColor * RECIPROCAL_PI * D * moonPhase(x);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Moon
`;

/** Acrescenta a curvatura do horizonte a qualquer material do mundo. */
function bendShader(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n${BEND_GLSL}`);
}

export function bendMaterial<M extends Material>(material: M, key = 'bend'): M {
  material.onBeforeCompile = bendShader;
  material.customProgramCacheKey = () => key;
  return material;
}

export interface MoonOptions extends MeshLambertMaterialParameters {
  /** Textura repetida: RG = inclinação, B = altura, A = variação de claridade. */
  detail?: Texture;
  /** Metros por repetição e força do relevo fino. */
  detailScale?: number;
  detailStrength?: number;
  /** 3 amostras giradas escondem a repetição; 1 basta em aparelhos fracos. */
  detailTaps?: 1 | 3;
  /**
   * `xz` projeta de cima (chão). `triplanar` serve para rocha em pé; nesse caso o material precisa
   * de coordenadas do próprio objeto, para o desenho não escorregar quando a peça muda de altura.
   */
  projection?: 'xz' | 'triplanar';
  /** Mudança extra no shader, depois das que este arquivo já faz. */
  patch?: (shader: WebGLProgramParametersWithUniforms) => void;
  key?: string;
}

/** Material da poeira e da rocha lunar: reflexão, relevo fino e horizonte curvo. */
export function moonMaterial(options: MoonOptions = {}): MeshLambertMaterial {
  const { detail, detailScale = 16, detailStrength = 0.6, detailTaps = 3, projection = 'xz', patch, key = '', ...params } = options;
  const material = new MeshLambertMaterial(params);
  const uniforms = { uDetail: { value: detail ?? null }, uDetailP: { value: new Vector2(1 / detailScale, detailStrength) } };
  material.onBeforeCompile = (shader) => {
    bendShader(shader);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_lambert_pars_fragment>',
      `#include <lights_lambert_pars_fragment>\n${BRDF_GLSL}`,
    );
    if (detail) {
      Object.assign(shader.uniforms, uniforms);
      const tri = projection === 'triplanar';
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vMoonP;\nvarying vec3 vMoonN;`)
        .replace(
          '#include <begin_vertex>',
          tri
            ? `#include <begin_vertex>\nvMoonP = position; vMoonN = normal;`
            : `#include <begin_vertex>\nvec4 moonW = vec4(transformed, 1.0);
              #ifdef USE_INSTANCING
                moonW = instanceMatrix * moonW;
              #endif
              vMoonP = (modelMatrix * moonW).xyz; vMoonN = vec3(0.0, 1.0, 0.0);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vMoonP; varying vec3 vMoonN;
          uniform sampler2D uDetail; uniform vec2 uDetailP;`,
        )
        .replace('#include <normal_fragment_maps>', tri ? TRIPLANAR_GLSL : xzGlsl(detailTaps));
    }
    patch?.(shader);
  };
  material.customProgramCacheKey = () => `moon|${detail ? projection + detailTaps : 'plain'}|${key}`;
  return material;
}

const xzGlsl = (taps: 1 | 3) => /* glsl */ `
{
  vec2 w = vMoonP.xz * uDetailP.x;
  vec4 a = texture2D(uDetail, w);
  vec2 g = a.xy * 2.0 - 1.0;
  float tone = 0.78 + 0.25 * a.a + 0.2 * a.b;
  ${
    taps === 3
      ? /* glsl */ `
  const mat2 R1 = mat2(0.8, 0.6, -0.6, 0.8);
  const mat2 R2 = mat2(0.28, 0.96, -0.96, 0.28);
  vec4 b = texture2D(uDetail, R1 * w * 3.7);
  vec4 c = texture2D(uDetail, R2 * w * 0.219);
  g += 0.7 * ((b.xy * 2.0 - 1.0) * R1) + 0.35 * ((c.xy * 2.0 - 1.0) * R2);
  tone = 0.78 + 0.25 * c.a + 0.2 * a.b;`
      : ''
  }
  normal = normalize(normal - mat3(viewMatrix) * vec3(g.x, 0.0, g.y) * uDetailP.y);
  diffuseColor.rgb *= tone;
}
`;

// A face de verdade escolhe a projeção; a normal suavizada esticaria a textura nas quinas.
const TRIPLANAR_GLSL = /* glsl */ `
vec3 moonFace = normalize(cross(dFdx(vMoonP), dFdy(vMoonP)));
{
  vec3 w = pow(abs(moonFace), vec3(4.0));
  w /= (w.x + w.y + w.z);
  vec3 p = vMoonP * uDetailP.x;
  vec4 a = texture2D(uDetail, p.zy), b = texture2D(uDetail, p.xz), c = texture2D(uDetail, p.xy);
  vec3 g = vec3(0.0, a.y * 2.0 - 1.0, a.x * 2.0 - 1.0) * w.x
         + vec3(b.x * 2.0 - 1.0, 0.0, b.y * 2.0 - 1.0) * w.y
         + vec3(c.x * 2.0 - 1.0, c.y * 2.0 - 1.0, 0.0) * w.z;
  vec4 m = a * w.x + b * w.y + c * w.z;
  normal = normalize(normal - mat3(viewMatrix) * g * uDetailP.y);
  diffuseColor.rgb *= 0.72 + 0.3 * m.a + 0.3 * m.b;
}
`;
