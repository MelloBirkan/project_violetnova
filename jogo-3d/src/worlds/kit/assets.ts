import { RedFormat, RepeatWrapping, SRGBColorSpace, Texture, type Group } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { breath } from '../../pace';
import { openImage } from './away';

export interface TextureOptions {
  /** Imagem para os olhos. Sem isto são dados, lidos como foram gravados. */
  color?: boolean;
  /** Um canal só: um quarto da memória de vídeo. */
  gray?: boolean;
  repeat?: boolean;
  anisotropy?: number;
}

/**
 * Arquivos de uma pasta de `public`. Guarda as texturas que abriu, para devolver a memória quando a nave vai embora.
 * Baixar e abrir não trava nada e começa na hora; a resposta espera a vez (`breath`), porque quem a recebe vai montar
 * alguma coisa. `rush`: quem não pode esperar, como a cena que entra agora.
 */
export class Assets {
  readonly textures = new Set<Texture>();

  constructor(private readonly folder: string, private readonly rush = false) {}

  /** A linha 0 da textura é a de cima da imagem, como nos modelos. */
  async texture(file: string, { color, gray, repeat, anisotropy = 1 }: TextureOptions = {}): Promise<Texture> {
    const { file: data, picture } = await again(() => openImage(this.url(file)));
    // A mesma imagem, fechada: ocupa só o tamanho do arquivo.
    const still = new Image();
    still.onload = () => URL.revokeObjectURL(still.src);
    still.src = URL.createObjectURL(data);
    if (!picture) await still.decode();
    const map = this.keep(new Texture(picture ?? still));
    map.needsUpdate = true;
    // Já na placa de vídeo, a aberta devolve a memória. Se o sistema tomar a placa do jogo, quem volta para lá é a fechada.
    if (picture) map.onUpdate = () => {
      map.onUpdate = null;
      map.image = still;
      picture.close();
    };
    map.flipY = false;
    map.anisotropy = anisotropy;
    if (color) map.colorSpace = SRGBColorSpace;
    if (gray) map.format = RedFormat;
    if (repeat) map.wrapS = map.wrapT = RepeatWrapping;
    await this.turn();
    return map;
  }

  async model(file: string): Promise<Group> {
    const data = await again(async () => (await this.get(file)).arrayBuffer());
    await this.turn();
    return (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data, '')).scene;
  }

  async json<T>(file: string): Promise<T> {
    const data: T = await again(async () => (await this.get(file)).json());
    await this.turn();
    return data;
  }

  /** Textura feita em código, para sair junto com as outras. */
  keep<T extends Texture>(texture: T): T {
    this.textures.add(texture);
    return texture;
  }

  dispose(): void {
    for (const t of this.textures) {
      t.dispose();
      // A que nem chegou à placa de vídeo ainda está aberta na memória.
      (t.image as Partial<ImageBitmap> | null)?.close?.();
    }
    this.textures.clear();
  }

  private turn(): Promise<void> | undefined {
    return this.rush ? undefined : breath();
  }

  private async get(file: string): Promise<Response> {
    const answer = await fetch(this.url(file));
    if (!answer.ok) throw new Error(`${answer.status} ${file}`);
    return answer;
  }

  private url(file: string): string {
    return `${import.meta.env.BASE_URL}${this.folder}/${file}`;
  }
}

/** Rede de celular falha: tenta mais uma vez antes de desistir. */
export const again = <T>(get: () => Promise<T>): Promise<T> => get().catch(get);
