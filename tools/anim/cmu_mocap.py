"""CMU motion-capture (ASF/AMC) → Magebreak canonical-rig clips.

Motion data: CMU Graphics Lab Motion Capture Database, http://mocap.cs.cmu.edu
(created with funding from NSF EIA-0196217; free to use, see the site for terms).

The game's pose space (src/character/pose.js, rig.js) is "canonical": every bone frame is world
aligned at rest (X = character's left, Y = up, Z = forward), and a pose is a local rotation per
bone, A_i = C_parent⁻¹ · C_i, where C_i is the bone's world rotation away from its canonical rest.
CMU's ASF rest pose uses the same axes (X left, Y up, facing +Z), so a CMU joint's global rotation
away from its own rest, M_j, carries over directly — except that the rest *directions* of some
bones differ (CMU's T-pose arms vs. the canonical arms-down pose), which a fixed alignment fixes:
    C_i = M_j · rotFromTo(canonicalDir_i, asfDir_j)

Per clip this writes the local quaternions for every game bone per frame, plus what the game needs
to sit the rig on the ground and sync the cycle to the run speed:
    clear[f]   how high the lowest foot is off the floor (fraction of the CMU leg length)
    hipX/Z[f]  the pelvis' sway / surge around its average path (fraction of leg length)
    stride     ground covered per cycle (fraction of leg length), dur (s)

A clip (--mode clip) also gets its flight marks when it holds a jump: take (last foot leaves the
floor), apex (pelvis highest) and land (first foot back down), in seconds from the clip start.

usage: python3 cmu_mocap.py ASF AMC OUT.json [--mode cycle|clip] [--start F --end F] [--step K]
       [--fps HZ]   (capture rate; most CMU trials are 120 Hz, some subjects (e.g. 75, 88) are 60 Hz)
"""
import json, math, sys
import numpy as np

SCALE = (1.0 / 0.45) * 2.54 / 100.0   # ASF length units → metres

# ------------------------------------------------------------------ parsing
def parse_asf(path):
    bones = {'root': {'name': 'root', 'dir': np.zeros(3), 'len': 0.0, 'axis': np.zeros(3), 'dof': ['tx', 'ty', 'tz', 'rx', 'ry', 'rz']}}
    hier = {}
    lines = open(path).read().splitlines()
    i = 0
    sec = None
    cur = None
    while i < len(lines):
        ln = lines[i].strip()
        i += 1
        if not ln or ln.startswith('#'):
            continue
        if ln.startswith(':'):
            sec = ln.split()[0]
            continue
        if sec == ':bonedata':
            t = ln.split()
            if t[0] == 'begin':
                cur = {'dof': []}
            elif t[0] == 'end':
                bones[cur['name']] = cur
                cur = None
            elif t[0] == 'name':
                cur['name'] = t[1]
            elif t[0] == 'direction':
                cur['dir'] = np.array([float(x) for x in t[1:4]])
            elif t[0] == 'length':
                cur['len'] = float(t[1]) * SCALE
            elif t[0] == 'axis':
                cur['axis'] = np.radians([float(x) for x in t[1:4]])
            elif t[0] == 'dof':
                cur['dof'] = t[1:]
        elif sec == ':hierarchy':
            t = ln.split()
            if t[0] in ('begin', 'end'):
                continue
            hier[t[0]] = t[1:]
    parent = {}
    for p, cs in hier.items():
        for c in cs:
            parent[c] = p
    return bones, parent


def parse_amc(path):
    frames = []
    cur = None
    for ln in open(path).read().splitlines():
        ln = ln.strip()
        if not ln or ln.startswith('#') or ln.startswith(':'):
            continue
        t = ln.split()
        if len(t) == 1 and t[0].isdigit():
            cur = {}
            frames.append(cur)
            continue
        cur[t[0]] = [float(x) for x in t[1:]]
    return frames

