#!/usr/bin/env python3
"""Generate the Archer Wars minimap overview PNG (1024x1024, pure stdlib).

Honest to the MESH-terrain arena: renders the real height profile from
arena.json via mesh_heights.height_at — raised plateau, graded ramp lanes,
blue moat with dry bridges, rim wall. World window matches
resource/overviews/archer_wars.txt: pos_x=-4096, pos_y=4096, scale=8
(8192 world units across 1024 px).

Run: python3 gen_minimap.py ../content/materials/overviews/archer_wars.png
"""
import json
import math
import os
import struct
import sys
import zlib

import mesh_heights

ARENA = json.load(open(os.path.join(os.path.dirname(__file__), "arena.json")))

SIZE = 1024
SCALE = 8.0  # world units per pixel
HALF = 4096.0

def w2px(x): return (x + HALF) / SCALE
def w2py(y): return (HALF - y) / SCALE

px = bytearray(SIZE * SIZE * 3)

def put(ix, iy, r, g, b):
    if 0 <= ix < SIZE and 0 <= iy < SIZE:
        o = (iy * SIZE + ix) * 3
        px[o], px[o + 1], px[o + 2] = int(r), int(g), int(b)

BG = (26, 30, 26)
FIELD = (56, 78, 46)        # z = field (128)
PLATEAU = (96, 118, 72)     # z = plateau top (384) — lighter = higher
RIM = (118, 102, 62)
RIM_TOP = (74, 66, 44)
SHALLOW = (62, 96, 122)
DEEP = (38, 64, 96)
SHOP = (201, 162, 90)
SPAWN = (222, 210, 180)

FIELD_Z = ARENA["field"]["z"]
TOP_Z = ARENA["plateau"]["z"]
WATER_Z = ARENA["moat"]["waterZ"]
BED_Z = ARENA["moat"]["bedZ"]
RIM_IN = ARENA["rim"]["inner"]
RIM_OUT = ARENA["rim"]["outer"]
RIM_Z = ARENA["rim"]["z"]

def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))

cx, cy = SIZE / 2.0, SIZE / 2.0
RIM_WIDTH = RIM_OUT - RIM_IN
# Box-edge keyed (War3-fidelity 2026-07-09, Task 5.5): the rim wall/void now
# renders as a rectangle matching arena["play"], not a ring — mirrors
# arenaManifest.ts boxEdgeInset / mesh_heights.box_edge_inset.
for iy in range(SIZE):
    wy = HALF - (iy + 0.5) * SCALE
    for ix in range(SIZE):
        wx = (ix + 0.5) * SCALE - HALF
        inset = mesh_heights.box_edge_inset(wx, wy, ARENA)
        if inset < -(RIM_WIDTH + 100):
            put(ix, iy, *BG)
            continue
        h = mesh_heights.height_at(wx, wy, ARENA)
        if inset < 0:
            # rim wall: shade upward toward the top
            c = mix(RIM, RIM_TOP, (h - FIELD_Z) / (RIM_Z - FIELD_Z))
        elif h < WATER_Z:
            # under the waterline: deep bed vs wadeable banks
            c = DEEP if h <= BED_Z + 1 else mix(DEEP, SHALLOW, (h - BED_Z) / (WATER_Z - BED_Z))
        else:
            # dry land: shade by elevation (ramps read as graded lanes)
            c = mix(FIELD, PLATEAU, (h - FIELD_Z) / (TOP_Z - FIELD_Z))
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
