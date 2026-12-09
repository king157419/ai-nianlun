# -*- coding: utf-8 -*-
"""开发用：把某个截图目录里的每一页拼成总览图，方便一眼看完。
用法: python tools/sheet.py docs/截图/claude-paper [每张图放几页=8]
"""
import os
import sys

from PIL import Image

sys.stdout.reconfigure(encoding="utf-8")

d = sys.argv[1]
per = int(sys.argv[2]) if len(sys.argv) > 2 else 8
files = sorted(f for f in os.listdir(d) if f[:2].isdigit() and f.endswith(".png"))
for n in range(0, len(files), per):
    ims = [Image.open(os.path.join(d, f)) for f in files[n : n + per]]
    h = 1000
    ims = [im.resize((int(im.width * h / im.height), h)) for im in ims]
    cols = (len(ims) + 1) // 2 if len(ims) > 4 else len(ims)
    rows = 2 if len(ims) > 4 else 1
    w = max(im.width for im in ims)
    sheet = Image.new("RGB", (cols * (w + 12), rows * (h + 12)), "#888")
    for i, im in enumerate(ims):
        sheet.paste(im, ((i % cols) * (w + 12), (i // cols) * (h + 12)))
    out = os.path.join(d, "sheet-%s.png" % chr(97 + n // per))
    sheet.save(out)
    print(out)
