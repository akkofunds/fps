"""Realistic volumetric smoke flipbooks, rendered in Blender (Cycles volume, CPU).

blender -b --factory-startup -P tools/vfx/smoke_vol.py -- OUT_DIR [frames=64] [res=128] [mode=burst|puff|column] [seed=1]

A noise-driven density field inside an expanding envelope: it billows out (4D noise evolving over
time, sampled in a frame that rises), thins at the edges and dissipates (an erosion threshold that
climbs while the overall density falls). Lit by a soft key from the upper left with a sky fill, so the
frames carry real self-shadowing; they are rendered white (RGBA: lighting + alpha) and the game tints
them: dust, smoke, blood mist, frost, steam. Frames: OUT_DIR/f0000.png ...
"""
import bpy, math, os, sys
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from bl_common import args, reset, ortho_camera, ease_out, smooth

a = args()
OUT = a[0]; FR = int(a[1]) if len(a) > 1 else 64; RES = int(a[2]) if len(a) > 2 else 128
MODE = a[3] if len(a) > 3 else 'burst'; SEED = int(a[4]) if len(a) > 4 else 1
os.makedirs(OUT, exist_ok=True)
s = reset(res=RES, samples=20)
s.cycles.volume_step_rate = 1.0
s.cycles.volume_max_steps = 160
s.cycles.volume_bounces = 2
s.render.film_transparent = True
w = s.world.node_tree.nodes['Background']
w.inputs['Color'].default_value = (0.75, 0.8, 0.9, 1); w.inputs['Strength'].default_value = 0.34

bpy.ops.mesh.primitive_cube_add(size=2)
dom = bpy.context.active_object
H = 1.0 if MODE != 'column' else 1.7
dom.scale = (1.5, 1.5, 1.5 * H); dom.location = (0, 0, 0.0 if MODE != 'column' else 0.9)

mat = bpy.data.materials.new('Smoke'); mat.use_nodes = True
nt = mat.node_tree; N = nt.nodes; L = nt.links
for n in list(N): N.remove(n)
out = N.new('ShaderNodeOutputMaterial')
vol = N.new('ShaderNodeVolumePrincipled')
vol.inputs['Color'].default_value = (1, 1, 1, 1)
vol.inputs['Anisotropy'].default_value = 0.25
L.new(vol.outputs['Volume'], out.inputs['Volume'])
co = N.new('ShaderNodeTexCoord')

def M(op, a=None, b=None, va=None, vb=None):
    m = N.new('ShaderNodeMath'); m.operation = op
    if a is not None: L.new(a, m.inputs[0])
    elif va is not None: m.inputs[0].default_value = va
    if b is not None: L.new(b, m.inputs[1])
    elif vb is not None: m.inputs[1].default_value = vb
    return m.outputs[0]
def V(op, a=None, b=None, vb=None):
    m = N.new('ShaderNodeVectorMath'); m.operation = op
    if a is not None: L.new(a, m.inputs[0])
    if b is not None: L.new(b, m.inputs[1])
    elif vb is not None: m.inputs[1].default_value = vb
    return m
def val(v=0.0):
    n = N.new('ShaderNodeValue'); n.outputs[0].default_value = v; return n

pos = V('MULTIPLY', co.outputs['Object'], vb=tuple(dom.scale)).outputs[0]
if MODE == 'column':   # recentre: the column's base sits at the origin
    pos = V('ADD', pos, vb=(0, 0, 0.9)).outputs[0]
