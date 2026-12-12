"""Build a single-file, offline HTML version of Card Forge.

The app itself has no bundler dependency. This script inlines the CSS and the
small ES-module set (in dependency order) into one classic script so the file
can be opened directly from disk on a phone or desktop.
"""

from __future__ import annotations

import base64
import io
import mimetypes
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'dist')


def read(path: str) -> str:
    return io.open(path, encoding='utf-8').read()


def strip_module_syntax(source: str) -> str:
    source = re.sub(r"^import[\s\S]*?from\s+['\"][^'\"]+['\"];\s*", '', source, flags=re.MULTILINE)
    source = re.sub(r'^export\s+', '', source, flags=re.MULTILINE)
    return source


def data_url_for(path: str) -> str:
    mime = mimetypes.guess_type(path)[0] or 'application/octet-stream'
    if path.endswith('.ttf'):
        mime = 'font/ttf'
    elif path.endswith('.otf'):
        mime = 'font/otf'
    payload = base64.b64encode(io.open(path, 'rb').read()).decode('ascii')
    return f'data:{mime};base64,{payload}'


def main() -> None:
    html = read(os.path.join(ROOT, 'index.html'))
    css = read(os.path.join(ROOT, 'styles.css'))

    js_files = ['js/utils.js', 'js/db.js', 'js/render.js', 'js/app.js']
    parts = []
    for relative in js_files:
        code = strip_module_syntax(read(os.path.join(ROOT, relative)))
        if re.search(r'^\s*(import|export)\s', code, flags=re.MULTILINE):
            raise SystemExit(f'ES module syntax left in {relative}')
        if relative == 'js/db.js':
            code += """

const db = {
  saveCard, getCard, getAllCards, getCardSummaries, deleteCard, countCards,
  saveLibrary, getLibrary, getAllLibraries, deleteLibrary,
  setMeta, getMeta, estimateStorage, requestPersistence,
};
"""
        parts.append(f'/* ===== {relative} ===== */\n{code.strip()}')
    js = '\n\n'.join(parts)

    # Inline template images and fonts for the file:// build.
    asset_paths = []
    for folder, _, filenames in os.walk(os.path.join(ROOT, 'assets')):
        for filename in filenames:
            full = os.path.join(folder, filename)
            relative = './' + os.path.relpath(full, ROOT).replace('\\', '/')
            asset_paths.append((relative, data_url_for(full)))
    for relative, encoded in asset_paths:
        js = js.replace(f"'{relative}'", f"'{encoded}'")
        css = css.replace(f'url("{relative}")', f'url("{encoded}")')
    if './assets/' in js or './assets/' in css:
        raise SystemExit('failed to inline one or more template assets')

    svg_icon = read(os.path.join(ROOT, 'icons', 'icon.svg'))
    svg_b64 = base64.b64encode(svg_icon.encode('utf-8')).decode('ascii')
    png_b64 = base64.b64encode(io.open(os.path.join(ROOT, 'icons', 'apple-touch-icon.png'), 'rb').read()).decode('ascii')

    html = html.replace(
        '<link rel="manifest" href="./manifest.webmanifest">\n  ',
        '',
    )
    html = html.replace(
        '<link rel="icon" href="./icons/icon.svg" type="image/svg+xml">',
        f'<link rel="icon" href="data:image/svg+xml;base64,{svg_b64}" type="image/svg+xml">',
    )
    html = html.replace(
        '<link rel="apple-touch-icon" href="./icons/apple-touch-icon.png">',
        f'<link rel="apple-touch-icon" href="data:image/png;base64,{png_b64}">',
    )
    html = html.replace(
        '<link rel="stylesheet" href="./styles.css">',
        '<style>\n' + css + '\n  </style>',
    )
    html = html.replace(
        '<script type="module" src="./js/app.js"></script>',
        '<script>\n' + js + '\n  </script>',
    )

    if '<script type="module"' in html or 'href="./styles.css"' in html:
        raise SystemExit('failed to inline all assets')
    if '<link rel="manifest"' in html:
        raise SystemExit('manifest link was not removed')

    marker = '<!doctype html>\n<html lang="zh-CN">'
    banner = (
        '<!doctype html>\n<html lang="zh-CN">\n'
        '<!-- 卡牌工坊 · Card Forge：单文件离线版。直接双击即可使用，数据保存在本机浏览器。 -->\n'
    )
    html = html.replace(marker, banner, 1)

    os.makedirs(OUT_DIR, exist_ok=True)
    targets = [
        os.path.join(OUT_DIR, '卡牌工坊.html'),
        os.path.join(OUT_DIR, 'card-forge.html'),
    ]
    for target in targets:
        io.open(target, 'w', encoding='utf-8', newline='\n').write(html)
        print(f'wrote {target} ({len(html.encode("utf-8")) / 1024:.1f} KB)')

    # A tiny manifest is still useful if the single file is hosted elsewhere.
    print('done')


if __name__ == '__main__':
    main()
