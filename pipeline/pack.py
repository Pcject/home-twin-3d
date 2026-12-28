"""Build a local HA release. Only the public/ subdirectory is served."""

import argparse
import base64
import gzip
import hashlib
import json
from pathlib import Path
import secrets
import struct
import subprocess
import tempfile

from validate import validate
from release import digest, verify

ROOT = Path(__file__).resolve().parents[1]
CARD = ROOT / 'packages/card'


def bundle(entry):
    return subprocess.check_output([
        ROOT / 'node_modules/.bin/esbuild', entry, '--bundle', '--minify',
        '--format=esm', '--target=es2022', '--loader:.css=text', '--legal-comments=inline',
    ], cwd=ROOT)


def seal(data, key, aad=''):
    if not key:
        return data
    # Pass the key through stdin, never the command line. Layout: nonce, ciphertext, tag.
    return subprocess.run(['node', '-e', """
const crypto = require('node:crypto')
const input = require('node:fs').readFileSync(0)
const nonce = crypto.randomBytes(12)
const cipher = crypto.createCipheriv('aes-256-gcm', input.subarray(0,32), nonce)
cipher.setAAD(Buffer.from(process.argv[1]))
process.stdout.write(Buffer.concat([nonce, cipher.update(input.subarray(32)), cipher.final(), cipher.getAuthTag()]))
""", aad], input=key + data, stdout=subprocess.PIPE, check=True).stdout


def payload(home, config, public=None, key=None):
    model = (home / 'home.glb').read_bytes()
    if (home / 'interior-light.bin').exists():
        from bake_ao import lighting_for
        model += lighting_for(home, model)
    garage = config['home'].get('garage', {})
    car = garage.pop('customCarGlb', None)
    if garage.get('enabled') and car:
        model += (home / car).read_bytes()
    if config['home'].get('features', {}).get('tour') is False:
        config['tour'].pop('stations', None)
        config['tour'].pop('preferred', None)
    for station in config['tour'].get('stations', []):
        station.pop('source', None)
        for field in ('preview', 'file'):
            if not station.get(field):
                continue
            jpeg = (home / station[field]).read_bytes()
            if public is None:
                station[field] = 'data:image/jpeg;base64,' + base64.b64encode(jpeg).decode()
            else:
                aad = 'home-twin/panorama/' + station['id'] + ('/preview' if field == 'preview' else '')
                photo = seal(jpeg, key, aad)
                name = 'p-' + hashlib.sha256(photo).hexdigest()[:24] + ('.bin' if key else '.jpg')
                (public / name).write_bytes(photo)
                station[field] = name
    header = json.dumps(config, ensure_ascii=False, separators=(',', ':')).encode()
    raw = struct.pack('<I', len(header)) + header + model
    return seal(gzip.compress(raw, compresslevel=6, mtime=0), key)


def pack(home, out):
    config = validate(home)
    key = secrets.token_bytes(32) if config['home'].get('features', {}).get('encryption', True) else None
    tag = config['home'].get('cardElement', 'home-twin-3d')
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out) as temp:
        stage = Path(temp)
        public = stage / 'public'
        public.mkdir()
        (public / 'model.bin').write_bytes(payload(home, config, public, key))
        module = bundle(CARD / 'entry.js')
        name = 'card-' + hashlib.sha256(module).hexdigest()[:12] + '.js'
        (public / name).write_bytes(module)
        register = (CARD / 'register.js').read_text().replace('CARD_ELEMENT', tag).replace('CARD_MODULE', name)
        (public / 'register.js').write_text(register)
        (public / 'LICENSES.txt').write_text(notices())
        manifest = {p.name: digest(p) for p in sorted(public.iterdir())}
        dashboard = 'type: custom:' + tag + '\n'
        if key:
            dashboard += 'unlock: "' + base64.urlsafe_b64encode(key).decode().rstrip('=') + '"\n'
        (stage / 'dashboard.txt').write_text(dashboard)
        (stage / 'dashboard.txt').chmod(0o600)
        records = {'files': manifest, 'dashboard': digest(stage / 'dashboard.txt')}
        (stage / 'deploy.json').write_text(json.dumps(records, indent=2) + '\n')
        version = verify(stage)
        # Preserve previous releases and never put previews or credentials in the upload folder.
        if (out / 'public').exists():
            previous = verify(out)
            if previous == version:
                print(f'版本 {version} 无变化')
                return
            old = out / 'versions' / previous
            old.mkdir(parents=True, exist_ok=True)
            for item in ('public', 'deploy.json', 'dashboard.txt'):
                if (old / item).exists():
                    raise ValueError(f'请核对已有归档 {old}，未覆盖旧版本')
            for item in ('public', 'deploy.json', 'dashboard.txt'):
                (out / item).rename(old / item)
        for item in ('public', 'deploy.json', 'dashboard.txt'):
            (stage / item).rename(out / item)
    print(f'已打包 {version}，只部署 {out / "public"}，私有卡片配置见 {out / "dashboard.txt"}')


def notices():
    paths = [ROOT / 'LICENSE', ROOT / 'node_modules/three/LICENSE', ROOT / 'node_modules/@noble/ciphers/LICENSE']
    return '\n'.join(path.read_text() for path in paths)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--home', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    pack(args.home, args.out)
