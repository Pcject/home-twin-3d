"""Check the upload directory and the matching private dashboard file locally."""
import argparse
import hashlib
import json
from pathlib import Path
import re

ASSET = re.compile(r'register\.js|model\.bin|LICENSES\.txt|card-[a-f0-9]{12}\.js|p-[a-f0-9]{24}\.(?:bin|jpg)')


def digest(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f'缺失文件或符号链接 {path.name}')
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def verify(folder):
    public = folder / 'public'
    if public.is_symlink() or not public.is_dir():
        raise ValueError('找不到本地 public 目录')
    manifest = folder / 'deploy.json'
    version = digest(manifest)[:16]
    records = json.loads(manifest.read_bytes())
    files = records['files']
    if set(files) != {p.name for p in public.iterdir()} or not {'register.js', 'model.bin', 'LICENSES.txt'} <= files.keys():
        raise ValueError('public 文件与发布清单不一致')
    for name, expected in files.items():
        if not ASSET.fullmatch(name) or digest(public / name) != expected:
            raise ValueError(f'文件不在允许范围或摘要不匹配 {name}')
    modules = [n for n in files if n.startswith('card-')]
    if len(modules) != 1 or modules[0] not in (public / 'register.js').read_text():
        raise ValueError('register.js 引用的卡片模块不匹配')
    if digest(folder / 'dashboard.txt') != records['dashboard']:
        raise ValueError('私有卡片配置不匹配')
    return version


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--release', required=True, type=Path)
    args = parser.parse_args()
    print(f'版本 {verify(args.release)} 校验通过')
