# Draws the menu bar hourglass icons: a solid, fully rounded silhouette.
# Usage: python3 scripts/draw-hourglass.py assets
#
# The hourglass is two rounded convex pieces (top and bottom bulb) merged with a smooth union,
# so every corner, including the neck, is round. The empty bulb is a rounded-triangle cut-out.
#   hourglass-running: top full of sand, bottom empty
#   hourglass-idle:    top empty, bottom full (the same shape flipped)
# Output is 64x64, black (light) and white (@dark), anti-aliased by supersampling.
import math
import struct
import sys
import zlib

N, SS = 64, 6
CX, CY = 32.0, 32.0

# Geometry, in 64px units, for the top half (the bottom half mirrors it around CY).
BODY_ROUND = 5.0     # corner radius of the silhouette
BODY_TOP = 10.0      # core top edge (+ BODY_ROUND = outer top at y=5)
BODY_HALF = 12.5     # core half-width (+ BODY_ROUND = outer half-width)
SHOULDER = 16.5      # where the straight sides turn into the diagonal
TIP = 32.6           # core tip of each bulb, just past the centre so the bulbs overlap
NECK_BLEND = 4.0     # smooth-union size: rounds the inside corners at the neck

CUT_ROUND = 3.0      # corner radius of the empty-bulb cut-out
CUT_TIP = 40.5       # core tip of the cut-out (bottom bulb)
CUT_BASE = 51.0      # core base of the cut-out
CUT_HALF = 8.6       # core half-width of the cut-out base


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def sd_convex(px, py, pts):
    """Signed distance to a convex polygon (negative inside)."""
    best = float("inf")
    inside = True
    sign = None
    for i in range(len(pts)):
        (ax, ay), (bx, by) = pts[i], pts[(i + 1) % len(pts)]
        best = min(best, seg_dist(px, py, ax, ay, bx, by))
        s = (bx - ax) * (py - ay) - (by - ay) * (px - ax) > 0
        if sign is None:
            sign = s
        elif s != sign:
            inside = False
    return -best if inside else best


def smin(a, b, k):
    h = max(k - abs(a - b), 0.0) / k
    return min(a, b) - h * h * k * 0.25


def mirror(pts):
    return [(x, 2 * CY - y) for x, y in pts]


TOP_BULB = [
    (CX - BODY_HALF, BODY_TOP),
    (CX + BODY_HALF, BODY_TOP),
    (CX + BODY_HALF, SHOULDER),
    (CX, TIP),
    (CX - BODY_HALF, SHOULDER),
]
BOT_BULB = mirror(TOP_BULB)
BOT_CUT = [(CX, CUT_TIP), (CX + CUT_HALF, CUT_BASE), (CX - CUT_HALF, CUT_BASE)]
TOP_CUT = mirror(BOT_CUT)


def shape(x, y, running):
    body = smin(sd_convex(x, y, TOP_BULB) - BODY_ROUND, sd_convex(x, y, BOT_BULB) - BODY_ROUND, NECK_BLEND)
    if body >= 0:
        return False
    cut = sd_convex(x, y, BOT_CUT if running else TOP_CUT) - CUT_ROUND
    return cut >= 0


def render(running, rgb):
    rows = []
    for py in range(N):
        row = bytearray([0])
        for px in range(N):
            hits = sum(
                shape(px + (sx + 0.5) / SS, py + (sy + 0.5) / SS, running) for sy in range(SS) for sx in range(SS)
            )
            row += bytes([*rgb, round(255 * hits / (SS * SS))])
        rows.append(bytes(row))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", N, N, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(b"".join(rows), 9))
        + chunk(b"IEND", b"")
    )


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "assets"
    for running, name in ((True, "hourglass-running"), (False, "hourglass-idle")):
        open(f"{out}/{name}.png", "wb").write(render(running, (0, 0, 0)))
        open(f"{out}/{name}@dark.png", "wb").write(render(running, (255, 255, 255)))
    print("ok")
