# -*- coding: utf-8 -*-
"""网页版和分享图用的两份内嵌字体（都是 OFL 授权）：
  web/fonts/mono.woff2  拉丁字母、数字、符号：Cascadia Mono（Windows 11 自带）
  web/fonts/sans.woff2  中文：思源黑体 Noto Sans SC 可变字体，只抽界面和文案里用到的字
  web/fonts/serif.woff2 画册风格（网页默认）：思源宋体 Noto Serif SC 可变字体，中文和拉丁字母都用它，一套到底
界面或文案的字改了以后重跑一次。
用法: D:/conda/miniconda3/python.exe tools/build_font.py
"""
import glob
import os
import string
import sys

sys.stdout.reconfigure(encoding="utf-8")
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS = "C:/Windows/Fonts/"
SYMBOLS = "·×→←↑↓—–…¥%：，。、；？！「」（）《》“”‘’●○■□▁▂▃▄▅▆▇█▀▄─━│"

texts = set(string.printable) | set(SYMBOLS)
files = glob.glob(os.path.join(ROOT, "src", "core", "*.js")) + glob.glob(os.path.join(ROOT, "src", "node", "demo.js")) + glob.glob(os.path.join(ROOT, "web", "*.js")) + glob.glob(os.path.join(ROOT, "web", "*.html"))
for name in files:
    with open(name, encoding="utf-8") as f:
        texts |= set(f.read())
texts |= set("〇一二三四五六七八九十百千万亿年月日天点分秒时次句个家行字条周")
texts = {c for c in texts if c.isprintable() or c == " "}


def build(src, out, chars, features=("kern", "locl", "tnum", "zero")):
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = list(features)
    opts.name_IDs = [1, 2, 4, 6]
    opts.notdef_outline = True
    opts.drop_tables += ["DSIG"]
    font = TTFont(src)
    sub = subset.Subsetter(opts)
    sub.populate(text="".join(sorted(chars)))
    sub.subset(font)
    subset.save_font(font, out, opts)
    cmap = TTFont(out).getBestCmap()
    miss = sorted(c for c in chars if ord(c) not in cmap and not c.isspace())
    print(os.path.basename(out), "字数", len(chars), "文件", round(os.path.getsize(out) / 1024), "KB", "缺:", "".join(miss)[:60] if miss else "无")


os.makedirs(os.path.join(ROOT, "web", "fonts"), exist_ok=True)
latin = {c for c in texts if ord(c) < 0x2E80}
han = {c for c in texts if ord(c) >= 0x2E80} | set(SYMBOLS)
build(FONTS + "CascadiaMono.ttf", os.path.join(ROOT, "web", "fonts", "mono.woff2"), latin)
build(FONTS + "NotoSansSC-VF.ttf", os.path.join(ROOT, "web", "fonts", "sans.woff2"), han)
build(FONTS + "NotoSerifSC-VF.ttf", os.path.join(ROOT, "web", "fonts", "serif.woff2"), texts | set(SYMBOLS), ("kern", "locl", "tnum", "pnum", "lnum", "palt"))
