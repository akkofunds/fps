"""Blood spray flipbook: a gush of blood out of a hit, rendered in Blender (Cycles, CPU).

blender -b --factory-startup -P tools/vfx/blood_spray.py -- OUT_DIR [frames=48] [res=128] [seed=1] [mode=spray|burst]

Side view, the spray travelling toward screen-right. Droplets are metaball elements launched from the
wound over the first ~70 ms in a cone (a jet: later drops ride behind earlier ones and merge into
ligaments that neck and break into drops as they separate), under real gravity, each shrinking a
little as it flies. Glossy dark-red material lit by a key and a sky fill, so every drop has a wet
highlight. RGBA with the real colour (the game only recolours it for ink). Frames: OUT_DIR/f0000.png
"""
import bpy, math, os, sys, random
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from bl_common import args, reset, ortho_camera

a = args()
OUT = a[0]; FR = int(a[1]) if len(a) > 1 else 48; RES = int(a[2]) if len(a) > 2 else 128
SEED = int(a[3]) if len(a) > 3 else 1; MODE = a[4] if len(a) > 4 else 'spray'
random.seed(SEED)
os.makedirs(OUT, exist_ok=True)
s = reset(res=RES, samples=24)
s.render.film_transparent = True
wn = s.world.node_tree.nodes; wl = s.world.node_tree.links
bg = wn['Background']; bg.inputs['Strength'].default_value = 0.9
grad = wn.new('ShaderNodeTexGradient'); grad.gradient_type = 'LINEAR'
tc = wn.new('ShaderNodeTexCoord'); sep = wn.new('ShaderNodeSeparateXYZ')
ramp = wn.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color = (0.05, 0.05, 0.06, 1); ramp.color_ramp.elements[1].color = (1.0, 0.98, 0.95, 1)
wl.new(tc.outputs['Generated'], sep.inputs[0]); wl.new(sep.outputs['Z'], ramp.inputs['Fac']); wl.new(ramp.outputs['Color'], bg.inputs['Color'])

mat = bpy.data.materials.new('Blood'); mat.use_nodes = True
b = mat.node_tree.nodes['Principled BSDF']
b.inputs['Base Color'].default_value = (0.07, 0.0015, 0.0025, 1)
b.inputs['Roughness'].default_value = 0.12
b.inputs['Specular IOR Level'].default_value = 0.7
b.inputs['Coat Weight'].default_value = 0.4; b.inputs['Coat Roughness'].default_value = 0.05

mb = bpy.data.metaballs.new('Drops'); mb.resolution = 0.02; mb.render_resolution = 0.006; mb.threshold = 0.6
obj = bpy.data.objects.new('Drops', mb); s.collection.objects.link(obj); obj.data.materials.append(mat)

DUR = 0.32 if MODE == 'spray' else 0.3      # seconds the flipbook covers
G = 9.8
drops = []
def add(born, ang, side, sp, r):
    r *= 1.55                                         # thick, readable drops at game scale
    sp *= 0.8
    v = (math.cos(ang) * math.cos(side) * sp, math.sin(side) * sp * 0.4, math.sin(ang) * sp)
    el = mb.elements.new(); el.radius = 0.0001; el.co = (0, 0, 0)
    drops.append(dict(el=el, born=born, v=v, r=r))
if MODE == 'spray':
    # the jet: many elements on nearly the same path, launched over 60 ms, each a little slower than
    # the last, so the stream stretches, necks and breaks into drops as it flies
    for i in range(80):
        born = i / 80 * 0.06
        add(born, 0.22 + random.gauss(0, 0.04), random.gauss(0, 0.05), 4.4 - born * 30 + random.gauss(0, 0.15), 0.034 * (1 - born * 6) + 0.012)
    # the spray around it
    for i in range(46):
        add(random.random() * 0.025, random.gauss(0.25, 0.32), random.gauss(0, 0.25), random.uniform(1.8, 5.6), random.uniform(0.012, 0.028))
    # a few heavy blobs that drop short
    for i in range(6):
        add(random.random() * 0.03, random.gauss(0.35, 0.2), random.gauss(0, 0.2), random.uniform(1.4, 2.8), random.uniform(0.04, 0.058))
else:
    # burst: a wide fan of ropes and drops (a heavy blow, both ways)
    for k in range(5):
        a0 = random.uniform(-0.3, 1.4); s0 = random.gauss(0, 0.3); v0 = random.uniform(3.0, 5.0)
        for i in range(22):
            born = i / 22 * 0.035
            add(born, a0 + random.gauss(0, 0.03), s0, v0 - born * 40, 0.026 * (1 - born * 8) + 0.01)
    for i in range(40):
        add(random.random() * 0.02, random.uniform(-0.5, 1.6), random.gauss(0, 0.4), random.uniform(1.5, 5.5), random.uniform(0.01, 0.026))
# the wound's own swell: a blob at the origin that pulses out and shrinks back
core = mb.elements.new(); core.co = (0, 0, 0); core.radius = 0.0001

ortho_camera(1.25, loc=(0.52, -10, -0.08)) if MODE == 'spray' else ortho_camera(1.4, loc=(0.18, -10, 0.04))
key = bpy.data.lights.new('Key', 'SUN'); key.energy = 3.5; key.angle = math.radians(6)
ko = bpy.data.objects.new('Key', key); ko.rotation_euler = (math.radians(60), 0, math.radians(-35)); s.collection.objects.link(ko)

for f in range(FR):
    t = f / (FR - 1) * DUR
    for d in drops:
        tt = t - d['born']
        if tt <= 0: d['el'].radius = 0.0001; d['el'].co = (0, 0, 0); continue
        vx, vy, vz = d['v']
        d['el'].co = (vx * tt, vy * tt, vz * tt - 0.5 * G * tt * tt)
        d['el'].radius = d['r'] * (1.0 - 0.45 * min(1.0, tt / DUR)) * min(1.0, tt / 0.01 + 0.35)
    k = t / DUR
    core.radius = 0.07 * max(0.0, math.sin(min(1.0, k / 0.2) * math.pi)) + 0.0001
    s.render.filepath = os.path.join(OUT, f'f{f:04d}.png')
    bpy.ops.render.render(write_still=True)
    print('frame', f, flush=True)
print('SPRAY DONE')
