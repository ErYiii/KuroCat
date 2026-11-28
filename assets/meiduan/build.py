#!/usr/bin/env python3
"""生成美短银虎斑猫的 SVG 素材。

核心是 tapered()：把一条贝塞尔中心线扩成「中间宽、两端收尖」的填充路径，
这样条纹才会像真实虎斑的毛纹，而不是等宽的色条。
"""
import math

# ---------------------------------------------------------------- 几何工具

def bez(p0, p1, p2, p3, t):
    u = 1 - t
    return (
        u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0],
        u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1],
    )


def sample(p0, p1, p2, p3, n=36):
    return [bez(p0, p1, p2, p3, i/(n-1)) for i in range(n)]


def _smoothstep(a, b, x):
    if b == a:
        return 0.0
    u = min(1.0, max(0.0, (x - a) / (b - a)))
    return u * u * (3 - 2 * u)


def tapered(p0, p1, p2, p3, w_mid, taper_in=0.0, taper_out=0.55, n=44):
    """中心线 -> 锥形填充路径。

    taper_in  : 起点（贴轮廓那头）从 0 长到满宽所用的比例
    taper_out : 末端向内收尖所用的比例
    虎斑条纹一般是「外宽内尖」，所以 taper_in 取 0、taper_out 取 0.5 左右。
    """
    pts = sample(p0, p1, p2, p3, n)
    left, right = [], []
    for i, (x, y) in enumerate(pts):
        t = i / (n - 1)
        w = 1.0
        if taper_in > 0:
            w = min(w, _smoothstep(0.0, taper_in, t))
        if taper_out > 0:
            w = min(w, _smoothstep(0.0, taper_out, 1.0 - t))
        w = max(0.0, w) * w_mid

        if i == 0:
            dx, dy = pts[1][0]-x, pts[1][1]-y
        elif i == n-1:
            dx, dy = x-pts[-2][0], y-pts[-2][1]
        else:
            dx, dy = pts[i+1][0]-pts[i-1][0], pts[i+1][1]-pts[i-1][1]
        L = math.hypot(dx, dy) or 1.0
        nx, ny = -dy/L, dx/L
        left.append((x + nx*w/2, y + ny*w/2))
        right.append((x - nx*w/2, y - ny*w/2))

    d = f"M {left[0][0]:.1f} {left[0][1]:.1f} "
    for x, y in left[1:]:
        d += f"L {x:.1f} {y:.1f} "
    for x, y in reversed(right):
        d += f"L {x:.1f} {y:.1f} "
    return d + "Z"


def mirror_x(d_pts, axis=300.0):
    """按垂直中线镜像（默认 x=300，即身体中轴）。"""
    return [(2 * axis - x, y) for x, y in d_pts]


# ---------------------------------------------------------------- 配色

C = {
    "fur_hi":   "#e9eae4",
    "fur_mid":  "#cfd0cb",
    "fur_low":  "#b0b2ad",
    "stripe":   "#3a3c3f",
    "cream":    "#f0efe9",
    "ear_in":   "#dfadab",
    "ear_in2":  "#c99291",
    "nose":     "#c07d84",
    "nose_line":"#95606a",
    "mouth":    "#6d565a",
}

# ---------------------------------------------------------------- 身体条纹

def body_stripes():
    """左侧 4 条，右侧镜像。贴着轮廓处最宽，向内收成尖。"""
    specs = [
        # (p0, p1, p2, p3, 峰宽)
        ((184, 392), (216, 400), (246, 418), (268, 446), 24),
        ((176, 448), (210, 456), (242, 478), (262, 508), 26),
        ((176, 506), (208, 514), (240, 538), (260, 568), 24),
        ((188, 562), (210, 570), (232, 586), (248, 606), 20),
    ]
    out = []
    for p0, p1, p2, p3, w in specs:
        out.append(tapered(p0, p1, p2, p3, w, taper_in=0.0, taper_out=0.68))
        out.append(tapered(*mirror_x([p0, p1, p2, p3]), w, taper_in=0.0, taper_out=0.68))
    return out


def arm_stripes():
    specs = [
        ((244, 526), (256, 530), (266, 530), (278, 526), 14),
        ((356, 526), (344, 530), (334, 530), (322, 526), 14),
    ]
    return [tapered(p0, p1, p2, p3, w, taper_in=0.15, taper_out=0.3) for p0, p1, p2, p3, w in specs]


# ---------------------------------------------------------------- 头部花纹

