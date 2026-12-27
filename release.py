"""构建本地阅读包与服务器包。仅打包公开产物，数据库在首次启动时创建。"""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile
import hashlib
import base64
import io
import json
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent
BACK = ROOT / 'backend'
WEB = ROOT / 'frontend'
DIST = WEB / 'dist'
OUT = ROOT / 'release'


def run(folder, *args, **env):
    subprocess.run(args, check=True, cwd=folder, env={**os.environ, 'CGO_ENABLED': '0', **env})


def package_linux(linux):
    """本地与持续集成共用同一份文件清单。"""
    files = [p for p in DIST.rglob('*') if p.is_file()]
    files.extend(ROOT / name for name in [
        'backend/bin/misaka-api', 'backend/catalog.json', 'deploy/compose.yaml',
        'deploy/nginx.conf', 'deploy/README.md', 'deploy/check.py',
    ])
    digests = {}
    with tarfile.open(linux, 'w:gz') as archive:
        for path in sorted(files):
            name = path.relative_to(ROOT).as_posix()
            data = path.read_bytes()
            digests[name] = hashlib.sha256(data).hexdigest()
            info = tarfile.TarInfo(name)
            info.mtime = int(path.stat().st_mtime)
            info.size = len(data)
            info.mode = 0o755 if name == 'backend/bin/misaka-api' else 0o644
            archive.addfile(info, io.BytesIO(data))
        manifest = json.dumps(digests, indent=2, sort_keys=True).encode('utf-8')
        info = tarfile.TarInfo('deploy/files.json')
        info.size = len(manifest)
        archive.addfile(info, io.BytesIO(manifest))
    with tarfile.open(linux) as archive:
        assert archive.getmember('backend/bin/misaka-api').mode & 0o111
        assert len([p for p in digests if p.startswith('frontend/dist/posts/') and p.endswith('/index.html')]) == 24
        # 用包内脚本检查实际解压结果，避免打包机的源码掩盖遗漏。
        with tempfile.TemporaryDirectory() as folder:
            for name in [*digests, 'deploy/files.json']:
                target = Path(folder) / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(archive.extractfile(name).read())
            run(Path(folder) / 'deploy', sys.executable, 'check.py', '--files-only')


def build():
    OUT.mkdir(exist_ok=True)
    npm = shutil.which('npm.cmd') or shutil.which('npm') or 'npm'
    run(BACK, 'go', 'test', './...')
    run(BACK, 'go', 'vet', './...')
    run(WEB, npm, 'test')
    run(WEB, npm, 'run', 'build')
    assert len(list((DIST / 'posts').glob('*/index.html'))) == 24
    assert len(ET.parse(DIST / 'feed.xml').findall('.//item')) == 24
    assert len(list((DIST / 'sky-map').glob('*/index.html'))) == 4
    assert (DIST / '404.html').is_file()
    assert len(ET.parse(DIST / 'sitemap.xml').findall('.//{*}loc')) == 30
    robots = (DIST / 'robots.txt').read_bytes()
    root = ET.parse(DIST / 'sitemap.xml').findtext('.//{*}loc')
    assert f'Sitemap: {root}sitemap.xml' in robots.decode('utf-8').splitlines()
    preview_files = {p.relative_to(DIST).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
                     for p in sorted(DIST.rglob('*')) if p.is_file()}
    manifest = base64.b64encode(json.dumps(preview_files).encode()).decode('ascii')
    for system, name in [('windows', 'lab.exe'), ('linux', 'misaka-api')]:
        flags = '-s -w'
        if system == 'windows':
            flags += ' -X main.previewManifest=' + manifest
        run(BACK, 'go', 'build', '-trimpath', '-ldflags='+flags, '-o', 'bin/'+name, '.', GOOS=system, GOARCH='amd64')
    windows = OUT / 'misaka-lab-windows-amd64.zip'
    linux = OUT / 'misaka-lab-linux-amd64.tar.gz'
    with zipfile.ZipFile(windows, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.write(BACK / 'bin/lab.exe', 'lab.exe')
        for script, port in [('start.cmd', 4173), ('start-alt.cmd', 4174)]:
            archive.writestr(script, '\r\n'.join([
                '@echo off',
                'setlocal DisableDelayedExpansion',
                'set "GIN_MODE=release"',
                f'set "ADDR=127.0.0.1:{port}"',
                'set "DB_PATH=:memory:"',
                'set "LAB_DIST=%~dp0dist"',
                f'echo http://127.0.0.1:{port}/',
                '"%~dp0lab.exe"',
                'if errorlevel 1 (pause & exit /b 1)',
                '',
            ]))
        archive.writestr('使用说明.txt', (
            '请先完整解压到独立目录，保留 dist 文件夹和 lab.exe。\r\n\r\n'
            '若启动时提示文件缺失或损坏，请把同一份压缩包重新解压到空目录，避免混用不同版本。\r\n'
            '运行 start.cmd，看到“接口服务已启动”后，用浏览器打开 http://127.0.0.1:4173/ 。\r\n'
            '若 4173 已被其他程序占用，运行 start-alt.cmd，打开 http://127.0.0.1:4174/ 。\r\n'
            '要直接看文章，可在打开的地址后加 explore/?read=plain 。\r\n'
            '浏览时请保持命令窗口打开，关闭窗口即可停止本地服务。\r\n'
        ).encode('utf-8-sig'))
        for file in DIST.rglob('*'):
            if file.is_file():
                archive.write(file, file.relative_to(WEB))
    with zipfile.ZipFile(windows) as archive:
        assert archive.testzip() is None
        assert archive.read('dist/robots.txt') == robots
        if {n[5:]: hashlib.sha256(archive.read(n)).hexdigest()
                for n in archive.namelist() if n.startswith('dist/')} != preview_files:
            raise ValueError('打包期间预览资源发生变化，请重新构建')
    package_linux(linux)
    hashes = ''.join(f'{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n' for p in (windows, linux))
    (OUT / 'SHA256SUMS').write_text(hashes, encoding='ascii', newline='\n')
    print(hashes)


if __name__ == '__main__':
    build()
