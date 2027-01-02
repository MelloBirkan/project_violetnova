"""Assa o que os colecionáveis e o escudo usam, em public/itens.

  python scripts/itens.py <pasta com os originais> ambiente casca

`ambiente`: o que o vidro e o metal refletem, em volta inteira (azimute na largura, com a frente da nave no meio; altura de cima
para baixo). Sai de uma foto de campo pedregoso, sem as cores: o vermelho guarda as nuvens, o verde o recorte das serras e
das pedras contra o céu, e o azul o desenho do chão, os três com média 0,5. As cores de cada mundo entram em src/render/mirror.ts.

`casca`: o escudo, uma pele lisa a 13 cm da nave que scripts/nave.py constrói. Sai sem compressão em casca.glb; quem
aperta é o gltf-transform: npx @gltf-transform/cli@4.5.1 meshopt public/itens/casca.glb public/itens/casca.glb --quantize-position 12

Original, que não vai para o jogo:
  <pasta>/klippad_dawn_1_1k.hdr (CC0, polyhaven.com/a/klippad_dawn_1)
Precisa de numpy, scipy, pillow e opencv; a casca, também de scikit-image, meshoptimizer e trimesh.
"""
import sys
from pathlib import Path
import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, label

OUT = Path(__file__).resolve().parent.parent / 'public/itens'


def ambiente(src):
    light = cv2.imread(str(src / 'klippad_dawn_1_1k.hdr'), cv2.IMREAD_UNCHANGED).max(2)
    h, w = light.shape
    # Céu é o claro que se liga à beirada de cima.
    parts, _ = label(light > .35 * np.median(light[: h // 3]))
    sky = parts == parts[2, w // 2]
    wrap = lambda a, s: gaussian_filter(a, s, mode=('nearest', 'wrap'))

    def flat(ok, size):
        """Tira a claridade geral e deixa o desenho, em volta de 1; fora da máscara, liso."""
        a, k = np.log(np.maximum(light, 1e-4)) * ok, ok.astype(float)
        return np.exp(np.where(ok, a - wrap(a, size) / np.maximum(wrap(k, size), 1e-3), 0))

    clouds, soil = flat(sky, 60), flat(~sky, 70)
    # Nuvem um pouco mais marcada do que na foto: a peça é pequena na tela.
    im = np.stack([clouds ** 1.6 / 2, 1. - sky, soil ** 1.2 / 2], 2)
    im = np.roll(im, w // 2, 1)
    im = Image.fromarray((np.clip(im, 0, 1) * 255 + .5).astype(np.uint8)).resize((512, 256), Image.LANCZOS)
    im.save(OUT / 'ambiente.webp', quality=86, method=6)


def casca(_, folga=.13, passo=.035, lados=2600):
    import meshoptimizer
    import trimesh
    from scipy.ndimage import map_coordinates
    from scipy.spatial import cKDTree
    from skimage.measure import marching_cubes
    sys.path.insert(0, str(Path(__file__).parent))
    from nave import nave

    m = nave(.5)
    ship = trimesh.Trimesh(np.vstack(m.p), np.vstack(m.f), process=False)
    points, _ = trimesh.sample.sample_surface(ship, 120_000, seed=1)
    low = points.min(0) - .25
    size = np.ceil((points.max(0) + .25 - low) / passo).astype(int)
    at = np.stack(np.meshgrid(*map(np.arange, size), indexing='ij'), -1) * passo + low
    far = cKDTree(points).query(at.reshape(-1, 3), distance_upper_bound=.3)[0].reshape(size)
    far = np.minimum(far, .3) - folga
    # Por dentro da nave também há vazios mais largos que a folga: só vale o lado de fora.
    parts, _ = label(far > 0)
    far = gaussian_filter(np.where(parts == parts[0, 0, 0], far, -abs(far)), 1.4)
    p, f, _, _ = marching_cubes(far, 0)
    f = f[:, ::-1].astype(np.uint32)
    keep = np.empty(f.size, np.uint32)
    n = meshoptimizer.simplify(keep, f.ravel(), p.astype(np.float32), target_index_count=lados * 3, target_error=.02)
    used, f = np.unique(keep[:n], return_inverse=True)
    p, f = p[used], f.reshape(-1, 3)
    # A normal sai do campo, e não da malha simplificada: a borda acesa fica lisa.
    grad = np.stack([map_coordinates(g, p.T, order=1) for g in np.gradient(gaussian_filter(far, 1))], 1)
    grad /= np.linalg.norm(grad, axis=1, keepdims=True)
    shell = trimesh.Trimesh(p * passo + low, f, vertex_normals=grad, process=False)
    if shell.volume < 0:
        shell.faces = shell.faces[:, ::-1]
    print(len(shell.faces), 'triângulos', shell.bounds.round(2).tolist(), 'fechada' if shell.is_watertight else 'ABERTA')
    shell.export(OUT / 'casca.glb', include_normals=True)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for what in sys.argv[2:]:
        globals()[what](Path(sys.argv[1]))
        print(what, 'pronto')
