"""Bake optional AO02 contact shadows in metres for the Three.js card."""

import argparse
import hashlib
import json
from pathlib import Path
import struct
import subprocess


def lighting_for(home: Path, model: bytes) -> bytes:
    """Read the optional AO02 block, checking the source and its record sizes."""
    path = home / 'interior-light.bin'
    if not path.exists():
        return b''
    data = path.read_bytes()
    invalid = 'interior-light.bin 格式或长度错误'
    if len(data) < 48:
        raise ValueError(invalid)
    magic, size, digest, width, height, count = struct.unpack_from('<4sI32sHHI', data)
    if magic != b'AO02' or size != len(data):
        raise ValueError(invalid)
    if digest != hashlib.sha256(model).digest():
        raise ValueError('home.glb 已更新，请用 pipeline/bake_ao.py 重新烘焙或移除旧的 interior-light.bin')
    cursor = 48
    for _ in range(count):
        if cursor + 4 > size:
            raise ValueError(invalid)
        vertices = struct.unpack_from('<H', data, cursor + 2)[0]
        cursor += 4 + vertices * 4
    if cursor + width * height != size:
        raise ValueError(invalid)
    return data


def meshes(data, moving):
    from scipy.spatial.transform import Rotation

    size = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20+size])
    script = Path(__file__).with_name('interior_meshes.mjs')
    buf = subprocess.check_output(['node', script], input=data)
    cursor = 0
    while cursor < len(buf):
        index, verts, indices = struct.unpack_from('<3I', buf, cursor)
        cursor += 12
        transform = np.frombuffer(buf, '<f4', 10, cursor).astype(float)
        cursor += 40
        local, norm = np.frombuffer(buf, '<f4', verts*6, cursor).reshape(2, -1, 3)
        cursor += verts*24
        faces = np.frombuffer(buf, '<i4', indices, cursor).reshape(-1, 3)
        cursor += indices*4
        name = doc['nodes'][index].get('name', '')
        if name in moving or name.startswith((
            'Light_', 'HVAC_', 'Downlight', 'CeilingSpot', 'Soffit_', 'Cover_', 'Drying_',
        )) or name.endswith('_shadow'):
            continue
        if max(index, verts) > 65535:
            raise ValueError(f'{name} 超出 AO02 的 16 位节点编号或顶点数量限制，请拆分网格')
        origin = transform[:3]
        rotation = Rotation.from_quat(transform[3:7]).as_matrix().T
        scale = transform[7:]
        local = local * scale
        norm = norm / scale
        norm /= np.maximum(1.e-8, np.linalg.norm(norm, axis=1, keepdims=True))
        yield index, local, norm, faces, origin, rotation


def patches(local, normal, faces, origin, rotation):
    # Blender's hard edges give the large, flat faces independent vertices.
    # Avoid stretching light across a wall from four corner samples. Leave
    # the small bevels and curved objects on interpolated vertex visibility.
    if len(local) > 600 or np.prod(np.sort(np.ptp(local, axis=0))[-2:]) < .018:
        return
    for axis in range(3):
        for sign in (-1, 1):
            ids = np.flatnonzero(sign*normal[:, axis] > .999999)
            if len(ids) != 4 or np.ptp(local[ids, axis]) > .0001:
                continue
            mask = np.isin(faces, ids)
            if mask.any(axis=1).sum() != 2 or mask.sum() != 6:
                continue
            a, b = [k for k in range(3) if k != axis]
            p = local[ids].min(axis=0)
            extent = np.ptp(local[ids], axis=0)
            if extent[a]*extent[b] < .018 or min(extent[a], extent[b]) < .035:
                continue
            n = sign*rotation[axis]
            if n[1] < -.99 and origin[1] < .09:
                continue
            if extent[b] > extent[a]:
                a, b = b, a
            uv = (local[ids][:, [a, b]] - p[[a, b]]) / extent[[a, b]]
            if np.abs(uv-uv.round()).max() > .0001:
                continue
            # Extra resolution on floors, islands, desks and the rug.
            rate = 92 if n[1] > .99 and origin[1] < 1.3 else 50
            w, h = np.ceil(extent[[a, b]] * rate).astype(int) + 1
            yield (w, h, p @ rotation + origin, rotation[a]*extent[a],
                   rotation[b]*extent[b], n, ids, uv.round())


