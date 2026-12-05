"""Fire flipbooks, rendered in Blender (Cycles volume emission, CPU).

blender -b --factory-startup -P tools/vfx/fire_flip.py -- OUT_DIR [frames=64] [res=256] [mode=ball|loop]

ball: a fireball that bursts out of a point (torn by 4D noise), throws tongues upward and burns out.
loop: a standing flame licking upward, seamless over the frame count (two noise phases cross-faded).
The render is emission intensity only (greyscale); the game maps it through a colour ramp (fire,
ice, cursed energy, gold ink...) and draws it additively. Frames: OUT_DIR/f0000.png ...
"""
import bpy, math, os, sys
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from bl_common import args, reset, ortho_camera, ease_out, smooth

a = args()
OUT = a[0]; FR = int(a[1]) if len(a) > 1 else 64; RES = int(a[2]) if len(a) > 2 else 256
MODE = a[3] if len(a) > 3 else 'ball'
os.makedirs(OUT, exist_ok=True)
s = reset(res=RES, samples=24)
s.cycles.volume_step_rate = 0.5
s.cycles.volume_max_steps = 256
s.render.film_transparent = False          # emission over black: the game uses intensity as alpha
s.world.node_tree.nodes['Background'].inputs['Color'].default_value = (0, 0, 0, 1)

bpy.ops.mesh.primitive_cube_add(size=2)
dom = bpy.context.active_object
dom.scale = (1.6, 1.6, 1.6) if MODE == 'ball' else (1.0, 1.0, 1.9)
dom.location = (0, 0, 0.35 if MODE == 'ball' else 0.9)

mat = bpy.data.materials.new('Fire'); mat.use_nodes = True
nt = mat.node_tree; N = nt.nodes; L = nt.links
for n in list(N): N.remove(n)
out = N.new('ShaderNodeOutputMaterial')
vol = N.new('ShaderNodeVolumePrincipled')
vol.inputs['Density'].default_value = 0.0
vol.inputs['Emission Color'].default_value = (1, 1, 1, 1)
L.new(vol.outputs['Volume'], out.inputs['Volume'])
co = N.new('ShaderNodeTexCoord')

def math(op, a=None, b=None, va=None, vb=None):
    m = N.new('ShaderNodeMath'); m.operation = op
    if a is not None: L.new(a, m.inputs[0])
    elif va is not None: m.inputs[0].default_value = va
    if b is not None: L.new(b, m.inputs[1])
    elif vb is not None: m.inputs[1].default_value = vb
    return m.outputs[0]

def vmath(op, a=None, b=None, vb=None):
    m = N.new('ShaderNodeVectorMath'); m.operation = op
    if a is not None: L.new(a, m.inputs[0])
    if b is not None: L.new(b, m.inputs[1])
    elif vb is not None: m.inputs[1].default_value = vb
    return m

def value(v=0.0):
    n = N.new('ShaderNodeValue'); n.outputs[0].default_value = v; return n

# object-space position, scaled back to metres (the cube is scaled)
pos = vmath('MULTIPLY', co.outputs['Object'], vb=tuple(dom.scale)).outputs[0]
T = value(0); R = value(1); W1 = value(0); W2 = value(0); MIX = value(0); RISE = value(0)
# noise sampled in a frame that rises with time (flames lick upward)
off = N.new('ShaderNodeCombineXYZ'); L.new(RISE.outputs[0], off.inputs['Z'])
p_rise = vmath('SUBTRACT', pos, off.outputs[0]).outputs[0]
stretch = vmath('MULTIPLY', p_rise, vb=(1.0, 1.0, 0.55)).outputs[0]   # tall flame cells
def noise4(w):
    n = N.new('ShaderNodeTexNoise'); n.noise_dimensions = '4D'
    n.inputs['Scale'].default_value = 1.9; n.inputs['Detail'].default_value = 7.0; n.inputs['Roughness'].default_value = 0.66
    n.inputs['Lacunarity'].default_value = 2.2
    L.new(stretch, n.inputs['Vector']); L.new(w.outputs[0], n.inputs['W'])
    return n.outputs['Fac']
nA = noise4(W1); nB = noise4(W2)
mixn = N.new('ShaderNodeMix'); mixn.data_type = 'FLOAT'
L.new(MIX.outputs[0], mixn.inputs['Factor']); L.new(nA, mixn.inputs[2]); L.new(nB, mixn.inputs[3])
noise = mixn.outputs[0]
# shape: ball = inside an expanding sphere; loop = a column narrowing with height
if MODE == 'ball':
    r = vmath('LENGTH', pos).outputs['Value']
    shape = math('SUBTRACT', va=1.0, b=math('DIVIDE', r, R.outputs[0]))
else:
    sep = N.new('ShaderNodeSeparateXYZ'); L.new(pos, sep.inputs[0])
    rxy = math('SQRT', math('ADD', math('MULTIPLY', sep.outputs['X'], sep.outputs['X']), math('MULTIPLY', sep.outputs['Y'], sep.outputs['Y'])))
    h = math('MAXIMUM', math('DIVIDE', math('ADD', sep.outputs['Z'], vb=1.1), vb=3.2), vb=0.0)   # 0 at the base .. 1 at the top
    width = math('MULTIPLY', math('SUBTRACT', va=1.0, b=h), vb=0.62)
    shape = math('SUBTRACT', math('SUBTRACT', va=1.0, b=math('DIVIDE', rxy, math('MAXIMUM', width, vb=0.02))), math('MULTIPLY', h, vb=0.35))
BURN = value(0)
field = math('SUBTRACT', math('ADD', math('MULTIPLY', math('SUBTRACT', noise, vb=0.5), vb=3.8), math('MULTIPLY', shape, vb=1.25)), BURN.outputs[0])
flame = math('MULTIPLY', math('POWER', math('MAXIMUM', field, vb=0.0), vb=1.35), T.outputs[0])
# a thick ball sums more emission along each ray: divide by its size so the core keeps its detail
L.new(math('DIVIDE', math('MULTIPLY', flame, vb=1.15), R.outputs[0]), vol.inputs['Emission Strength'])
dom.data.materials.append(mat)

ortho_camera(3.4 if MODE == 'ball' else 3.6, loc=(0, -10, 0.45 if MODE == 'ball' else 0.9))

for f in range(FR):
    t = f / (FR - 1)
    if MODE == 'ball':
        R.outputs[0].default_value = 0.15 + 1.2 * ease_out(t / 0.4, 3) + 0.2 * t
        T.outputs[0].default_value = (1.0 - 0.6 * smooth(0.6, 1.0, t)) * (0.5 + 0.5 * smooth(0.0, 0.05, t))
        BURN.outputs[0].default_value = 1.35 * smooth(0.25, 1.0, t) ** 1.2      # holes open, it breaks into tongues
        RISE.outputs[0].default_value = t * 1.3
        W1.outputs[0].default_value = t * 1.6; MIX.outputs[0].default_value = 0.0
    else:
        RISE.outputs[0].default_value = t * 2.4
        W1.outputs[0].default_value = t * 1.2; W2.outputs[0].default_value = t * 1.2 - 1.2
        MIX.outputs[0].default_value = t                      # seamless: frame FR-1 blends back to frame 0's noise
        T.outputs[0].default_value = 1.0
        R.outputs[0].default_value = 1.0
    s.render.filepath = os.path.join(OUT, f'f{f:04d}.png')
    bpy.ops.render.render(write_still=True)
    print('frame', f, flush=True)
print('FIRE DONE')
