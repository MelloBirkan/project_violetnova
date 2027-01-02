import { RedFormat, RepeatWrapping, SRGBColorSpace, TextureLoader, type Group, type Texture } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface TextureOptions {
  /** Imagem para os olhos. Sem isto são dados, lidos como foram gravados. */
  color?: boolean;
  /** Um canal só: um quarto da memória de vídeo. */
  gray?: boolean;
  repeat?: boolean;
  anisotropy?: number;
}

/** Arquivos de uma pasta de `public`. Guarda as texturas que abriu, para devolver a memória quando a nave vai embora. */
export class Assets {
  readonly textures = new Set<Texture>();

  constructor(private readonly folder: string) {}

  /** A linha 0 da textura é a de cima da imagem, como nos modelos. */
  async texture(file: string, { color, gray, repeat, anisotropy = 1 }: TextureOptions = {}): Promise<Texture> {
    const map = this.keep(await again(() => new TextureLoader().loadAsync(this.url(file))));
    // Abre a imagem fora do fio principal: sem isto, a primeira vez que ela aparece trava um quadro.
    await map.image.decode();
    map.flipY = false;
    map.anisotropy = anisotropy;
    if (color) map.colorSpace = SRGBColorSpace;
    if (gray) map.format = RedFormat;
    if (repeat) map.wrapS = map.wrapT = RepeatWrapping;
    return map;
  }

  async model(file: string): Promise<Group> {
    return (await again(() => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(this.url(file)))).scene;
  }

  json<T>(file: string): Promise<T> {
    return again(async () => {
      const answer = await fetch(this.url(file));
      if (!answer.ok) throw new Error(`${answer.status} ${file}`);
      return (await answer.json()) as T;
    });
  }

  /** Textura feita em código, para sair junto com as outras. */
  keep<T extends Texture>(texture: T): T {
    this.textures.add(texture);
    return texture;
  }

  dispose(): void {
    for (const t of this.textures) t.dispose();
    this.textures.clear();
  }

  private url(file: string): string {
    return `${import.meta.env.BASE_URL}${this.folder}/${file}`;
  }
}

/** Rede de celular falha: tenta mais uma vez antes de desistir. */
export const again = <T>(get: () => Promise<T>): Promise<T> => get().catch(get);
