"""从解压目录核对本机服务，仅读取公开页面和接口。"""
import argparse
import hashlib
import html
import http.client
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'frontend' / 'dist'


def verify_files(public_origin):
    manifest = ROOT / 'deploy/files.json'
    if not manifest.is_file():
        raise ValueError('缺少 deploy/files.json，请从完整的 Linux 发布包运行检查')
    expected = json.loads(manifest.read_bytes())
    paths = {p.relative_to(ROOT).as_posix() for p in DIST.rglob('*') if p.is_file()}
    paths.update({'backend/bin/misaka-api', 'backend/catalog.json', 'deploy/compose.yaml',
                  'deploy/nginx.conf', 'deploy/README.md', 'deploy/check.py'})
    errors = []
    for name in sorted(paths | set(expected)):
        if name not in expected:
            errors.append(f'清单外文件 {name}')
        elif name not in paths or not (ROOT / name).is_file():
            errors.append(f'缺少文件 {name}')
        elif hashlib.sha256((ROOT / name).read_bytes()).hexdigest() != expected[name]:
            errors.append(f'文件内容已变化 {name}')
    if public_origin and (DIST / 'robots.txt').is_file():
        robots = (DIST / 'robots.txt').read_text(encoding='utf-8')
        if f'Sitemap: {public_origin.rstrip("/")}/sitemap.xml' not in robots.splitlines():
            errors.append('站点地图地址与指定的正式地址不一致，请检查构建时的 SITE_URL')
    if errors:
        raise ValueError('\n'.join(errors))
    print(f'文件清单核对通过，共 {len(paths)} 个文件。')


def fetch(port, path, status=200):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
    try:
        conn.request('GET', '/' + path, headers={'Accept-Encoding': 'identity'})
        response = conn.getresponse()
        if response.status != status:
            raise ValueError(f'/{path} 返回 HTTP {response.status}')
        return response.read()
    finally:
        conn.close()


def check(port):
    errors = []
    if fetch(port, 'posts/missing-release-check/', 404) != (DIST / '404.html').read_bytes():
        errors.append('未找到文章时返回的页面与 404.html 不一致')
    catalog = json.loads((ROOT / 'backend/catalog.json').read_bytes())
    if json.loads(fetch(port, 'api/galaxies')) != catalog:
        errors.append('星系目录与本包 catalog.json 不一致，请核对服务版本及持久卷中的目录记录')
    index = json.loads(fetch(port, 'api/search-index'))
    posts = {p['id']: (g['id'], p) for g in catalog for p in g['planets']}
    if set(index) != set(posts):
        errors.append('搜索索引的文章编号与目录不一致')
    for key, (galaxy, post) in posts.items():
        page = (DIST / 'posts' / key / 'index.html').read_text(encoding='utf-8')
        match = re.search(r'<template data-post-source="' + re.escape(key) + r'">(.*?)</template>', page, re.S)
        if not match:
            raise ValueError(f'{key} 缺少内嵌原文')
        source = html.unescape(match[1])
        detail = json.loads(fetch(port, 'api/planets/' + key))
        for field, expected in dict(post, galaxy=galaxy, body=source).items():
            actual = detail.get(field)
            if field == 'body' and isinstance(actual, str):
                actual = actual.replace('\r\n', '\n')
            if actual != expected:
                errors.append(f'{key} 详情字段 {field} 与发布包不一致')
        if index.get(key, '').replace('\r\n', '\n') != source:
            errors.append(f'{key} 搜索正文与发布包不一致')

    files = 0
    for file in sorted(DIST.rglob('*')):
        if not file.is_file() or file == DIST / '404.html':
            continue
        path = file.relative_to(DIST).as_posix().removesuffix('index.html')
        expected = file.read_bytes()
        if fetch(port, path) != expected:
            errors.append(f'/{path} 与本包文件不一致')
        files += 1
    if errors:
        raise ValueError('\n'.join(errors))
    print(f'核对通过，{len(catalog)} 个星系、{len(posts)} 篇详情及搜索正文、{files} 个公开文件与本包一致。')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=18473, help='本机服务端口')
    parser.add_argument('--files-only', action='store_true', help='只核对解压文件，不连接服务')
    parser.add_argument('--origin', help='预期的正式站点根地址，仅用于核对，不请求公网')
    args = parser.parse_args()
    try:
        verify_files(args.origin)
        if not args.files_only:
            check(args.port)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, http.client.HTTPException) as error:
        sys.exit(f'核对失败，{error}')