# ------------------------------------------------------------------ rotations
def rx(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
def ry(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
def rz(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
def euler_xyz(a):   # ASF/AMC "XYZ": rotate about x, then y, then z (static axes)
    return rz(a[2]) @ ry(a[1]) @ rx(a[0])

def mat2quat(m):
    t = np.trace(m)
    if t > 0:
        s = math.sqrt(t + 1.0) * 2
        w = 0.25 * s; x = (m[2, 1] - m[1, 2]) / s; y = (m[0, 2] - m[2, 0]) / s; z = (m[1, 0] - m[0, 1]) / s
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        s = math.sqrt(1.0 + m[0, 0] - m[1, 1] - m[2, 2]) * 2
        w = (m[2, 1] - m[1, 2]) / s; x = 0.25 * s; y = (m[0, 1] + m[1, 0]) / s; z = (m[0, 2] + m[2, 0]) / s
    elif m[1, 1] > m[2, 2]:
        s = math.sqrt(1.0 + m[1, 1] - m[0, 0] - m[2, 2]) * 2
        w = (m[0, 2] - m[2, 0]) / s; x = (m[0, 1] + m[1, 0]) / s; y = 0.25 * s; z = (m[1, 2] + m[2, 1]) / s
    else:
        s = math.sqrt(1.0 + m[2, 2] - m[0, 0] - m[1, 1]) * 2
        w = (m[1, 0] - m[0, 1]) / s; x = (m[0, 2] + m[2, 0]) / s; y = (m[1, 2] + m[2, 1]) / s; z = 0.25 * s
    q = np.array([x, y, z, w])
    return q / np.linalg.norm(q)

def rot_from_to(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b)
    v = np.cross(a, b); c = float(np.dot(a, b))
    if c < -0.9999:
        ax = np.cross(a, [1, 0, 0])
        if np.linalg.norm(ax) < 1e-6: ax = np.cross(a, [0, 1, 0])
        ax /= np.linalg.norm(ax)
        return 2 * np.outer(ax, ax) - np.eye(3)
    vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + vx + vx @ vx * (1 / (1 + c))

def qmul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return np.array([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz])
def qinv(q):
    return np.array([-q[0], -q[1], -q[2], q[3]])
def slerp(a, b, u):
    d = float(np.dot(a, b))
    if d < 0: b = -b; d = -d
    if d > 0.9995:
        r = a + (b - a) * u
        return r / np.linalg.norm(r)
    th = math.acos(d)
    return (math.sin((1 - u) * th) * a + math.sin(u * th) * b) / math.sin(th)

# ------------------------------------------------------------------ forward kinematics
def fk(bones, parent, frame):
    """global rotation (relative to the ASF rest pose) and joint positions (m) for one frame"""
    R, P = {}, {}
    order = ['root']
    kids = {}
    for c, p in parent.items():
        kids.setdefault(p, []).append(c)
    k = 0
    while k < len(order):
        order += kids.get(order[k], [])
        k += 1
    for name in order:
        b = bones[name]
        if name == 'root':
            v = frame['root']
            R[name] = euler_xyz(np.radians(v[3:6]))
            P[name] = np.array(v[0:3]) * SCALE
            P[name + '_end'] = P[name]
            continue
        C = euler_xyz(b['axis']); Ci = C.T
        a = np.zeros(3)
        vals = frame.get(name, [])
        for j, d in enumerate(b['dof']):
            if j < len(vals):
                a['xyz'.index(d[1])] = math.radians(vals[j])
        R[name] = R[parent[name]] @ C @ euler_xyz(a) @ Ci
        P[name] = P[parent[name] + '_end'] if parent[name] != 'root' else P['root']
        P[name + '_end'] = P[name] + R[name] @ (b['dir'] * b['len'])
    return R, P

# ------------------------------------------------------------------ the game rig
GAME = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
        'shoulder_L', 'upperArm_L', 'foreArm_L', 'hand_L',
        'shoulder_R', 'upperArm_R', 'foreArm_R', 'hand_R',
        'upperLeg_L', 'lowerLeg_L', 'foot_L', 'toes_L',
        'upperLeg_R', 'lowerLeg_R', 'foot_R', 'toes_R']
GPARENT = {'hips': None, 'spine': 'hips', 'chest': 'spine', 'upperChest': 'chest', 'neck': 'upperChest', 'head': 'neck',
           'shoulder_L': 'upperChest', 'upperArm_L': 'shoulder_L', 'foreArm_L': 'upperArm_L', 'hand_L': 'foreArm_L',
           'shoulder_R': 'upperChest', 'upperArm_R': 'shoulder_R', 'foreArm_R': 'upperArm_R', 'hand_R': 'foreArm_R',
           'upperLeg_L': 'hips', 'lowerLeg_L': 'upperLeg_L', 'foot_L': 'lowerLeg_L', 'toes_L': 'foot_L',
           'upperLeg_R': 'hips', 'lowerLeg_R': 'upperLeg_R', 'foot_R': 'lowerLeg_R', 'toes_R': 'foot_R'}
SRC = {'hips': 'root', 'spine': 'lowerback', 'chest': 'upperback', 'upperChest': 'thorax', 'neck': 'lowerneck', 'head': 'head',
       'shoulder_L': 'lclavicle', 'upperArm_L': 'lhumerus', 'foreArm_L': 'lradius', 'hand_L': 'lhand',
       'shoulder_R': 'rclavicle', 'upperArm_R': 'rhumerus', 'foreArm_R': 'rradius', 'hand_R': 'rhand',
       'upperLeg_L': 'lfemur', 'lowerLeg_L': 'ltibia', 'foot_L': 'lfoot', 'toes_L': 'ltoes',
       'upperLeg_R': 'rfemur', 'lowerLeg_R': 'rtibia', 'foot_R': 'rfoot', 'toes_R': 'rtoes'}
def dir_deg(out, side, fwd):
    a, f = math.radians(out), math.radians(fwd)
    v = np.array([math.sin(a) * side, -math.cos(a) * math.cos(f), math.sin(f) * math.cos(a)])
    return v / np.linalg.norm(v)
CANON = {
    'upperArm_L': dir_deg(13, 1, 0), 'foreArm_L': dir_deg(8, 1, 8), 'hand_L': dir_deg(8, 1, 8),
    'upperArm_R': dir_deg(13, -1, 0), 'foreArm_R': dir_deg(8, -1, 8), 'hand_R': dir_deg(8, -1, 8),
    'upperLeg_L': dir_deg(3, 1, 0), 'lowerLeg_L': dir_deg(2, 1, -1), 'upperLeg_R': dir_deg(3, -1, 0), 'lowerLeg_R': dir_deg(2, -1, -1),
    'foot_L': np.array([0, -0.66, 0.75]) / np.linalg.norm([0, -0.66, 0.75]), 'foot_R': np.array([0, -0.66, 0.75]) / np.linalg.norm([0, -0.66, 0.75]),
    'toes_L': np.array([0, -0.2, 1]) / np.linalg.norm([0, -0.2, 1]), 'toes_R': np.array([0, -0.2, 1]) / np.linalg.norm([0, -0.2, 1]),
}

def retarget(bones, parent, frames, heading):
    H = ry(-heading)
    out_q, roots, feet = [], [], []
    align = {g: (rot_from_to(CANON[g], bones[SRC[g]]['dir']) if g in CANON else np.eye(3)) for g in GAME}
    for fr in frames:
        R, P = fk(bones, parent, fr)
        C = {g: H @ R[SRC[g]] @ align[g] for g in GAME}
        Cq = {g: mat2quat(C[g]) for g in GAME}
        loc = []
        for g in GAME:
            p = GPARENT[g]
            q = Cq[g] if p is None else qmul(qinv(Cq[p]), Cq[g])
            loc.append(q)
        out_q.append(loc)
        roots.append(H @ P['root'])
        feet.append([(H @ P[n]) for n in ('lfoot', 'ltoes', 'ltoes_end', 'rfoot', 'rtoes', 'rtoes_end')])
    return np.array(out_q), np.array(roots), np.array(feet)


def leg_len(bones):
    return bones['lfemur']['len'] + bones['ltibia']['len']


def heading_of(bones, parent, frames):
    """average facing (yaw from +Z toward +X) of the pelvis over the frames"""
    s = np.zeros(2)
    for fr in frames[:: max(1, len(frames) // 40)]:
        R, _ = fk(bones, parent, fr)
        f = R['root'] @ np.array([0, 0, 1.0])
        s += [f[0], f[2]]
    return math.atan2(s[0], s[1])


def main():
    a = sys.argv[1:]
    asf, amc, out = a[0], a[1], a[2]
    bones, parent = parse_asf(asf)
    frames = parse_amc(amc)
    opts = {a[i]: a[i + 1] for i in range(3, len(a) - 1) if a[i].startswith('--')}
    f0 = int(opts.get('--start', 0)); f1 = int(opts.get('--end', len(frames)))
    frames = frames[f0:f1]
    heading = heading_of(bones, parent, frames)
    Q, roots, feet = retarget(bones, parent, frames, heading)
    L = leg_len(bones)
    # the floor: where the feet rest
    lowest = np.min(feet[:, :, 1], axis=1)
    floor = np.percentile(lowest, 3)
    # per-foot height above its own resting height (ankle and toe joints)
    ankL, toeL, ankR, toeR = feet[:, 0, 1], feet[:, 1, 1], feet[:, 3, 1], feet[:, 4, 1]
    rest = {k: np.percentile(v, 4) for k, v in (('aL', ankL), ('tL', toeL), ('aR', ankR), ('tR', toeR))}
    clearL = np.minimum(ankL - rest['aL'], toeL - rest['tL'])
    clearR = np.minimum(ankR - rest['aR'], toeR - rest['tR'])
    clear = np.maximum(0, np.minimum(clearL, clearR))
    HZ = float(opts.get('--fps', 120))
    res = {'src': amc.split('/')[-1], 'fps': HZ, 'bones': GAME, 'n': len(frames), 'legLen': L}
    mode = opts.get('--mode', 'cycle')
    if mode == 'cycle':
        # one stride: left foot strike → next left foot strike. Short clips may hold only one left
        # strike: then take right strike → right strike and roll it round to start at the left one
        def strikes_of(c):
            con = c < 0.012
            return [i for i in range(1, len(con)) if con[i] and not con[i - 1]]
        strikes, roll_from = strikes_of(clearL), None
        if len(strikes) < 2:
            sR, sL = strikes_of(clearR), strikes
            pairs = [(a, b) for a, b in zip(sR, sR[1:]) if any(a < x < b for x in sL)]
            if not pairs:
                raise SystemExit('no full cycle found: strikes L %s R %s' % (sL, sR))
            strikes = list(pairs[len(pairs) // 2])
            roll_from = next(x for x in sL if strikes[0] < x < strikes[1])
        # take the middle cycle (steady state)
        k = max(0, len(strikes) // 2 - 1)
        s0, s1 = strikes[k], strikes[k + 1]
        n = s1 - s0
        N = 40
        q = np.zeros((N, len(GAME), 4)); cl = np.zeros(N); hx = np.zeros(N); hz = np.zeros(N); hy = np.zeros(N)
        travel = roots[s1] - roots[s0]
        for j in range(N):
            x = s0 + j * n / N
            i0 = int(math.floor(x)); u = x - i0; i1 = min(i0 + 1, len(frames) - 1)
            for b in range(len(GAME)):
                q[j, b] = slerp(Q[i0, b], Q[i1, b], u)
            r = roots[i0] * (1 - u) + roots[i1] * u
            lin = roots[s0] + travel * (j / N)
            hx[j] = (r[0] - lin[0]) / L; hz[j] = (r[2] - lin[2]) / L
            hy[j] = (r[1] - floor) / L
            cl[j] = (clear[i0] * (1 - u) + clear[i1] * u) / L
        # make the loop seamless: the pose one sample past the end (frame s1) should be the first
        # pose again; spread the leftover difference over the cycle, q'[j] = q[j]·slerp(I, q_end⁻¹·q_0, j/N)
        I = np.array([0.0, 0.0, 0.0, 1.0])
        for b in range(len(GAME)):
            corr = qmul(qinv(Q[s1, b]), q[0, b])
            if corr[3] < 0: corr = -corr
            for j in range(N):
                q[j, b] = qmul(q[j, b], slerp(I, corr, j / N))
        # …and the same for the pelvis height and the foot clearance (sway and surge are measured
        # from the straight s0 → s1 path, so they already start and end at 0)
        ey = (roots[s1][1] - floor) / L
        for j in range(N):
            w = j / N
            hy[j] += (hy[0] - ey) * w
            cl[j] += (cl[0] - clear[s1] / L) * w
        roll = 0
        if roll_from is not None:
            # the loop is seamless now, so it can start anywhere: start it at the left strike
            roll = int(round((roll_from - s0) / n * N)) % N
            q = np.roll(q, -roll, axis=0); cl = np.roll(cl, -roll); hx = np.roll(hx, -roll); hz = np.roll(hz, -roll); hy = np.roll(hy, -roll)
        # per-foot contact windows (phase of touch-down and lift-off, 0 = left strike), which the game
        # uses to time-warp the cycle: the stance shortens as the speed goes up, the swing keeps its time
        start = roll_from if roll_from is not None else s0
        # contact: a point of the foot (ankle, ball or toe tip) both near its resting height and
        # nearly still (the tip is the last thing to leave the ground at toe-off), with one-frame gaps
        # closed; sampled round the periodic cycle s0..s1
        def contact(k0):
            pts = feet[:, k0:k0 + 3, :]
            h = pts[:, :, 1] - np.percentile(pts[:, :, 1], 4, axis=0)
            v = np.zeros(h.shape)
            v[1:] = np.hypot(np.diff(pts[:, :, 0], axis=0), np.diff(pts[:, :, 2], axis=0)) * HZ
            v[0] = v[1]
            return np.any((h < 0.045) & (v < 0.9), axis=1)
        def window(con):
            seq = [bool(con[s0 + (start - s0 + k) % n]) for k in range(n)]
            for k in range(n):
                if not seq[k] and seq[k - 1] and seq[(k + 1) % n]: seq[k] = True
            runs, k = [], 0
            while k < n:
                if seq[k] and not seq[k - 1]:
                    e = k
                    while seq[(e + 1) % n] and e - k < n: e += 1
                    runs.append((k, e + 1))
                k += 1
            on, off = max(runs, key=lambda r: r[1] - r[0]) if runs else (0, n // 3)
            if on > n * 0.8: on -= n; off -= n   # a strike just before the start: negative phase
            return [round(on / n, 4), round(off / n, 4)]
        cL, cR = window(contact(0)), window(contact(3))
        if '--asym' not in a:
            # symmetric cycle: average the stride with its own mirror image half a cycle later, so
            # both legs move alike and the two steps take exactly the same time (the capture's small
            # left/right differences are noise as far as the game is concerned)
            H2 = N // 2
            MIR = [GAME.index(g.replace('_L', '_X').replace('_R', '_L').replace('_X', '_R')) for g in GAME]
            q2 = q.copy()
            for j in range(N):
                jj = (j + H2) % N
                for b in range(len(GAME)):
                    m = q[jj, MIR[b]] * np.array([1.0, -1.0, -1.0, 1.0])
                    q2[j, b] = slerp(q[j, b], m, 0.5)
            q = q2
            sh = lambda v, sgn=1.0: np.array([(v[j] + sgn * v[(j + H2) % N]) / 2 for j in range(N)])
            cl, hy, hz, hx = sh(cl), sh(hy), sh(hz), sh(hx, -1.0)
            on = (cL[0] + cR[0] - 0.5) / 2; off = (cL[1] + cR[1] - 0.5) / 2
            cL, cR = [round(on, 4), round(off, 4)], [round(on + 0.5, 4), round(off + 0.5, 4)]
        res['contactL'] = cL; res['contactR'] = cR
        res.update({'mode': 'cycle', 'N': N, 'dur': n / HZ, 'stride': float(math.hypot(travel[0], travel[2]) / L),
                    'speed': float(math.hypot(travel[0], travel[2]) / (n / HZ)),
                    'q': [round(float(v), 5) for v in q.reshape(-1)], 'clear': [round(float(v), 4) for v in cl],
                    'hipX': [round(float(v), 4) for v in hx], 'hipZ': [round(float(v), 4) for v in hz], 'hipY': [round(float(v), 4) for v in hy]})
        print('%s: frames %d..%d (%d, %.3fs), stride %.2fm, speed %.2fm/s, leg %.2fm' % (res['src'], f0 + s0, f0 + s1, n, n / HZ, res['stride'] * L, res['speed'], L))
    else:
        step = int(opts.get('--step', 4))
        idx = list(range(0, len(frames), step))
        q = Q[idx]
        r0 = roots[idx[0]]
        # flight: the longest run of frames with both feet clear of the floor
        air = clear > 0.03
        best, k = (0, 0), 0
        while k < len(air):
            if air[k]:
                j = k
                while j < len(air) and air[j]: j += 1
                if j - k > best[1] - best[0]: best = (k, j)
                k = j
            else: k += 1
        if best[1] > best[0]:
            a0, a1 = best
            apex = a0 + int(np.argmax(roots[a0:a1, 1]))
            res['marks'] = {'take': round(a0 / HZ, 4), 'apex': round(apex / HZ, 4), 'land': round(a1 / HZ, 4)}
            print('flight: frames %d..%d (%.3fs), apex %d, peak %.2fm' % (f0 + a0, f0 + a1, (a1 - a0) / HZ, f0 + apex, roots[apex, 1] - floor))
        res.update({'mode': 'clip', 'fps': HZ / step, 'N': len(idx),
                    'q': [round(float(v), 5) for v in q.reshape(-1)], 'clear': [round(float(clear[i] / L), 4) for i in idx],
                    'hipX': [round(float((roots[i][0] - r0[0]) / L), 4) for i in idx], 'hipZ': [round(float((roots[i][2] - r0[2]) / L), 4) for i in idx],
                    'hipY': [round(float((roots[i][1] - floor) / L), 4) for i in idx]})
        print('%s: clip %d frames at %.0f fps' % (res['src'], len(idx), HZ / step))
    json.dump(res, open(out, 'w'), separators=(',', ':'))


if __name__ == '__main__':
    main()
