# -*- coding: utf-8 -*-
"""开发用：把 term-shot.mjs 存下来的格子（*.json）用真实的等宽字体一个字一个字画成 PNG，再拼成总览。
用法: D:/conda/miniconda3/python.exe tools/term-png.py <目录> [字号=16]

和真终端一样：每个格子只按前景色画字形、按背景色铺底，不把方块字符涂成色块。
字体按顺序找：Cascadia Mono → Consolas → Segoe UI Symbol → 微软雅黑（中文）。哪个字体里有这个字就用哪个，
和终端的字体回退一样；字形比格子宽也照样画出去，不裁不缩，好让问题露出来。
格子高 = 字体的上行高 + 下行高（xterm 默认的行高 1.0），所以方块字符上下能不能接上，也和真终端一样。
"""
import json
import os
import sys

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

sys.stdout.reconfigure(encoding="utf-8")
d = os.path.abspath(sys.argv[1])
SIZE = int(sys.argv[2]) if len(sys.argv) > 2 else 16
FONTS = os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts")
CHAIN = [("CascadiaMono.ttf", 0), ("consola.ttf", 0), ("seguisym.ttf", 0), ("msyh.ttc", 0)]
BOLD = {"consola.ttf": "consolab.ttf", "msyh.ttc": "msyhbd.ttc"}


def load(name, index, bold):
    path = os.path.join(FONTS, name)
    if not os.path.exists(path):
        return None
    if bold and name in BOLD and os.path.exists(os.path.join(FONTS, BOLD[name])):
        return ImageFont.truetype(os.path.join(FONTS, BOLD[name]), SIZE, index=index)
    f = ImageFont.truetype(path, SIZE, index=index)
    try:  # Cascadia Mono 是可变字重字体
        f.set_variation_by_axes([700 if bold else 400])
    except Exception:
        pass
    return f


chain = []
for name, index in CHAIN:
    path = os.path.join(FONTS, name)
    if not os.path.exists(path):
        continue
    tt = TTFont(path, fontNumber=index, lazy=True)
    chain.append({"cmap": set(tt.getBestCmap().keys()), "reg": load(name, index, False), "bold": load(name, index, True), "name": name})
if not chain:
    sys.exit("找不到等宽字体")
primary = chain[0]["reg"]
ASC, DESC = primary.getmetrics()
CW = primary.getlength("M")
CH = ASC + DESC
PAD = 12


def font_for(ch, bold):
    cp = ord(ch[0])
    for c in chain:
        if cp in c["cmap"]:
            return c["bold" if bold else "reg"]
    return chain[-1]["reg"]


def rgb(s, default):
    if not s:
        return default
    if s.startswith("#"):
        return tuple(int(s[i : i + 2], 16) for i in (1, 3, 5))
    if s.startswith("rgb("):
        return tuple(int(v) for v in s[4:-1].split(","))
    return default


def mix(a, b, t):
    return tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def render(js):
    cols, rows = js["cols"], js["rows"]
    BG = rgb(js["bg"], (30, 30, 30))
    FG = rgb(js["fg"], (214, 211, 204))
    im = Image.new("RGB", (round(cols * CW) + PAD * 2, rows * CH + PAD * 2), BG)
    dr = ImageDraw.Draw(im)
    for y, line in enumerate(js["grid"]):
        for x, c in enumerate(line):
            if not c or c.get("w") == 0:
                continue
            fg = rgb(c.get("fg"), FG)
            bg = rgb(c.get("bg"), None)
            if c.get("inv"):
                fg, bg = (bg or BG), fg
            if c.get("dim"):
                fg = mix(fg, bg or BG, 0.5)
            x0 = PAD + x * CW
            y0 = PAD + y * CH
            w = c.get("w", 1)
            if bg:
                dr.rectangle([round(x0), y0, round(x0 + w * CW) - 1, y0 + CH - 1], fill=bg)
            ch = c["ch"]
            if ch.strip() == "":
                continue
            f = font_for(ch, c.get("bold"))
            if w == 2:  # 宽字符居中放进两格
                gw = f.getlength(ch)
                dr.text((x0 + (2 * CW - gw) / 2, y0 + ASC), ch, font=f, fill=fg, anchor="ls")
            else:
                dr.text((x0, y0 + ASC), ch, font=f, fill=fg, anchor="ls")
            if c.get("u"):
                dr.line([round(x0), y0 + CH - 2, round(x0 + w * CW), y0 + CH - 2], fill=fg)
    return im


files = sorted(f for f in os.listdir(d) if f.endswith(".json"))
outs = []
for f in files:
    with open(os.path.join(d, f), encoding="utf-8") as fh:
        js = json.load(fh)
    im = render(js)
    p = os.path.join(d, f[:-5] + ".png")
    im.save(p)
    outs.append(p)
print("字体：" + " → ".join(c["name"] for c in chain) + "，格子 %.1f×%d" % (CW, CH))
ims = [Image.open(p) for p in outs]
per = 6
for n in range(0, len(ims), per):
    part = ims[n : n + per]
    w = max(i.size[0] for i in part)
    h = max(i.size[1] for i in part)
    cols = 2 if w > 900 else 3
    rows = (len(part) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * (w + 8), rows * (h + 8)), "#777")
    for i, im in enumerate(part):
        sheet.paste(im, ((i % cols) * (w + 8), (i // cols) * (h + 8)))
    out = os.path.join(d, "sheet-%s.png" % chr(97 + n // per))
    sheet.save(out)
    print(out)
