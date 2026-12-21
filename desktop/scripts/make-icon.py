"""生成 Prompt Forge 的橙色火焰图标（PNG 256 + 多尺寸 ICO）。只依赖 Pillow / numpy。"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / "assets"
OUT.mkdir(parents=True, exist_ok=True)
S = 1024
SS = S / 40.0


def cubic(p0, p1, p2, p3, n=32):
    out = []
    for i in range(n):
        t = i / n
        u = 1 - t
        out.append((
            (u**3 * p0[0] + 3 * u*u*t * p1[0] + 3 * u*t*t * p2[0] + t**3 * p3[0]),
            (u**3 * p0[1] + 3 * u*u*t * p1[1] + 3 * u*t*t * p2[1] + t**3 * p3[1]),
        ))
    return out


# 与界面内联 SVG 同一团火：从 (21,8.5) 沿贝塞尔曲线回到原点。
white = Image.new("L", (S, S), 0)
d = ImageDraw.Draw(white)
pts = [(21, 8.5)]
pts += cubic((21, 8.5), (21.6, 12.9), (18.6, 14.7), (17.3, 17.6))
pts += cubic((17.3, 17.6), (16.3, 19.8), (17.2, 21.7), (19.3, 22.4))
pts += cubic((19.3, 22.4), (19.0, 20.0), (20.3, 18.7), (21.8, 17.6))
pts += cubic((21.8, 17.6), (25.2, 15.2), (27.0, 13.0), (26.3, 9.3))
pts += cubic((26.3, 9.3), (30.3, 12.2), (33.0, 16.4), (33.0, 21.3))
pts += cubic((33.0, 21.3), (33.0, 27.1), (28.4, 31.5), (22.4, 31.5))
pts += cubic((22.4, 31.5), (16.2, 31.5), (11.4, 27.3), (11.4, 21.2))
pts += cubic((11.4, 21.2), (11.4, 17.0), (13.7, 13.8), (16.9, 11.0))
pts += cubic((16.9, 11.0), (17.1, 9.9), (18.1, 8.4), (21.0, 8.5))
d.polygon([(x * SS, y * SS) for x, y in pts], fill=255)

# 圆角方形底 + 橙红对角渐变。
yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
t = np.clip((xx + yy) / (2 * S), 0, 1)[..., None]
c0 = np.array([255, 139, 76], dtype=np.float32)
c1 = np.array([232, 89, 12], dtype=np.float32)
rgb = (c0 * (1 - t) + c1 * t).astype(np.uint8)
img = Image.fromarray(rgb, "RGB").convert("RGBA")
mask = Image.new("L", (S, S), 0)
md = ImageDraw.Draw(mask)
md.rounded_rectangle((S * 0.05, S * 0.05, S * 0.95, S * 0.95), radius=S * 0.275, fill=255)
img.putalpha(mask)
# 火焰略柔和的白色叠加。
flame = Image.new("RGBA", (S, S), (255, 255, 255, 0))
flame.putalpha(white.point(lambda a: int(a * 0.96)))
img = Image.alpha_composite(img, flame)
img = img.resize((256, 256), Image.Resampling.LANCZOS)
img.save(OUT / "icon.png")
img.save(OUT / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("wrote", OUT / "icon.png", OUT / "icon.ico")
