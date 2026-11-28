#!/usr/bin/env python3
"""把卡通猫插画拆成可动部件，供 2.5D 骨骼使用。

产出（全部 1024x1536，同原点对齐）：
  base.png   身体底图（头/前爪/尾已挖掉并填补）
  head.png   头（含耳、脸、眼）
  tail.png   尾巴
  pawL.png / pawR.png  前爪
  recompose.png  校验图（部件按原位叠回，应与原图一致）

挖洞用「由粗到细的扩散填补」：先在缩略图上反复 blur+固定已知像素，
再回到原尺寸局部精修。平涂区域填出来几乎看不出接缝。
"""
import pathlib
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = pathlib.Path(__file__).parent
SRC = HERE / "meiduan-cartoon.png"
W, H = 1024, 1536

# 头部不用手描多边形——手描一定会漏掉耳朵尖，导致底图填补色露出来。
# 改成「剪影 alpha ∩ 下颌切线以上」，这样头部图层和底图严丝合缝。
HEAD_CUT_BASE = 706
HEAD_CUT_CURVE = 46   # 两侧上抬的量


def head_cut_y(x):
    t = (x - 512) / 348.0
    return HEAD_CUT_BASE - HEAD_CUT_CURVE * t * t


POLY_TAIL = [
    (700, 1232), (770, 1246), (812, 1288), (826, 1344), (812, 1396),
    (770, 1428), (706, 1440), (648, 1430), (606, 1400), (592, 1356),
    (604, 1312), (640, 1284), (668, 1264),
]
POLY_PAW_L = [(238, 1300), (300, 1272), (368, 1276), (398, 1312),
              (396, 1372), (356, 1408), (292, 1412), (250, 1388), (232, 1344)]
POLY_PAW_R = [(432, 1288), (500, 1272), (556, 1288), (578, 1330),
              (574, 1388), (534, 1416), (472, 1418), (436, 1392), (422, 1338)]


def poly_mask(poly, feather=2.0):
    m = Image.new("L", (W, H), 0)
    ImageDraw.Draw(m).polygon(poly, fill=255)
    return m.filter(ImageFilter.GaussianBlur(feather)) if feather else m


def diffuse_fill(rgb: Image.Image, hole: Image.Image, coarse=8, iters_coarse=40, iters_fine=4):
    """hole 覆盖的区域用周围像素扩散填满，已知像素保持不变。"""
    sw, sh = W // coarse, H // coarse
    small = rgb.resize((sw, sh), Image.BILINEAR)
    small_hole = hole.resize((sw, sh), Image.BILINEAR)

    sp = small.load()
    shp = small_hole.load()
    for _ in range(iters_coarse):
        blurred = small.filter(ImageFilter.GaussianBlur(3))
        bp = blurred.load()
        for y in range(sh):
            for x in range(sw):
                if shp[x, y] > 60:
                    sp[x, y] = bp[x, y]

    coarse_full = small.resize((W, H), Image.BILINEAR)

    # 局部精修：只在洞的包围盒内做
    bbox = hole.point(lambda v: 255 if v > 20 else 0).getbbox()
    if not bbox:
        return rgb
    x0, y0, x1, y1 = bbox
    pad = 24
    x0, y0 = max(0, x0 - pad), max(0, y0 - pad)
    x1, y1 = min(W, x1 + pad), min(H, y1 + pad)

    box = (x0, y0, x1, y1)
    hmask = hole.crop(box)
    cur = rgb.copy()
    cur.paste(coarse_full.crop(box), (x0, y0), hmask)
    for _ in range(iters_fine):
        blurred = cur.filter(ImageFilter.GaussianBlur(4))
        cur.paste(blurred.crop(box), (x0, y0), hmask)
    return cur


def head_mask(alpha, feather=3.0):
    """剪影 ∩ 下颌切线以上，边界羽化后与底图互补。"""
    m = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(m)
    for x in range(W):
        yc = int(head_cut_y(x))
        if yc > 0:
            d.line([(x, 0), (x, yc)], fill=255)
    m = m.filter(ImageFilter.GaussianBlur(feather))
    return ImageChops.multiply(m, alpha)


def main():
    src = Image.open(SRC).convert("RGBA")
    alpha = src.getchannel("A")

    masks = {
        "head": head_mask(alpha),
        "tail": ImageChops.multiply(poly_mask(POLY_TAIL), alpha),
        "pawL": ImageChops.multiply(poly_mask(POLY_PAW_L), alpha),
        "pawR": ImageChops.multiply(poly_mask(POLY_PAW_R), alpha),
    }

    def cut(mask):
        out = src.copy()
        out.putalpha(ImageChops.multiply(alpha, mask))
        return out

    layers = {k: cut(m) for k, m in masks.items()}

    hole = Image.new("L", (W, H), 0)
    for m in masks.values():
        hole = ImageChops.lighter(hole, m)

    filled = diffuse_fill(src.convert("RGB"), hole)
    base = filled.convert("RGBA")
    base.putalpha(alpha)

    # 头顶/耳朵区域的填补色偏白，3D 里一旦露边就很显眼：
    # 这块直接挖成透明（头部件始终盖在上面），只保留下颌附近的颈部填补。
    upper = Image.new("L", (W, H), 0)
    ImageDraw.Draw(upper).rectangle([0, 0, W, 600], fill=255)
    strip = ImageChops.multiply(masks["head"], upper)
    base.putalpha(ImageChops.subtract(base.getchannel("A"), strip))

    for k, v in layers.items():
        v.save(HERE / f"{k}.png")
    base.save(HERE / "base.png")

    comp = base.copy()
    for k in ("tail", "pawL", "pawR", "head"):
        comp.alpha_composite(layers[k])
    comp.save(HERE / "recompose.png")
    print("done")


if __name__ == "__main__":
    main()