def prepare(glb, moving):
    all_p, all_f, vertices, atlas, items = [], [], [], [], []
    base = 0
    for index, p, n, f, origin, rotation in meshes(glb, moving):
        world = p @ rotation + origin
        all_p.append(world)
        all_f.append(f + base)
        base += len(p)
        coords = np.zeros((len(p), 2), '<u2')
        vertices.append(np.column_stack((world, n @ rotation)).astype('f'))
        items.append((index, coords))
        for w, h, start, a, b, normal, ids, uv in patches(p, n, f, origin, rotation):
            atlas.append((w, h, start, a, b, normal, ids, uv, coords))
    if not items:
        raise ValueError('没有可烘焙的静态网格，请使用单材质、不透明的网格节点')
    width, x, y, row = 2048, 0, 0, 0
    blocks, points = [], []
    for w, h, p, a, b, n, ids, uv, coords in sorted(atlas, key=lambda r: -r[1]):
        if x + w + 2 > width:
            y += row
            x = row = 0
        if w + 2 > width or y + h + 2 > 4096:
            raise ValueError('AO02 贴图超过 2048×4096，请检查米制比例或简化模型')
        # Store texel coordinates. A zero X is reserved for vertex data.
        coords[ids] = np.rint(uv * [w-1, h-1]) + [x+1, y+1]
        v, u = np.mgrid[0:h, 0:w]
        pos = p + (u.reshape(-1, 1)/(w-1))*a + (v.reshape(-1, 1)/(h-1))*b
        points.append(np.column_stack((pos, np.broadcast_to(n, pos.shape))).astype('f'))
        blocks.append((x, y, w, h))
        row = max(row, h+2)
        x += w+2
    height = max(1, y+row)
    print(len(items), 'meshes,', len(blocks), 'charts, atlas', width, height, flush=True)
    return (np.concatenate(all_p).astype('f'), np.concatenate(all_f), items, blocks,
            (height, width), np.concatenate(vertices+points))


def init_scene(positions, faces):
    global np
    import numpy as np
    from embreex.rtcore_scene import EmbreeScene
    from embreex.mesh_construction import TriangleMesh
    global scene, mesh
    scene = EmbreeScene()
    mesh = TriangleMesh(scene, positions, faces)


def trace(job):
    seed, samples, rays = job
    rng = np.random.default_rng(seed)
    p, n = samples[:, :3], samples[:, 3:]
    # Cosine-weighted low-discrepancy hemisphere, rotated per surface point.
    tangent = np.cross(n, np.eye(3, dtype='f')[np.argmin(np.abs(n), axis=1)])
    tangent /= np.maximum(1.e-6, np.linalg.norm(tangent, axis=1, keepdims=True))
    bitangent = np.cross(n, tangent)
    i = np.arange(rays, dtype='f')
    r = (i+.5)/rays
    phi = (2*np.pi)*(.618033989*i + rng.random((len(p), 1), dtype='f'))
    u, v = np.sqrt(r)*np.cos(phi), np.sqrt(r)*np.sin(phi)
    dirs = tangent[:, None]*u[:, :, None]+bitangent[:, None]*v[:, :, None]
    dirs += n[:, None]*np.sqrt(1-r)[:, None]
    origins = np.repeat(p+n*.002, rays, axis=0)
    d = scene.run(origins, dirs.reshape(-1, 3), query='DISTANCE').reshape(-1, rays)
    # A tight contact term and a much wider penumbra under larger furniture.
    return (.37*np.exp(-d/.116) + .63*np.exp(-d/.82)).mean(axis=1)


def bake(home, devices):
    from concurrent.futures import ProcessPoolExecutor
    import cv2
    import os
    import time
    start = time.time()
    data = (home / 'home.glb').read_bytes()
    output = home / 'interior-light.bin'
    moving = {name for d in devices if d['kind'] in ('cover', 'sofa') for name in d.get('nodes', [])}
    positions, faces, items, blocks, shape, points = prepare(data, moving)
    rays, step = int(os.environ.get('RAYS', '96')), 8192
    print(len(points), 'samples,', rays, 'rays per sample', flush=True)
    jobs = ((k, points[k:k+step], rays) for k in range(0, len(points), step))
    with ProcessPoolExecutor(max_workers=5, initializer=init_scene, initargs=(positions, faces)) as pool:
        values = np.concatenate(list(pool.map(trace, jobs)))
    if not np.isfinite(values).all():
        raise ValueError("烘焙出现非有限数值，请检查模型法线和缩放")
    atlas = np.zeros(shape, 'u1')
    raw = bytearray(struct.pack('<4sI32sHHI', b'AO02', 0, hashlib.sha256(data).digest(),
                                shape[1], shape[0], len(items)))
    k = 0
    for index, coords in items:
        vertex = coords[:, 0] == 0
        coords[vertex, 1] = np.rint(values[k:k+len(coords)][vertex]*255)
        raw += struct.pack('<HH', index, len(coords)) + coords.tobytes()
        k += len(coords)
    for x, y, w, h in blocks:
        patch = values[k:k+w*h].reshape(h, w)
        # Filter only within a face. Preserve narrow leg shadows and tile edges.
        patch = cv2.bilateralFilter(patch, 5, .085, 1.1)
        atlas[y:y+h+2, x:x+w+2] = np.pad(np.rint(255*patch), 1, mode='edge')
        k += w*h
    assert k == len(values)
    raw += atlas.tobytes()
    struct.pack_into('<I', raw, 4, len(raw))
    output.with_suffix('.tmp').write_bytes(raw)
    output.with_suffix('.tmp').replace(output)
    print('Baked', len(raw), 'bytes in %.1fs' % (time.time()-start))


if __name__ == '__main__':
    from validate import validate

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--home', type=Path, required=True)
    args = parser.parse_args()
    import numpy as np

    try:
        config = validate(args.home)
        bake(args.home, config['devices']['devices'])
    except ValueError as error:
        parser.error(str(error))
