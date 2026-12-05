"""Blood splatter decals (8 variants), rendered top-down in Blender (Cycles, CPU).

blender -b --factory-startup -P tools/vfx/blood_splat.py -- OUT_DIR [res=256] [seed=5]

Each splat is a set of flattened metaball droplets on the ground plane, so neighbouring drops merge
the way liquid does: a main pool, crowned spines and satellite drops flung outward, and (for the
directional variants) drops elongated and thrown toward +x with short tails, as from a spray
landing at an angle. 6-7 are pools (death). Glossy dark-red material, a key light and a sky fill for
the wet highlights; RGBA with the real colour. OUT_DIR/f0000.png .. f0007.png → pack_atlas.py 4 cols.
"""
import bpy, math, os, sys, random
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from bl_common import args, reset

a = args()
OUT = a[0]; RES = int(a[1]) if len(a) > 1 else 256; SEED = int(a[2]) if len(a) > 2 else 5
os.makedirs(OUT, exist_ok=True)
s = reset(res=RES, samples=32)
s.render.film_transparent = True
wn = s.world.node_tree.nodes; wn['Background'].inputs['Color'].default_value = (0.55, 0.58, 0.62, 1); wn['Background'].inputs['Strength'].default_value = 0.55

mat = bpy.data.materials.new('Blood'); mat.use_nodes = True
b = mat.node_tree.nodes['Principled BSDF']
b.inputs['Base Color'].default_value = (0.055, 0.0012, 0.002, 1)
b.inputs['Roughness'].default_value = 0.1
b.inputs['Specular IOR Level'].default_value = 0.65
b.inputs['Coat Weight'].default_value = 0.5; b.inputs['Coat Roughness'].default_value = 0.04

cam = bpy.data.cameras.new('Cam'); cam.type = 'ORTHO'; cam.ortho_scale = 1.0
co = bpy.data.objects.new('Cam', cam); co.location = (0, 0, 5); co.rotation_euler = (0, 0, 0)
s.collection.objects.link(co); s.camera = co
key = bpy.data.lights.new('Key', 'SUN'); key.energy = 3.0; key.angle = math.radians(8)
ko = bpy.data.objects.new('Key', key); ko.rotation_euler = (math.radians(48), 0, math.radians(-35)); s.collection.objects.link(ko)

def splat(v):
    rnd = random.Random(SEED * 101 + v)
    mb = bpy.data.metaballs.new(f'S{v}'); mb.resolution = 0.01; mb.render_resolution = 0.003; mb.threshold = 0.6
    ob = bpy.data.objects.new(f'S{v}', mb); s.collection.objects.link(ob); ob.data.materials.append(mat)
    def drop(x, y, r, ang=0.0, elong=1.0, h=0.28):
        e = mb.elements.new(); e.type = 'ELLIPSOID'; e.co = (x, y, 0)
        e.radius = r; e.size_x = elong; e.size_y = 1.0; e.size_z = h
        e.rotation = (math.cos(ang / 2), 0, 0, math.sin(ang / 2))   # quaternion (w, x, y, z) about z
    directional = v in (1, 2, 3, 5)
    pool = v in (6, 7)
    if pool:
        for k in range(14):
            a_ = rnd.uniform(0, 6.283); d = rnd.uniform(0, 0.16)
            drop(math.cos(a_) * d, math.sin(a_) * d, rnd.uniform(0.08, 0.15), rnd.uniform(0, 3.14), rnd.uniform(1.0, 1.6), 0.18)
        for k in range(28):
            a_ = rnd.uniform(0, 6.283); d = rnd.uniform(0.28, 0.44)
            drop(math.cos(a_) * d, math.sin(a_) * d, rnd.uniform(0.006, 0.02), a_, 1.0, 0.35)
        return ob
    # main splash
    n0 = rnd.randint(3, 6)
    cx = -0.12 if directional else 0.0
    for k in range(n0):
        a_ = rnd.uniform(0, 6.283); d = rnd.uniform(0, 0.06)
        drop(cx + math.cos(a_) * d, math.sin(a_) * d, rnd.uniform(0.05, 0.09), rnd.uniform(0, 3.14), rnd.uniform(1.0, 1.5), 0.25)
    # spines out of the crown
    for k in range(rnd.randint(9, 16)):
        a_ = rnd.uniform(-0.9, 0.9) if directional and rnd.random() < 0.75 else rnd.uniform(0, 6.283)
        d = rnd.uniform(0.07, 0.17)
        drop(cx + math.cos(a_) * d, math.sin(a_) * d, rnd.uniform(0.012, 0.03), a_, rnd.uniform(2.2, 4.0), 0.3)
    # satellites flung outward (directional: thrown toward +x, elongated, with little tails)
    for k in range(rnd.randint(18, 34)):
        if directional:
            a_ = rnd.gauss(0, 0.45); d = rnd.uniform(0.2, 0.46)
        else:
            a_ = rnd.uniform(0, 6.283); d = rnd.uniform(0.16, 0.42)
        x, y = cx + math.cos(a_) * d, math.sin(a_) * d
        if abs(x) > 0.47 or abs(y) > 0.47: continue
        r = rnd.uniform(0.006, 0.022) * (1.0 - d * 0.8)
        drop(x, y, r, a_, rnd.uniform(1.2, 2.6) if directional else rnd.uniform(1.0, 1.6), 0.35)
        if directional and r > 0.01 and rnd.random() < 0.6:   # a tail behind the drop
            for q in range(1, 4):
                drop(x - math.cos(a_) * r * 1.6 * q, y - math.sin(a_) * r * 1.6 * q, r * (0.55 - q * 0.12), a_, 1.6, 0.3)
    return ob

for v in range(8):
    for o in list(s.collection.objects):
        if o.name.startswith('S'): bpy.data.objects.remove(o)
    splat(v)
    s.render.filepath = os.path.join(OUT, f'f{v:04d}.png')
    bpy.ops.render.render(write_still=True)
    print('splat', v, flush=True)
print('SPLAT DONE')
