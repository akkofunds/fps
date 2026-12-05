"""Toon smoke burst flipbook, rendered in Blender (Cycles, CPU).

blender -b --factory-startup -P tools/vfx/smoke_flip.py -- OUT_DIR [frames=64] [res=256] [seed=3] [mode=burst|puff|dust]

A cauliflower cluster of lumpy puffs (overlapping, noise-displaced spheres: every puff keeps its own
light/shadow split, the crease between puffs stays crisp, like anime explosion smoke) swells out of a
point, billows outward and rises, then breaks apart as each puff shrinks away at its own time.
Lit by a hard key sun from the upper left with a dim fill: the render is greyscale lighting + alpha,
which the game posterises into cel bands and colours per element (dust, fire smoke, ice mist, ink,
cursed energy). Frames: OUT_DIR/f0000.png ...; pack_atlas.py packs them.
"""
import bpy, math, random, os, sys
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from bl_common import args, reset, ortho_camera, ease_out, smooth
from mathutils import Vector

a = args()
OUT = a[0]; FR = int(a[1]) if len(a) > 1 else 64; RES = int(a[2]) if len(a) > 2 else 256
SEED = int(a[3]) if len(a) > 3 else 3; MODE = a[4] if len(a) > 4 else 'burst'
random.seed(SEED)
os.makedirs(OUT, exist_ok=True)
s = reset(res=RES, samples=20)

# ---- material: matte white, lumpy noise bump
mat = bpy.data.materials.new('Smoke'); mat.use_nodes = True
nt = mat.node_tree; N = nt.nodes; L = nt.links
for n in list(N): N.remove(n)
out = N.new('ShaderNodeOutputMaterial')
bsdf = N.new('ShaderNodeBsdfDiffuse'); bsdf.inputs['Color'].default_value = (1, 1, 1, 1)
tex = N.new('ShaderNodeTexNoise'); tex.inputs['Scale'].default_value = 4.0; tex.inputs['Detail'].default_value = 3.0
coord = N.new('ShaderNodeTexCoord')
bump = N.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.35; bump.inputs['Distance'].default_value = 0.2
L.new(coord.outputs['Object'], tex.inputs['Vector']); L.new(tex.outputs['Fac'], bump.inputs['Height'])
L.new(bump.outputs['Normal'], bsdf.inputs['Normal']); L.new(bsdf.outputs['BSDF'], out.inputs['Surface'])

# ---- one lumpy puff mesh, shared by every puff
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=1)
base = bpy.context.active_object; base.name = 'PuffBase'
for p in base.data.polygons: p.use_smooth = True
ntex = bpy.data.textures.new('Lumps', 'CLOUDS'); ntex.noise_scale = 0.55; ntex.noise_depth = 2
dm = base.modifiers.new('Disp', 'DISPLACE'); dm.texture = ntex; dm.strength = 0.22; dm.mid_level = 0.5
bpy.ops.object.modifier_apply(modifier='Disp')
base.data.materials.append(mat)
mesh = base.data
bpy.data.objects.remove(base)

# ---- the cluster
def rnd_dir():
    while True:
        d = Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1)))
        if 0.15 < d.length <= 1: return d.normalized()

NP = {'burst': 30, 'puff': 16, 'dust': 26}[MODE]
puffs = []
for i in range(NP):
    d = rnd_dir()
    if MODE == 'dust': d.z = abs(d.z) * 0.25 + 0.05; d.normalize()
    elif MODE == 'burst': d.z = d.z * 0.75 + 0.3; d.normalize()
    ring = i / NP
    o = bpy.data.objects.new(f'P{i}', mesh); s.collection.objects.link(o)
    o.rotation_euler = (random.uniform(0, 6.3), random.uniform(0, 6.3), random.uniform(0, 6.3))
    puffs.append(dict(o=o, d=d,
                      dist=(0.25 + 0.95 * random.random() ** 0.7) * (1.35 if MODE == 'dust' else 1.0),
                      r=random.uniform(0.28, 0.5) * (1.25 if ring < 0.2 else 1.0),
                      grow=random.uniform(0.08, 0.18), die=random.uniform(0.38, 0.92), rise=random.uniform(0.25, 0.6),
                      spin=random.uniform(-0.6, 0.6), ph=random.uniform(0, 6.3)))

cam = ortho_camera(3.6 if MODE != 'dust' else 3.9, loc=(0, -10, 0.15 if MODE != 'dust' else 0.0))
key = bpy.data.lights.new('Key', 'SUN'); key.energy = 4.0; key.angle = math.radians(8)
ko = bpy.data.objects.new('Key', key); ko.rotation_euler = (math.radians(58), 0, math.radians(-52)); s.collection.objects.link(ko)
fill = bpy.data.lights.new('Fill', 'SUN'); fill.energy = 0.12
fo = bpy.data.objects.new('Fill', fill); fo.rotation_euler = (math.radians(-50), math.radians(60), math.radians(170)); s.collection.objects.link(fo)
s.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.025

for f in range(FR):
    t = f / (FR - 1)
    for p in puffs:
        k = ease_out(t / p['grow'], 3)                      # the fast swell
        pos = p['d'] * (p['dist'] * (0.62 * k + 0.5 * t))  # keeps billowing outward
        pos.z += p['rise'] * t * 1.1 - 0.25                  # and rising as it cools
        rad = p['r'] * (0.2 + 0.8 * k) * (1 + 0.35 * t) * (1 + 0.07 * math.sin(t * 9 + p['ph']))   # boiling
        # each puff thins away at its own time, eaten from the edge as it goes: the cluster opens up
        rad *= 1 - smooth(p['die'] - 0.42, p['die'] + 0.04, t) ** 0.8
        o = p['o']; o.location = pos; o.scale = (max(1e-4, rad),) * 3
        o.rotation_euler.z += p['spin'] / FR
        o.hide_render = rad < 0.012
    s.render.filepath = os.path.join(OUT, f'f{f:04d}.png')
    bpy.ops.render.render(write_still=True)
    print('frame', f, flush=True)
print('SMOKE DONE')
