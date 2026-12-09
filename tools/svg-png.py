# -*- coding: utf-8 -*-
"""开发用：把 SVG 分享图（或任何本地网页）截成 PNG。
用法: D:/conda/miniconda3/python.exe tools/svg-png.py <输入.svg> <输出.png> [缩放=1]
"""
import os
import sys

from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")
src = os.path.abspath(sys.argv[1])
out = os.path.abspath(sys.argv[2])
scale = float(sys.argv[3]) if len(sys.argv) > 3 else 1
with sync_playwright() as p:
    b = None
    for channel in ("chrome", "msedge", None):
        try:
            b = p.chromium.launch(channel=channel) if channel else p.chromium.launch()
            break
        except Exception:
            continue
    page = b.new_page(viewport={"width": 1080, "height": 1350}, device_scale_factor=scale)
    page.goto("file:///" + src.replace("\\", "/"))
    page.wait_for_timeout(400)
    page.screenshot(path=out)
    b.close()
print(out)
