#!/usr/bin/env python3
"""Generate the Archer Wars minimap overview PNG (1024x1024, pure stdlib).

Honest to the CURRENT flat map: green arena field, gold shop ring at center
(radius 300 world units), 10 spawn dots on the 3000-unit ring, thin arena rim
at 3600. World window matches resource/overviews/archer_wars.txt:
pos_x=-4096, pos_y=4096, scale=8 (8192 world units across 1024 px).
"""
import math
import struct
import sys
import zlib

SIZE = 1024
SCALE = 8.0  # world units per pixel
HALF = 4096.0

def w2px(x): return (x + HALF) / SCALE
def w2py(y): return (HALF - y) / SCALE

px = bytearray(SIZE * SIZE * 3)

def put(ix, iy, r, g, b):
    if 0 <= ix < SIZE and 0 <= iy < SIZE:
        o = (iy * SIZE + ix) * 3
        px[o], px[o + 1], px[o + 2] = r, g, b

BG = (26, 30, 26)
FIELD = (56, 78, 46)
FIELD_EDGE = (48, 66, 40)
RIM = (118, 102, 62)
SHOP = (201, 162, 90)
SPAWN = (222, 210, 180)

cx, cy = SIZE / 2.0, SIZE / 2.0
for iy in range(SIZE):
    for ix in range(SIZE):
        d = math.hypot(ix - cx, iy - cy) * SCALE  # world units from center
        if d <= 3400:
            c = FIELD if d <= 3000 else FIELD_EDGE
        elif d <= 3600:
            c = RIM
        else:
            c = BG
        put(ix, iy, *c)

def ring(world_r, width_px, color):
    for a in range(0, 3600):
        ang = a * math.pi / 1800.0
        for wof in range(width_px):
            r_px = world_r / SCALE + wof - width_px / 2.0
            ix = int(cx + r_px * math.cos(ang))
            iy = int(cy + r_px * math.sin(ang))
            put(ix, iy, *color)

def disc(wx, wy, world_r, color):
    pcx, pcy = w2px(wx), w2py(wy)
    pr = max(2, int(world_r / SCALE))
    for iy in range(int(pcy) - pr, int(pcy) + pr + 1):
        for ix in range(int(pcx) - pr, int(pcx) + pr + 1):
            if (ix - pcx) ** 2 + (iy - pcy) ** 2 <= pr * pr:
                put(ix, iy, *color)

# Shop: gold ring (zone edge, r=300) + small dot at exact center.
ring(300, 3, SHOP)
disc(0, 0, 60, SHOP)
# 10 spawn slots on the 3000 ring (matches lib/spawnRing.ts: slot 0 due east).
for slot in range(10):
    ang = 2 * math.pi * slot / 10
    disc(3000 * math.cos(ang), 3000 * math.sin(ang), 90, SPAWN)

def write_png(path):
    def chunk(tag, data):
        c = tag + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)
    raw = b"".join(b"\x00" + bytes(px[y * SIZE * 3:(y + 1) * SIZE * 3]) for y in range(SIZE))
    out = b"\x89PNG\r\n\x1a\n"
    out += chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0))
    out += chunk(b"IDAT", zlib.compress(raw, 9))
    out += chunk(b"IEND", b"")
    open(path, "wb").write(out)

write_png(sys.argv[1])
print("wrote", sys.argv[1])
