"""Ikona, klatki animacji i grafiki instalatora (python3 tools/art.py)."""
import io, math, os
import cairocffi as cairo
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'desktop')
def rgb(h): return tuple(int(h[i:i+2], 16) / 255 for i in (0, 2, 4))

def rounded(c, x, y, w, h, r):
    c.new_sub_path()
    for cx, cy, a in ((x+w-r, y+r, -90), (x+w-r, y+h-r, 0), (x+r, y+h-r, 90), (x+r, y+r, 180)):
        c.arc(cx, cy, r, math.radians(a), math.radians(a + 90))
    c.close_path()

def icon(c, shift=0.0):
    """Tarcza dysku podzielona na partycje; shift przesuwa granicę między dwiema z nich."""
    rounded(c, 40, 52, 432, 426, 46); c.set_source_rgb(*rgb('172026')); c.fill()
    g = cairo.LinearGradient(0, 40, 0, 464); g.add_color_stop_rgb(0, *rgb('546570')); g.add_color_stop_rgb(1, *rgb('222c33'))
    rounded(c, 40, 40, 432, 424, 46); c.set_source(g); c.fill()
    edge = 205 + shift
    for a0, a1, col, out in ((-90, edge - 90, '1e88e5', 0), (edge - 90, 232, '00bfa5', 0), (232, 270, 'ff9d2e', 16)):
        mid = math.radians((a0 + a1) / 2); dx, dy = math.cos(mid) * out, math.sin(mid) * out
        c.move_to(256 + dx, 252 + dy); c.arc(256 + dx, 252 + dy, 164, math.radians(a0), math.radians(a1)); c.close_path()
        c.set_source_rgb(*rgb(col)); c.fill_preserve(); c.set_source_rgb(*rgb('e8eef1')); c.set_line_width(9); c.set_line_join(cairo.LINE_JOIN_ROUND); c.stroke()
    c.arc(256, 252, 46, 0, 2 * math.pi); c.set_source_rgb(*rgb('e8eef1')); c.fill()
    c.arc(256, 252, 15, 0, 2 * math.pi); c.set_source_rgb(*rgb('222c33')); c.fill()
    for x, y in ((72, 72), (440, 72), (72, 432), (440, 432)):
        c.arc(x, y, 10, 0, 2 * math.pi); c.set_source_rgb(*rgb('718792')); c.fill()

def render(w, h, draw):
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, w, h); draw(cairo.Context(s))
    b = io.BytesIO(); s.write_to_png(b); return Image.open(b).convert('RGBA')

def icon_img(size, shift=0.0):
    def d(c): c.scale(size / 512, size / 512); icon(c, shift)
    return render(size, size, d)

def text(c, s, y, size, w, bold=False):
    c.select_font_face('DejaVu Sans', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD if bold else cairo.FONT_WEIGHT_NORMAL)
    c.set_font_size(size); c.set_source_rgb(1, 1, 1); c.move_to((w - c.text_extents(s)[2]) / 2, y); c.show_text(s)

def welcome(shift):
    def d(c):
        g = cairo.LinearGradient(0, 0, 0, 628); g.add_color_stop_rgb(0, *rgb('1a75e8')); g.add_color_stop_rgb(1, *rgb('08318c'))
        c.set_source(g); c.paint()
        c.save(); c.translate(24, 50); c.scale(280 / 512, 280 / 512); icon(c, shift); c.restore()
        text(c, 'Partition Tools', 402, 33, 328, True); text(c, 'by Paker', 445, 27, 328)
        c.rectangle(124, 480, 80, 2); c.fill()
        text(c, 'Twoje dyski', 530, 22, 328); text(c, 'jak na dłoni', 562, 22, 328)
    return render(328, 628, d).convert('RGB')

os.makedirs(f'{ROOT}/renderer/frames', exist_ok=True)
icon_img(512).save(f'{ROOT}/build/icon.png')
sizes = [256, 128, 64, 48, 32, 24, 16]
big = icon_img(256)
big.save(f'{ROOT}/build/icon.ico', sizes=[(s, s) for s in sizes]); big.save(f'{ROOT}/installer/icon.ico', sizes=[(s, s) for s in sizes])
icon_img(128).save(f'{ROOT}/renderer/frames/f0.png')
for i, sh in enumerate((0, -18, -36, -54), 1): welcome(sh).save(f'{ROOT}/installer/welcome-{i}.bmp')
welcome(0).save(f'{ROOT}/installer/welcome.bmp')
h = Image.new('RGB', (300, 114), 'white'); ic = icon_img(104); h.paste(ic, (186, 5), ic); h.save(f'{ROOT}/installer/header.bmp')