RAD = val(1); DEN = val(1); BURN = val(0); W = val(0); RISE = val(0)
off = N.new('ShaderNodeCombineXYZ'); L.new(RISE.outputs[0], off.inputs['Z'])
pr = V('SUBTRACT', pos, off.outputs[0]).outputs[0]
nz = N.new('ShaderNodeTexNoise'); nz.noise_dimensions = '4D'
nz.inputs['Scale'].default_value = 1.6; nz.inputs['Detail'].default_value = 6.0; nz.inputs['Roughness'].default_value = 0.6
nz.inputs['Distortion'].default_value = 0.35
L.new(pr, nz.inputs['Vector']); L.new(W.outputs[0], nz.inputs['W'])
nz2 = N.new('ShaderNodeTexNoise'); nz2.noise_dimensions = '4D'
nz2.inputs['Scale'].default_value = 5.0; nz2.inputs['Detail'].default_value = 3.0
L.new(pr, nz2.inputs['Vector']); L.new(W.outputs[0], nz2.inputs['W'])
noise = M('ADD', M('MULTIPLY', nz.outputs['Fac'], vb=0.78), M('MULTIPLY', nz2.outputs['Fac'], vb=0.22))
if MODE == 'column':
    sep = N.new('ShaderNodeSeparateXYZ'); L.new(pos, sep.inputs[0])
    rxy = M('SQRT', M('ADD', M('MULTIPLY', sep.outputs['X'], sep.outputs['X']), M('MULTIPLY', sep.outputs['Y'], sep.outputs['Y'])))
    h = M('MAXIMUM', M('DIVIDE', sep.outputs['Z'], vb=3.2), vb=0.0)
    width = M('MULTIPLY', RAD.outputs[0], M('ADD', M('MULTIPLY', h, vb=0.9), vb=0.35))
    shape = M('SUBTRACT', M('SUBTRACT', va=1.0, b=M('DIVIDE', rxy, width)), M('MULTIPLY', M('MAXIMUM', M('SUBTRACT', h, vb=0.85), vb=0.0), vb=6.0))
else:
    r = V('LENGTH', pos).outputs['Value']
    shape = M('SUBTRACT', va=1.0, b=M('DIVIDE', r, RAD.outputs[0]))
field = M('SUBTRACT', M('ADD', M('MULTIPLY', M('SUBTRACT', noise, vb=0.5), vb=2.6), M('MULTIPLY', shape, vb=1.6)), BURN.outputs[0])
dens = M('MULTIPLY', M('MINIMUM', M('MAXIMUM', field, vb=0.0), vb=0.6), DEN.outputs[0])
L.new(dens, vol.inputs['Density'])
dom.data.materials.append(mat)

ortho_camera(3.2 if MODE != 'column' else 4.2, loc=(0, -10, 0.0 if MODE != 'column' else 1.7))
key = bpy.data.lights.new('Key', 'SUN'); key.energy = 4.6; key.angle = math.radians(10)
ko = bpy.data.objects.new('Key', key); ko.rotation_euler = (math.radians(35), 0, math.radians(-40)); s.collection.objects.link(ko)

for f in range(FR):
    t = f / (FR - 1)
    if MODE == 'burst':
        RAD.outputs[0].default_value = 0.12 + 1.15 * ease_out(t / 0.32, 3) + 0.25 * t
        DEN.outputs[0].default_value = 14.0 * (1 - 0.75 * smooth(0.15, 1.0, t))
        BURN.outputs[0].default_value = 1.1 * smooth(0.2, 1.0, t) ** 1.3
        RISE.outputs[0].default_value = t * 0.9
    elif MODE == 'puff':
        RAD.outputs[0].default_value = 0.25 + 0.95 * ease_out(t / 0.55, 2)
        DEN.outputs[0].default_value = 9.0 * (1 - 0.7 * smooth(0.2, 1.0, t))
        BURN.outputs[0].default_value = 1.15 * smooth(0.25, 1.0, t) ** 1.2
        RISE.outputs[0].default_value = t * 0.6
    else:  # column: a plume rising and widening
        RAD.outputs[0].default_value = 0.35 + 0.6 * ease_out(t / 0.5, 2)
        DEN.outputs[0].default_value = 10.0 * (1 - 0.65 * smooth(0.3, 1.0, t))
        BURN.outputs[0].default_value = 1.1 * smooth(0.35, 1.0, t) ** 1.2
        RISE.outputs[0].default_value = t * 2.2
    W.outputs[0].default_value = SEED * 7.3 + t * 1.4
    s.render.filepath = os.path.join(OUT, f'f{f:04d}.png')
    bpy.ops.render.render(write_still=True)
    print('frame', f, flush=True)
print('SMOKEVOL DONE')
