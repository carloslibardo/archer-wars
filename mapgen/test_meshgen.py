"""Invariant tests for meshgen.build_quad_grid — the SAME hypotheses that were
validated against Valve's dota_custom_desert_000 meshes (H1–H7) must hold for
every generated mesh, plus grid-specific counts and height application."""
import math

from meshgen import build_quad_grid


def flat(x, y):
    return 128.0


def ramp(x, y):
    return 128.0 + x * 0.25  # gentle slope along +x


def grid(nx=4, ny=3, cell=256.0, origin=(-512.0, -384.0), fn=flat):
    return build_quad_grid(nx, ny, cell, origin, fn)


def test_counts():
    m = grid()
    assert m["numVertices"] == 5 * 4
    assert m["numFaces"] == 12
    # edges: horizontal 4*4 + vertical 5*3 = 31 -> 62 halfedges
    assert m["numHalfEdges"] == 62
    assert len(m["positions"]) == m["numVertices"]
    assert len(m["edgeVertexIndices"]) == m["numHalfEdges"]
    assert len(m["faceEdgeIndices"]) == m["numFaces"]
    assert len(m["normals"]) == m["numHalfEdges"]


def test_h1_opposite_pairing():
    m = grid()
    assert all(m["edgeOppositeIndices"][h] == h ^ 1 for h in range(m["numHalfEdges"]))


def test_h2_dest_differs_from_origin():
    m = grid()
    evi = m["edgeVertexIndices"]
    assert all(evi[h] != evi[h ^ 1] for h in range(m["numHalfEdges"]))


def test_h3_face_loops_closed_quads():
    m = grid()
    eni, efi = m["edgeNextIndices"], m["edgeFaceIndices"]
    for f, h0 in enumerate(m["faceEdgeIndices"]):
        h, loop = h0, []
        for _ in range(8):
            loop.append(h)
            h = eni[h]
            if h == h0:
                break
        assert h == h0, f"face {f} loop not closed"
        assert len(loop) == 4
        assert all(efi[x] == f for x in loop)


def test_h4_boundary_single_closed_cycle():
    m = grid()
    eni, efi = m["edgeNextIndices"], m["edgeFaceIndices"]
    boundary = [h for h in range(m["numHalfEdges"]) if efi[h] == -1]
    # grid perimeter: 2*(nx+ny) boundary halfedges
    assert len(boundary) == 2 * (4 + 3)
    h0 = boundary[0]
    h, seen = h0, set()
    for _ in range(len(boundary) + 1):
        seen.add(h)
        h = eni[h]
        if h == h0:
            break
    assert h == h0 and seen == set(boundary), "boundary not one closed cycle"


def test_h5_vertex_edge_originates_at_vertex():
    m = grid()
    evi = m["edgeVertexIndices"]
    for v, h in enumerate(m["vertexEdgeIndices"]):
        assert evi[h ^ 1] == v


def test_h6_faces_wind_ccw_from_above():
    m = grid()
    pos, evi, eni = m["positions"], m["edgeVertexIndices"], m["edgeNextIndices"]
    for h0 in m["faceEdgeIndices"]:
        h, pts = h0, []
        for _ in range(4):
            pts.append(pos[evi[h]])
            h = eni[h]
        area2 = sum(
            pts[i][0] * pts[(i + 1) % 4][1] - pts[(i + 1) % 4][0] * pts[i][1]
            for i in range(4)
        )
        assert area2 > 0


def test_h7_data_indices():
    m = grid()
    assert m["edgeDataIndices"] == [h // 2 for h in range(m["numHalfEdges"])]
    assert m["vertexDataIndices"] == list(range(m["numVertices"]))
    assert m["faceDataIndices"] == list(range(m["numFaces"]))
    assert m["edgeVertexDataIndices"] == list(range(m["numHalfEdges"]))


def test_heights_applied():
    m = grid(fn=ramp)
    # south-west corner vertex at origin x=-512: z = 128 - 128 = 0
    assert m["positions"][0][2] == 0.0
    # east edge x=-512+4*256=512: z = 256
    assert m["positions"][4][2] == 256.0


def test_normals_tilt_against_slope():
    m = grid(fn=ramp)
    # slope rises along +x -> normals lean toward -x, z stays dominant
    for n in m["normals"]:
        assert n[0] < 0 and n[2] > 0.9
        assert abs(math.sqrt(n[0] ** 2 + n[1] ** 2 + n[2] ** 2) - 1.0) < 1e-6


def test_flat_normals_are_up():
    m = grid()
    assert all(n == [0.0, 0.0, 1.0] or abs(n[2] - 1.0) < 1e-9 for n in m["normals"])
