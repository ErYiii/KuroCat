#!/usr/bin/env python3
"""把生成图里烘焙进去的「棋盘格背景」抠成真透明。

思路：棋盘格是两种浅灰（约 #e6e5e5 / #fcfcfc）交替的方格，
猫的外轮廓有深色描边。所以从四边做洪水填充，只吃「浅且中性」且与边界连通的像素，
猫内部的白口鼻/白爪不会被波及。
"""
import sys
from collections import deque
from PIL import Image, ImageFilter


def key_out(path_in: str, path_out: str,
            lo: int = 220, hi: int = 255, neutral: int = 6,
            erode: bool = True) -> None:
    im = Image.open(path_in).convert("RGB")
    w, h = im.size
    px = im.load()

    def is_bg(x, y):
        r, g, b = px[x, y]
        if max(abs(r - g), abs(g - b), abs(r - b)) > neutral:
            return False
        lum = (r + g + b) / 3
        return lo <= lum <= hi

    seen = bytearray(w * h)
    dq = deque()
    for x in range(w):
        for y in (0, h - 1):
            if not seen[y * w + x] and is_bg(x, y):
                seen[y * w + x] = 1
                dq.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not seen[y * w + x] and is_bg(x, y):
                seen[y * w + x] = 1
                dq.append((x, y))

    while dq:
        x, y = dq.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h:
                i = ny * w + nx
                if not seen[i] and is_bg(nx, ny):
                    seen[i] = 1
                    dq.append((nx, ny))

    alpha = Image.new("L", (w, h), 255)
    ap = alpha.load()
    removed = 0
    for y in range(h):
        row = y * w
        for x in range(w):
            if seen[row + x]:
                ap[x, y] = 0
                removed += 1

    if erode:
        # 削掉 1px 边缘残留的浅色描边，再轻微羽化，避免白边
        alpha = alpha.filter(ImageFilter.MinFilter(3))
        alpha = alpha.filter(ImageFilter.GaussianBlur(0.6))

    out = im.convert("RGBA")
    out.putalpha(alpha)
    out.save(path_out)
    print(f"{path_out}  removed {removed/(w*h)*100:.1f}% of pixels")


if __name__ == "__main__":
    key_out(sys.argv[1], sys.argv[2])