def forehead():
    """额头 M 纹：几道自眉骨向上收拢的斜纹 + 中央竖纹，构成虎斑的 M。"""
    specs = [
        # 中央竖纹
        ((300, 248), (300, 220), (300, 192), (300, 166), 11),
        # 内侧斜纹（向上收向中央）
        ((276, 242), (281, 214), (287, 192), (292, 172), 9.5),
        ((324, 242), (319, 214), (313, 192), (308, 172), 9.5),
        # 外侧斜纹
        ((250, 236), (256, 208), (264, 188), (271, 172), 8),
        ((350, 236), (344, 208), (336, 188), (329, 172), 8),
    ]
    return [tapered(p0, p1, p2, p3, w, taper_in=0.08, taper_out=0.26)
            for p0, p1, p2, p3, w in specs]


def cheek_stripes():
    specs = [
        ((201, 288), (217, 285), (234, 289), (248, 297), 10),
        ((198, 312), (215, 310), (233, 315), (247, 323), 10),
        ((202, 336), (217, 335), (232, 339), (244, 345), 9),
    ]
    out = []
    for p0, p1, p2, p3, w in specs:
        out.append(tapered(p0, p1, p2, p3, w, taper_in=0.08, taper_out=0.42))
        out.append(tapered(*mirror_x([p0, p1, p2, p3]), w, taper_in=0.08, taper_out=0.42))
    return out


# ---------------------------------------------------------------- 组装

