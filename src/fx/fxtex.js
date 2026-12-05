import * as THREE from 'three';

// Shared loader for the Blender-rendered flipbooks in public/fx (tools/vfx/*.py → pack_atlas.py).
const LOADER = new THREE.TextureLoader();
const TEX = {};
export function fxTex(name, srgb = false) {
  if (TEX[name]) return TEX[name];
  const t = LOADER.load((import.meta.env.BASE_URL || '/') + 'fx/' + name + '.png');
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;   // colour (blood) or lighting / intensity data
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = 2;
  return (TEX[name] = t);
}
