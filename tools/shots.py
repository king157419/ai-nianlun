# -*- coding: utf-8 -*-
"""开发用：把网页版「详细」（画册）某一本的每一页都截图存下来，并检查文字有没有溢出、出界。
用法: D:/conda/miniconda3/python.exe tools/shots.py <服务地址> <哪一本> [宽x高=1440x900] [输出目录] [语言 zh|en]
例子: D:/conda/miniconda3/python.exe tools/shots.py http://127.0.0.1:4781 all 390x844 docs/截图/all-390 en
"""
import os
import sys

from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")
base = sys.argv[1].rstrip("/")
book = sys.argv[2]
size = sys.argv[3] if len(sys.argv) > 3 else "1440x900"
lang = sys.argv[5] if len(sys.argv) > 5 else "zh"
w, h = [int(x) for x in size.split("x")]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = sys.argv[4] if len(sys.argv) > 4 else os.path.join(root, "docs", "截图", f"{book}-{size}-{lang}")
os.makedirs(out, exist_ok=True)

CHECK = """() => {
  const card = document.querySelector('.card:not(.out)');
  if (!card) return ['没有卡片'];
  const box = card.getBoundingClientRect();
  const bad = [];
  for (const e of card.querySelectorAll('*')) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const txt = (e.textContent || '').trim().slice(0, 16);
    if (r.bottom > box.bottom + 1 || r.right > box.right + 1 || r.left < box.left - 1) bad.push('出界:' + e.tagName + ':' + txt);
    if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX !== 'visible' && e.children.length === 0) bad.push('截断:' + txt);
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('横向滚动条');
  return [...new Set(bad)].slice(0, 6);
}"""

with sync_playwright() as p:
    b = None
    for channel in ("chrome", "msedge", None):
        try:
            b = p.chromium.launch(channel=channel) if channel else p.chromium.launch()
            break
        except Exception:
            continue
    page = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=2)
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base + f"/?lang={lang}#/{book}/detailed")
    page.wait_for_selector(".card")
    page.evaluate("document.fonts.ready")
    n = page.evaluate("+document.querySelector('.album').dataset.total")
    report = []
    for i in range(n):
        page.wait_for_timeout(2600)
        # 揭晓动画（称号一个字一个字出来、片尾字幕往上滚）还在放：等它放完再拍，免得按键只是跳过动画
        was = False
        for _ in range(60):
            if not page.evaluate("!!(document.querySelector('.card:not(.out)') || {})._busy"):
                break
            was = True
            page.wait_for_timeout(250)
        if was:
            page.wait_for_timeout(2200)  # 称号揭晓：判词、证据、图在称号出完后还要慢慢浮出来
        page.screenshot(path=os.path.join(out, f"{i + 1:02d}.png"))
        bad = page.evaluate(CHECK)
        if bad:
            report.append(f"第 {i + 1} 页: {bad}")
        # 称号揭晓：揭晓完再按一下先摊开点亮的别的称号（同一页），拍成 NNb.png，再按才翻页
        if page.evaluate("!!(document.querySelector('.card:not(.out)') || {})._step"):
            page.keyboard.press("ArrowRight")
            page.wait_for_timeout(1400)
            page.screenshot(path=os.path.join(out, f"{i + 1:02d}b.png"))
            bad = page.evaluate(CHECK)
            if bad:
                report.append(f"第 {i + 1} 页（摊开）: {bad}")
        page.keyboard.press("ArrowRight")
    print("共", n, "页，存到", out)
    print("溢出报告:", "空" if not report else "\n".join(report))
    if errors:
        print("页面报错:", errors[:5])
    b.close()
