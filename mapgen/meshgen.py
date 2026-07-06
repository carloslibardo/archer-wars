"""Quad-grid halfedge mesh builder for Source 2 CDmePolygonMesh terrain.

Pure logic over plain lists — no datamodel import, unit-tests on any machine
(mirrors terrain.py's design). genmap.py converts the returned arrays into
datamodel elements.

Schema + semantics were derived EMPIRICALLY from Valve's
dota_custom_desert_000.vmap prefab (65 meshes, 2026-07-06, see
scratchpad mesh_semantics.py run):
  - edgeOppositeIndices[h] == h ^ 1        (halfedge pairs 2k / 2k+1)
  - edgeVertexIndices[h]   == DESTINATION vertex of halfedge h
  - vertexEdgeIndices[v]   == a halfedge ORIGINATING at v
  - face loops close via edgeNextIndices, all with edgeFaceIndices == f
  - boundary halfedges have face -1 and form closed next-cycles too
  - up-facing faces wind CCW viewed from +z (shoelace area > 0)
  - edgeDataIndices[h] == h // 2; vertexDataIndices / faceDataIndices identity
  - faceVertexData rows are per-HALFEDGE (edgeVertexDataIndices maps to them;
    identity is legal since it is a plain indirection)
"""
import math


def build_quad_grid(nx, ny, cell, origin, height_fn):
    """Build a nx*ny-cell quad grid mesh with per-vertex heights.

    origin = (x0, y0) of the south-west corner vertex. height_fn(x, y) -> z.
    Returns a dict of plain lists matching CDmePolygonMesh attribute names,
    plus 'positions' (list of [x,y,z]) and 'normals' (per-halfedge corner
    normals from central-difference gradients, for the faceVertexData stream).
    """
    vw = nx + 1  # vertices per row
    n_verts = vw * (ny + 1)
    n_faces = nx * ny
    n_h_edges = nx * (ny + 1)          # horizontal full edges
    n_v_edges = vw * ny                # vertical full edges
    n_edges = n_h_edges + n_v_edges
    n_half = 2 * n_edges

    def vid(i, j):
        return j * vw + i

    def eh(i, j):  # horizontal edge (i,j)->(i+1,j); i<nx, j<=ny
        return j * nx + i

    def ev(i, j):  # vertical edge (i,j)->(i,j+1); i<=nx, j<ny
        return n_h_edges + j * vw + i

    positions = []
    for j in range(ny + 1):
        for i in range(vw):
            x = origin[0] + i * cell
            y = origin[1] + j * cell
            positions.append([float(x), float(y), float(height_fn(x, y))])

    # edgeVertexIndices: halfedge 2k = forward (A->B, dest B), 2k+1 = back.
    edge_vertex = [0] * n_half
    for j in range(ny + 1):
        for i in range(nx):
            k = eh(i, j)
            edge_vertex[2 * k] = vid(i + 1, j)
            edge_vertex[2 * k + 1] = vid(i, j)
    for j in range(ny):
        for i in range(vw):
            k = ev(i, j)
            edge_vertex[2 * k] = vid(i, j + 1)
            edge_vertex[2 * k + 1] = vid(i, j)

    edge_opposite = [h ^ 1 for h in range(n_half)]

    # Face loops, CCW from +z: south(east-bound) -> east(north-bound)
    # -> north(west-bound) -> west(south-bound).
    edge_face = [-1] * n_half
    edge_next = [-1] * n_half
    face_edge = [0] * n_faces
    for j in range(ny):
        for i in range(nx):
            f = j * nx + i
            south = 2 * eh(i, j)
            east = 2 * ev(i + 1, j)
            north = 2 * eh(i, j + 1) + 1
            west = 2 * ev(i, j) + 1
            loop = (south, east, north, west)
            for a, b in zip(loop, loop[1:] + loop[:1]):
                edge_next[a] = b
                edge_face[a] = f
            face_edge[f] = south

    # Boundary halfedges (face still -1): next = the boundary halfedge
    # originating at this one's destination. origin(h) == dest(h^1).
    boundary_by_origin = {}
    for h in range(n_half):
        if edge_face[h] == -1:
            boundary_by_origin[edge_vertex[h ^ 1]] = h
    for h in range(n_half):
        if edge_face[h] == -1:
            edge_next[h] = boundary_by_origin[edge_vertex[h]]

    # vertexEdgeIndices: one halfedge originating at each vertex.
    vertex_edge = [-1] * n_verts
    for h in range(n_half):
        o = edge_vertex[h ^ 1]
        if vertex_edge[o] == -1:
            vertex_edge[o] = h

    # Per-corner normals from central-difference height gradients — cheap,
    # correct for a heightfield, lets the compiler shade slopes smoothly.
    def normal_at(v):
        x, y, _ = positions[v]
        hx = (height_fn(x + cell, y) - height_fn(x - cell, y)) / (2 * cell)
        hy = (height_fn(x, y + cell) - height_fn(x, y - cell)) / (2 * cell)
        inv = 1.0 / math.sqrt(hx * hx + hy * hy + 1.0)
        return [-hx * inv, -hy * inv, inv]

    normals = [normal_at(edge_vertex[h]) for h in range(n_half)]

    return {
        "nx": nx,
        "ny": ny,
        "cell": cell,
        "numVertices": n_verts,
        "numFaces": n_faces,
        "numHalfEdges": n_half,
        "positions": positions,
        "normals": normals,
        "vertexEdgeIndices": vertex_edge,
        "vertexDataIndices": list(range(n_verts)),
        "edgeVertexIndices": edge_vertex,
        "edgeOppositeIndices": edge_opposite,
        "edgeNextIndices": edge_next,
        "edgeFaceIndices": edge_face,
        "edgeDataIndices": [h // 2 for h in range(n_half)],
        "edgeVertexDataIndices": list(range(n_half)),
        "faceEdgeIndices": face_edge,
        "faceDataIndices": list(range(n_faces)),
    }
