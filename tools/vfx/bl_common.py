"""Shared helpers for the Blender VFX render scripts (run inside Blender: blender -b -P script.py -- args)."""
import bpy, math, os, sys, random
from mathutils import Vector


def args():
    a = sys.argv
    return a[a.index('--') + 1:] if '--' in a else []


def reset(engine='CYCLES', res=256, samples=32):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = engine
    if engine == 'CYCLES':
        s.cycles.device = 'CPU'
        s.cycles.samples = samples
        s.cycles.use_denoising = True
        s.cycles.max_bounces = 4
        s.cycles.volume_bounces = 1
    s.render.resolution_x = s.render.resolution_y = res
    s.render.film_transparent = True
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    s.render.image_settings.color_depth = '8'
    s.view_settings.view_transform = 'Standard'   # plain values: the game does the colour grading
    s.view_settings.look = 'None'
    w = bpy.data.worlds.new('W'); s.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.0
    return s


def ortho_camera(scale, loc=(0, -10, 0), rot=(math.pi / 2, 0, 0)):
    cam = bpy.data.cameras.new('Cam'); cam.type = 'ORTHO'; cam.ortho_scale = scale
    o = bpy.data.objects.new('Cam', cam); o.location = loc; o.rotation_euler = rot
    bpy.context.scene.collection.objects.link(o); bpy.context.scene.camera = o
    return o


def sun(rot=(math.radians(50), math.radians(-35), math.radians(30)), strength=3.0, angle=0.3):
    l = bpy.data.lights.new('Sun', 'SUN'); l.energy = strength; l.angle = angle
    o = bpy.data.objects.new('Sun', l); o.rotation_euler = rot
    bpy.context.scene.collection.objects.link(o)
    return o


def ease_out(t, p=3):
    t = min(1.0, max(0.0, t)); return 1 - (1 - t) ** p


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
