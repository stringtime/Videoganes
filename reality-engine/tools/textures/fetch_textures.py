"""Fetch the CC0 photo textures used by the game client from Poly Haven.

Every texture on Poly Haven is CC0 (public domain): https://polyhaven.com/license
Downloads the 1k JPG maps (albedo, OpenGL normal, ARM = AO/roughness/metal),
checks each file's MD5 against the Poly Haven API, scales them to the sizes
below and writes them to apps/game-client/public/textures/<slot>/.

Tintable slots (TINTED) are tinted per vertex in the game (wall color per
house, roof color, biome color of the ground, rock color). Their albedo is
partly desaturated (CHROMA of the color kept) and scaled so that its mean
linear luminance is exactly TINT_MEAN; the game multiplies vertex colors by
1 / TINT_MEAN, so a vertex color keeps meaning "the average color here".

    python3 tools/textures/fetch_textures.py

Needs Pillow and network access to api.polyhaven.com and dl.polyhaven.org.
"""
import hashlib
import io
import json
import os
import urllib.request

from PIL import Image

# slot in the game → Poly Haven asset id
TEXTURES = {
    'plaster': 'plastered_wall_02',
    'roof': 'roof_tiles',
    'wood': 'old_planks_02',
    'stone': 'stone_wall',
    'bark-conifer': 'pine_bark',
    'bark-broadleaf': 'bark_brown_02',
    'rock': 'rock_boulder_dry',
    'ground': 'forest_ground_04',
}
# map → (Poly Haven map name, output size, JPEG quality)
MAPS = {
    'albedo': ('Diffuse', 1024, 86),
    'normal': ('nor_gl', 1024, 90),
    'arm': ('arm', 512, 88),
}
TINTED = {'plaster', 'roof', 'ground', 'rock'}
TINT_MEAN = 0.5
CHROMA = 0.4
HEADERS = {'User-Agent': 'asset-fetch/1.0'}
ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'apps', 'game-client', 'public', 'textures')


def get(url: str) -> bytes:
    return urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=120).read()


def to_linear(c: float) -> float:
    s = c / 255
    return s / 12.92 if s <= 0.04045 else ((s + 0.055) / 1.055) ** 2.4


def to_srgb(l: float) -> int:
    l = min(1.0, max(0.0, l))
    s = l * 12.92 if l <= 0.0031308 else 1.055 * l ** (1 / 2.4) - 0.055
    return round(s * 255)


def normalize_tintable(image: Image.Image) -> Image.Image:
    lut = [to_linear(i) for i in range(256)]
    raw = image.tobytes()
    pixels = [(lut[raw[i]], lut[raw[i + 1]], lut[raw[i + 2]]) for i in range(0, len(raw), 3)]
    lum = [0.2126 * r + 0.7152 * g + 0.0722 * b for r, g, b in pixels]
    scale = TINT_MEAN / (sum(lum) / len(lum))
    out = []
    for (r, g, b), y in zip(pixels, lum):
        out.append(tuple(to_srgb((y + (c - y) * CHROMA) * scale) for c in (r, g, b)))
    return Image.frombytes('RGB', image.size, bytes(c for px in out for c in px))


def main() -> None:
    for slot, asset in TEXTURES.items():
        files = json.loads(get(f'https://api.polyhaven.com/files/{asset}'))
        out = os.path.join(ROOT, slot)
        os.makedirs(out, exist_ok=True)
        for name, (ph_map, size, quality) in MAPS.items():
            entry = files[ph_map]['1k']['jpg']
            data = get(entry['url'])
            if hashlib.md5(data).hexdigest() != entry['md5']:
                raise RuntimeError(f'{asset} {ph_map}: checksum mismatch')
            image = Image.open(io.BytesIO(data)).convert('RGB')
            if image.size != (size, size):
                image = image.resize((size, size), Image.LANCZOS)
            if name == 'albedo' and slot in TINTED:
                image = normalize_tintable(image)
            image.save(os.path.join(out, f'{name}.jpg'), quality=quality, optimize=True)
        print(f'{slot}: {asset}')


if __name__ == '__main__':
    main()
