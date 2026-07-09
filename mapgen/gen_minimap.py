#!/usr/bin/env python3
"""Generate the Archer Wars minimap overview PNG (1024x1024, pure stdlib).

Honest to the MESH-terrain arena: renders the real height profile from
arena.json via mesh_heights.height_at — a flat field box (Phase 3 flatten:
no plateau, no moat/water, no ramps, no mounts) with a graded rim wall.

World window: HALF=4800 world units in every direction from center (9600
world units across 1024 px -> SCALE=9.375 world units/px). Mirrors
resource/overviews/archer_wars.txt (pos_x/pos_y=-4800, scale=9.375).
Raised from the pre-2026-07-09 HALF=4096/SCALE=8.0 window, which cropped the
rim (box edge 4300, rim outer 4500 — both past the old 4096 half-extent) —
now the full box + rim sits inside the canvas with margin to spare (cf.
ARENA.cameraBound = 4800, the same "whole arena stays in frame" number the
in-game camera clamp uses).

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
HALF = 4800.0
SCALE = (2 * HALF) / SIZE  # world units per pixel (9.375)

def w2px(x): return (x + HALF) / SCALE
def w2py(y): return (HALF - y) / SCALE

px = bytearray(SIZE * SIZE * 3)

def put(ix, iy, r, g, b):
    if 0 <= ix < SIZE and 0 <= iy < SIZE:
        o = (iy * SIZE + ix) * 3
        px[o], px[o + 1], px[o + 2] = int(r), int(g), int(b)

BG = (26, 30, 26)
FIELD = (56, 78, 46)        # z = field (128), flat everywhere inside the box
RIM = (118, 102, 62)
RIM_TOP = (74, 66, 44)
SHOP = (201, 162, 90)
SPAWN = (222, 210, 180)

FIELD_Z = ARENA["field"]["z"]
RIM_IN = ARENA["rim"]["inner"]
RIM_OUT = ARENA["rim"]["outer"]
RIM_Z = ARENA["rim"]["z"]

def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))

cx, cy = SIZE / 2.0, SIZE / 2.0
RIM_WIDTH = RIM_OUT - RIM_IN
# Box-edge keyed (War3-fidelity 2026-07-09, Task 5.5): the rim wall/void
# renders as a rectangle matching arena["play"], not a ring — mirrors
# arenaManifest.ts boxEdgeInset / mesh_heights.box_edge_inset. Phase 3
# flatten: everything inside the box is flat field — no plateau/moat shading
# left to compute.
for iy in range(SIZE):
    wy = HALF - (iy + 0.5) * SCALE
    for ix in range(SIZE):
        wx = (ix + 0.5) * SCALE - HALF
        inset = mesh_heights.box_edge_inset(wx, wy, ARENA)
        if inset < -(RIM_WIDTH + 100):
            put(ix, iy, *BG)
            continue
        if inset < 0:
            # rim wall: shade upward toward the top
            h = mesh_heights.height_at(wx, wy, ARENA)
            c = mix(RIM, RIM_TOP, (h - FIELD_Z) / (RIM_Z - FIELD_Z))
        else:
            c = FIELD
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
