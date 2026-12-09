# -*- coding: utf-8 -*-
"""开发用：网页版「简约」三个分页各截一张（「详细」画册用 shots.py 一页页拍），检查文字溢出和页面报错。
用法: D:/conda/miniconda3/python.exe tools/style-web.py <服务地址> <输出目录> [哪一本=all] [宽x高=1280x900] [语言 zh|en]
"""
import os
import sys

from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")
base = sys.argv[1].rstrip("/")
out = sys.argv[2]
book = sys.argv[3] if len(sys.argv) > 3 else "all"
size = sys.argv[4] if len(sys.argv) > 4 else "1280x900"
w, h = [int(x) for x in size.split("x")]
lang = sys.argv[5] if len(sys.argv) > 5 else "zh"
os.makedirs(out, exist_ok=True)

CHECK = """() => {
  const root = document.querySelector('.view > :not(.out)');
  if (!root) return ['没有内容'];
  const box = root.getBoundingClientRect();
  const bad = [];
  for (const e of root.querySelectorAll('*')) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const txt = (e.textContent || '').trim().slice(0, 16);
    if (r.right > box.right + 1 || r.left < box.left - 1) bad.push('出界:' + e.tagName + ':' + txt);
    if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX !== 'visible' && e.children.length === 0) bad.push('截断:' + txt);
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('横向滚动条');
  return [...new Set(bad)].slice(0, 6);
}"""

shots = [("minimal", 0), ("minimal", 1), ("minimal", 2)]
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
    report = []
    for style, tab in shots:
        page.goto(base + f"/?lang={lang}#/{book}/{style}")
        page.reload()
        page.wait_for_selector(".view > *")
        page.evaluate("document.fonts.ready")
        if tab:
            page.locator(".ptabs button").nth(tab).click()
        page.wait_for_timeout(1800)
        name = f"{style}-{tab}.png"
        page.screenshot(path=os.path.join(out, name), full_page=True)
        bad = page.evaluate(CHECK)
        if bad:
            report.append(f"{name}: {bad}")
    print("存到", out)
    print("溢出报告:", "空" if not report else "\n".join(report))
    print("页面报错:", errors[:5] if errors else "无")
    b.close()
