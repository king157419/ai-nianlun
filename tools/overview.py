# -*- coding: utf-8 -*-
"""开发用：把几个截图目录里的某一张拼成一张总览（一行一个语言或底色，一列一种风格），方便一眼比较。
用法: D:/conda/miniconda3/python.exe tools/overview.py <输出.png> <每行几张> <图1.png> <图2.png> ...
"""
import sys

from PIL import Image, ImageDraw

sys.stdout.reconfigure(encoding="utf-8")
out, per, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = [Image.open(f) for f in files]
w = max(i.size[0] for i in ims)
h = max(i.size[1] for i in ims)
rows = (len(ims) + per - 1) // per
sheet = Image.new("RGB", (per * (w + 16) + 16, rows * (h + 16) + 16), "#6b6b6b")
for k, im in enumerate(ims):
    sheet.paste(im, (16 + (k % per) * (w + 16), 16 + (k // per) * (h + 16)))
sheet.save(out)
print(out, sheet.size)
