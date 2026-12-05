"""Pack a folder of rendered frames (f0000.png ...) into a square flipbook atlas.

python3 tools/vfx/pack_atlas.py FRAMES_DIR OUT.png [cols=8] [cell=128] [mode=la|rgba]
mode=la keeps luminance in RGB (greyscale) + alpha: the game colours it.
"""
import sys, os, glob
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
cols = int(sys.argv[3]) if len(sys.argv) > 3 else 8
cell = int(sys.argv[4]) if len(sys.argv) > 4 else 128
fr = sorted(glob.glob(os.path.join(src, 'f*.png')))
rows = (len(fr) + cols - 1) // cols
atlas = Image.new('RGBA', (cols * cell, rows * cell), (0, 0, 0, 0))
for i, f in enumerate(fr):
    im = Image.open(f).convert('RGBA').resize((cell, cell), Image.LANCZOS)
    atlas.paste(im, ((i % cols) * cell, (i // cols) * cell))
atlas.save(out, optimize=True)
print('atlas', out, atlas.size, len(fr), 'frames', os.path.getsize(out), 'bytes')
