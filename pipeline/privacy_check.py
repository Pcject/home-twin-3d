"""Flag likely household data in files that could be published with this project."""

import argparse
from fnmatch import fnmatch
import os
from pathlib import Path
import re
import subprocess
import sys


PRIVATE_NAMES = (
    ".env", ".env.*", "*.secret", "*.pem", "*.key", "secrets.yaml", "registry*.json",
    "snapshot*.json", "model-inputs.json", "dashboard.txt", "deploy.json",
    "*.blend*", "*.glb", "*.gltf", "*.jpg", "*.jpeg", "*.heic", "*.png", "*.webp",
    "*.insv", "*.insp", "*.mp4", "*.mov", "*.zip", "*.bin",
)
HOUSEHOLD_DIRS = {"workspace", "my-home", "private", ".storage"}
CHECKS = {
    "本机用户目录": re.compile(r"(?:/Users/|/home/|[A-Za-z]:\\Users\\)[\w.-]+[/\\]"),
    "内网 IP": re.compile(r"(?<![\d.])(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?![\d.])"),
    "疑似凭据": re.compile(
        r"\bBearer\s+[\w.~/-]{16,}|\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}|-----BEGIN [\w ]*PRIVATE KEY-----"
        r"""|\b(?:ha_token|access_token|refresh_token|password|unlock)["']?\s*[:=]\s*["']?[\w.~/-]{16,}""", re.I),
    "非示例 HA 实体": re.compile(
        r"""(?:["'`]|\bentity(?:_id)?\s*:\s*)(?:person|device_tracker|sensor|binary_sensor|switch|button|"""
        r"light|climate|fan|cover|weather|media_player|number|select|vacuum|lock|camera|remote|automation)\."
        r"""(?!(?:demo|sample|example|test)(?:_|\b)|home_twin_usage_|all\b)[a-z0-9_]+(?=["'`\s,]|$)"""),
}


def candidates(root):
    if (root / ".git").exists():
        # Include force-added files even if a matching ignore rule now exists.
        paths = subprocess.check_output(
            ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"], cwd=root)
        for item in paths.split(b"\0"):
            if item:
                yield root / os.fsdecode(item)
    else:
        for directory, dirs, names in os.walk(root):
            dirs[:] = [d for d in dirs if d not in {".git", ".venv", "node_modules", "__pycache__", "dist", "build"}]
            for name in names:
                yield Path(directory) / name


def scan(root: Path) -> list[str]:
    findings = []
    for path in candidates(root):
        relative = path.relative_to(root)
        demo = relative == Path("demo/home.glb")
        if path.is_symlink() or HOUSEHOLD_DIRS.intersection(relative.parts) or (
            not demo and any(fnmatch(path.name.lower(), pattern) for pattern in PRIVATE_NAMES)
        ):
            findings.append(f"{relative} — 私有文件、素材或符号链接")
            continue
        if not path.is_file():
            continue
        if demo:
            # Scan the glTF JSON metadata, excluding the binary geometry chunk.
            with path.open("rb") as stream:
                header = stream.read(20)
                data = stream.read(int.from_bytes(header[12:16], "little"))
        else:
            data = path.read_bytes()
        for i, line in enumerate(data.decode("utf-8", errors="replace").splitlines(), 1):
            for label, pattern in CHECKS.items():
                if pattern.search(line):
                    findings.append(f"{relative}:{i} — {label}")
    return sorted(findings)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("."))
    args = parser.parse_args()
    if not args.root.is_dir():
        parser.error("检查目录不存在")
    issues = scan(args.root)
    if issues:
        print("\n".join(issues), file=sys.stderr)
        sys.exit(1)
    print("未命中已知隐私规则，公开前请人工核对素材、姓名和位置等信息。")
