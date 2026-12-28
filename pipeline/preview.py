"""Generate one standalone HTML preview with local simulated HA states."""
import argparse
import base64
from pathlib import Path

from pack import ROOT, bundle, notices, payload
from validate import read_json, validate


def preview(home, out):
    config = validate(home)
    mock = home / 'mock_states.json'
    config['mock'] = read_json(mock) if mock.exists() else {}
    encoded = base64.b64encode(payload(home, config)).decode()
    code = bundle(ROOT / 'pipeline/mock.mjs').decode().replace('</script', '<\\/script')
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src data: blob:">
<title>本地模拟</title><style>body{{margin:0}}</style>
<home-twin-preview></home-twin-preview>
<script id="payload" type="application/octet-stream">{encoded}</script>
<script type="module">{code}</script><!--{notices()}--></html>""")
    print(f'离线模拟预览 {out.resolve().as_uri()}，含未加密的家庭素材，请勿上传。')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--home', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    preview(args.home, args.out)