def build():
    stripes_body = "\n      ".join(f'<path d="{d}"/>' for d in body_stripes())
    stripes_arm = "\n      ".join(f'<path d="{d}"/>' for d in arm_stripes())
    stripes_head = "\n      ".join(f'<path d="{d}"/>' for d in forehead())
    stripes_cheek = "\n      ".join(f'<path d="{d}"/>' for d in cheek_stripes())

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 640" width="600" height="640" role="img" aria-label="美短银虎斑猫">
  <defs>
    <linearGradient id="furHead" x1="0.2" y1="0" x2="0.85" y2="1">
      <stop offset="0" stop-color="{C['fur_hi']}"/>
      <stop offset="0.52" stop-color="{C['fur_mid']}"/>
      <stop offset="1" stop-color="{C['fur_low']}"/>
    </linearGradient>
    <linearGradient id="furBody" x1="0.1" y1="0" x2="0.95" y2="0.9">
      <stop offset="0" stop-color="#dcddd8"/>
      <stop offset="0.45" stop-color="#c8c9c4"/>
      <stop offset="1" stop-color="#a6a8a3"/>
    </linearGradient>
    <linearGradient id="furTail" x1="0" y1="0" x2="1" y2="0.4">
      <stop offset="0" stop-color="#c8c9c4"/>
      <stop offset="1" stop-color="#b3b5b0"/>
    </linearGradient>
    <radialGradient id="iris" cx="0.46" cy="0.6" r="0.64">
      <stop offset="0" stop-color="#f7e28a"/>
      <stop offset="0.42" stop-color="#dfbc45"/>
      <stop offset="0.8" stop-color="#b28c25"/>
      <stop offset="1" stop-color="#79590f"/>
    </radialGradient>
    <linearGradient id="earInnerGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#e5b6b3"/>
      <stop offset="1" stop-color="{C['ear_in2']}"/>
    </linearGradient>
    <radialGradient id="chestGlow" cx="0.5" cy="0.4" r="0.62">
      <stop offset="0" stop-color="#efeee8" stop-opacity="0.9"/>
      <stop offset="1" stop-color="#efeee8" stop-opacity="0"/>
    </radialGradient>

    <filter id="b6" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="6"/></filter>
    <filter id="b12" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="12"/></filter>
    <filter id="b2" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation="1.8"/></filter>

    <path id="bodyPath" d="M300 328
      C248 328 214 352 198 396
      C184 436 179 496 187 548
      C193 586 212 606 240 612
      L360 612
      C388 606 407 586 413 548
      C421 496 416 436 402 396
      C386 352 352 328 300 328 Z"/>
    <path id="headPath" d="M300 152
      C352 152 393 170 410 208
      C425 241 431 278 421 305
      C411 332 386 350 352 358
      C335 362 265 362 248 358
      C214 350 189 332 179 305
      C169 278 175 241 190 208
      C207 170 248 152 300 152 Z"/>

    <clipPath id="clipBody"><use href="#bodyPath"/></clipPath>
    <clipPath id="clipHead"><use href="#headPath"/></clipPath>

    <mask id="maskTail">
      <path d="M338 604 C478 612 560 468 514 412" fill="none"
            stroke="#fff" stroke-width="38" stroke-linecap="round"/>
    </mask>
  </defs>

  <ellipse cx="302" cy="618" rx="150" ry="16" fill="#000" opacity="0.10" filter="url(#b12)"/>

  <g mask="url(#maskTail)">
    <path d="M338 604 C478 612 560 468 514 412" fill="none"
          stroke="url(#furTail)" stroke-width="38" stroke-linecap="round"/>
    <path d="M338 604 C478 612 560 468 514 412" fill="none"
          stroke="{C['stripe']}" stroke-width="38" stroke-linecap="butt"
          stroke-dasharray="16 34" stroke-dashoffset="24" opacity="0.9"/>
  </g>

  <ellipse cx="206" cy="600" rx="27" ry="15" fill="#bcbdb9"/>
  <ellipse cx="394" cy="600" rx="27" ry="15" fill="#bcbdb9"/>

  <use href="#bodyPath" fill="url(#furBody)"/>

  <g clip-path="url(#clipBody)">
    <ellipse cx="452" cy="470" rx="120" ry="190" fill="#8b8d89" opacity="0.30" filter="url(#b12)"/>
    <ellipse cx="166" cy="430" rx="90" ry="150" fill="#f4f4f0" opacity="0.32" filter="url(#b12)"/>
    <ellipse cx="300" cy="492" rx="88" ry="122" fill="url(#chestGlow)"/>

    <g fill="{C['stripe']}" filter="url(#b2)" opacity="0.94">
      {stripes_body}
    </g>

    <path d="M300 424 C296 482 296 550 298 614 L304 614 C306 550 306 482 302 424 Z"
          fill="#9a9c97" opacity="0.30" filter="url(#b6)"/>
    <path d="M250 476 C246 524 246 572 250 614 L256 614 C260 572 260 524 256 476 Z"
          fill="#9a9c97" opacity="0.16" filter="url(#b6)"/>
    <path d="M350 476 C354 524 354 572 350 614 L344 614 C340 572 340 524 344 476 Z"
          fill="#9a9c97" opacity="0.16" filter="url(#b6)"/>

    <g fill="{C['stripe']}" filter="url(#b2)" opacity="0.8">
      {stripes_arm}
    </g>
  </g>

  <ellipse cx="268" cy="604" rx="30" ry="15" fill="#e9e7e0"/>
  <ellipse cx="332" cy="604" rx="30" ry="15" fill="#e9e7e0"/>
  <g stroke="#c9c5bc" stroke-width="2.2" stroke-linecap="round" fill="none">
    <path d="M260 598 C260 602 260 606 260 610"/>
    <path d="M276 598 C276 602 276 606 276 610"/>
    <path d="M340 598 C340 602 340 606 340 610"/>
    <path d="M324 598 C324 602 324 606 324 610"/>
  </g>

  <ellipse cx="300" cy="368" rx="78" ry="24" fill="#8d8f8b" opacity="0.30" filter="url(#b12)"/>

  <!-- ===== 头 ===== -->
  <path d="M191 214 C182 180 180 141 187 119 C190 107 202 104 211 112 C230 127 253 148 267 160 Z" fill="#c4c5c0"/>
  <path d="M409 214 C418 180 420 141 413 119 C410 107 398 104 389 112 C370 127 347 148 333 160 Z" fill="#c4c5c0"/>
  <path d="M202 200 C197 172 196 145 200 130 C202 123 208 122 213 126 C226 138 243 152 253 160 Z" fill="url(#earInnerGrad)"/>
  <path d="M398 200 C403 172 404 145 400 130 C398 123 392 122 387 126 C374 138 357 152 347 160 Z" fill="url(#earInnerGrad)"/>
  <g stroke="#f5f3ef" stroke-width="2" stroke-linecap="round" fill="none" opacity="0.7">
    <path d="M208 190 L212 154"/><path d="M216 194 L222 161"/><path d="M224 198 L230 169"/>
    <path d="M392 190 L388 154"/><path d="M384 194 L378 161"/><path d="M376 198 L370 169"/>
  </g>

  <use href="#headPath" fill="url(#furHead)"/>

  <g clip-path="url(#clipHead)">
    <ellipse cx="406" cy="288" rx="84" ry="94" fill="#9a9c98" opacity="0.24" filter="url(#b12)"/>
    <ellipse cx="198" cy="234" rx="60" ry="76" fill="#f5f5f1" opacity="0.30" filter="url(#b12)"/>

    <g fill="{C['stripe']}" filter="url(#b2)" opacity="0.93">
      {stripes_head}
    </g>

    <!-- 口鼻：两块胡须垫 + 下巴 -->
    <ellipse cx="300" cy="330" rx="66" ry="34" fill="#a8aaa5" opacity="0.28" filter="url(#b6)"/>
    <ellipse cx="272" cy="322" rx="34" ry="25" fill="{C['cream']}" opacity="0.92" filter="url(#b6)"/>
    <ellipse cx="328" cy="322" rx="34" ry="25" fill="{C['cream']}" opacity="0.92" filter="url(#b6)"/>
    <ellipse cx="300" cy="346" rx="26" ry="13" fill="{C['cream']}" opacity="0.85" filter="url(#b6)"/>

    <g fill="{C['stripe']}" filter="url(#b2)" opacity="0.85">
      {stripes_cheek}
    </g>
  </g>

  <ellipse cx="250" cy="260" rx="40" ry="35" fill="#a4a6a1" opacity="0.26" filter="url(#b6)"/>
  <ellipse cx="350" cy="260" rx="40" ry="35" fill="#a4a6a1" opacity="0.26" filter="url(#b6)"/>
  <ellipse cx="250" cy="263" rx="31" ry="27" fill="#eceae3" opacity="0.55" filter="url(#b6)"/>
  <ellipse cx="350" cy="263" rx="31" ry="27" fill="#eceae3" opacity="0.55" filter="url(#b6)"/>

  <g>
    <ellipse cx="250" cy="262" rx="25" ry="22" fill="url(#iris)"/>
    <ellipse cx="350" cy="262" rx="25" ry="22" fill="url(#iris)"/>
    <ellipse cx="250" cy="262" rx="25" ry="22" fill="none" stroke="#313336" stroke-width="2.4"/>
    <ellipse cx="350" cy="262" rx="25" ry="22" fill="none" stroke="#313336" stroke-width="2.4"/>
    <ellipse cx="250" cy="263" rx="6.6" ry="14" fill="#101114"/>
    <ellipse cx="350" cy="263" rx="6.6" ry="14" fill="#101114"/>
    <circle cx="241" cy="254" r="5.2" fill="#fff" opacity="0.96"/>
    <circle cx="341" cy="254" r="5.2" fill="#fff" opacity="0.96"/>
    <circle cx="257" cy="272" r="2.2" fill="#fff" opacity="0.5"/>
    <circle cx="357" cy="272" r="2.2" fill="#fff" opacity="0.5"/>
    <path d="M228 256 C236 243 264 243 272 256" fill="none" stroke="#2b2d30" stroke-width="4.6" stroke-linecap="round"/>
    <path d="M328 256 C336 243 364 243 372 256" fill="none" stroke="#2b2d30" stroke-width="4.6" stroke-linecap="round"/>
  </g>

  <path d="M300 295 C306 295 310 299 309 303 C308 308 304 311 300 311 C296 311 292 308 291 303 C290 299 294 295 300 295 Z"
        fill="{C['nose']}" stroke="{C['nose_line']}" stroke-width="1.2"/>
  <path d="M294 301 C297 299 303 299 306 301" fill="none" stroke="#ab7078" stroke-width="1.3" stroke-linecap="round"/>

  <g stroke="{C['mouth']}" stroke-width="2.6" stroke-linecap="round" fill="none">
    <path d="M300 313 L300 320"/>
    <path d="M300 320 C296 328 288 328 284 321"/>
    <path d="M300 320 C304 328 312 328 316 321"/>
  </g>

  <g stroke-linecap="round" fill="none">
    <g stroke="#ffffff" stroke-width="3" opacity="0.9">
      <path d="M266 316 C224 303 178 294 154 298"/>
      <path d="M266 326 C222 322 176 322 150 330"/>
      <path d="M268 336 C226 342 184 352 162 364"/>
      <path d="M334 316 C376 303 422 294 446 298"/>
      <path d="M334 326 C378 322 424 322 450 330"/>
      <path d="M332 336 C374 342 416 352 438 364"/>
    </g>
    <g stroke="#9a9b97" stroke-width="0.9" opacity="0.5">
      <path d="M266 316 C224 303 178 294 154 298"/>
      <path d="M266 326 C222 322 176 322 150 330"/>
      <path d="M268 336 C226 342 184 352 162 364"/>
      <path d="M334 316 C376 303 422 294 446 298"/>
      <path d="M334 326 C378 322 424 322 450 330"/>
      <path d="M332 336 C374 342 416 352 438 364"/>
    </g>
  </g>

  <g stroke="#f5f3ef" stroke-width="2.2" stroke-linecap="round" fill="none" opacity="0.8">
    <path d="M228 218 L210 206"/><path d="M236 212 L224 198"/>
    <path d="M372 218 L390 206"/><path d="M364 212 L376 198"/>
  </g>
</svg>
'''
    return svg


if __name__ == "__main__":
    import pathlib
    out = pathlib.Path(__file__).with_name("meiduan-cat.svg")
    out.write_text(build(), encoding="utf-8")
    print("wrote", out)
