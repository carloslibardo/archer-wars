"""Convert meshgen.build_quad_grid arrays into datamodel CMapMesh elements.

Attribute names, types, dataStateFlags and the CMapMesh parent attribute set
are copied verbatim from Valve's dota_custom_desert_000.vmap meshes (dumped
2026-07-06). Everything here is schema plumbing; geometry logic lives in
meshgen.py where it is unit-tested without datamodel.
"""
import uuid

import datamodel


def _binding(dm):
    b = dm.add_element("subdivisionBinding", "CDmePolygonMeshSubdivisiondataBinding", id=uuid.uuid4())
    b["targetDataType"] = -1
    b["targetStreamIndex"] = -1
    b["streamSourceType"] = 1
    return b


def _stream(dm, name, semantic, standard, flags, data, dtype, with_binding=True):
    s = dm.add_element(f"{name}:0", "CDmePolygonMeshDataStream", id=uuid.uuid4())
    s["standardAttributeName"] = standard
    s["semanticName"] = semantic
    s["semanticIndex"] = 0
    s["vertexBufferLocation"] = 1 if semantic.startswith("VertexPaint") else 0
    s["dataStateFlags"] = flags
    s["subdivisionBinding"] = _binding(dm) if with_binding else None
    s["data"] = datamodel.make_array(data, dtype)
    return s


def _data_array(dm, name, size, streams):
    a = dm.add_element(name, "CDmePolygonMeshDataArray", id=uuid.uuid4())
    a["size"] = size
    a["streams"] = datamodel.make_array(streams, datamodel.Element)
    return a


def emit_mesh(dm, mesh, material, node_id, name="aw_ground",
              tint_color=(255, 255, 255, 255), emissive_boost=1.0):
    """mesh = meshgen.build_quad_grid(...) result. Returns a CMapMesh element.

    tint_color multiplies the material (default white = untouched);
    emissive_boost
    scales the material's self-illumination. Both default to the ground's
    original values so existing callers are unaffected — the water plane raises
    them so it reads as bright water instead of dark riverbed rock.
    """
    nh = mesh["numHalfEdges"]
    nf = mesh["numFaces"]
    ne = nh // 2

    pm = dm.add_element("meshData", "CDmePolygonMesh", id=uuid.uuid4())
    for key in (
        "vertexEdgeIndices", "vertexDataIndices", "edgeVertexIndices",
        "edgeOppositeIndices", "edgeNextIndices", "edgeFaceIndices",
        "edgeDataIndices", "edgeVertexDataIndices", "faceEdgeIndices",
        "faceDataIndices",
    ):
        pm[key] = datamodel.make_array(mesh[key], int)
    pm["materials"] = datamodel.make_array([material], str)

    positions = [datamodel.Vector3(p) for p in mesh["positions"]]
    pm["vertexData"] = _data_array(dm, None, mesh["numVertices"], [
        _stream(dm, "position", "position", "position", 3, positions, datamodel.Vector3),
    ])

    # World-planar texcoords; the compiler re-derives real UVs from faceData
    # texture axes, but the stream must exist with one row per halfedge corner.
    texcoords = [
        datamodel.Vector2([p[0] / 512.0, -p[1] / 512.0])
        for p in (mesh["positions"][v] for v in mesh["edgeVertexIndices"])
    ]
    normals = [datamodel.Vector3(n) for n in mesh["normals"]]
    tangents = [datamodel.Vector4([1.0, 0.0, 0.0, -1.0])] * nh
    tint = [datamodel.Vector4([1.0, 1.0, 1.0, 0.0])] * nh
    blend0 = [datamodel.Vector4([0.0, 0.0, 0.0, 0.0])] * nh
    pm["faceVertexData"] = _data_array(dm, None, nh, [
        _stream(dm, "texcoord", "texcoord", "texcoord", 1, texcoords, datamodel.Vector2),
        _stream(dm, "normal", "normal", "normal", 1, normals, datamodel.Vector3),
        _stream(dm, "tangent", "tangent", "tangent", 1, tangents, datamodel.Vector4),
        _stream(dm, "VertexPaintTintColor", "VertexPaintTintColor", "", 1, tint, datamodel.Vector4),
        _stream(dm, "VertexPaintBlendParams", "VertexPaintBlendParams", "", 1, blend0, datamodel.Vector4),
        _stream(dm, "VertexPaintBlendParams1", "VertexPaintBlendParams1", "", 1, list(blend0), datamodel.Vector4),
    ])

    pm["edgeData"] = _data_array(dm, None, ne, [
        _stream(dm, "flags", "flags", "flags", 3, [0] * ne, int, with_binding=False),
    ])

    pm["faceData"] = _data_array(dm, None, nf, [
        _stream(dm, "textureScale", "textureScale", "textureScale", 0,
                [datamodel.Vector2([0.25, 0.25])] * nf, datamodel.Vector2, with_binding=False),
        _stream(dm, "textureAxisU", "textureAxisU", "textureAxisU", 0,
                [datamodel.Vector4([1.0, 0.0, 0.0, 0.0])] * nf, datamodel.Vector4, with_binding=False),
        _stream(dm, "textureAxisV", "textureAxisV", "textureAxisV", 0,
                [datamodel.Vector4([0.0, -1.0, 0.0, 0.0])] * nf, datamodel.Vector4, with_binding=False),
        _stream(dm, "materialindex", "materialindex", "materialindex", 8,
                [0] * nf, int, with_binding=False),
        _stream(dm, "flags", "flags", "flags", 3, [0] * nf, int, with_binding=False),
        _stream(dm, "lightmapScaleBias", "lightmapScaleBias", "lightmapScaleBias", 1,
                [0] * nf, int, with_binding=False),
    ])

    sd = dm.add_element(None, "CDmePolygonMeshSubdivisionData", id=uuid.uuid4())
    sd["subdivisionLevels"] = datamodel.make_array([0] * nh, int)
    sd["streams"] = datamodel.make_array([
        _stream(dm, "texcoord", "texcoord", "texcoord", 0, [], datamodel.Vector2, with_binding=False),
        _stream(dm, "displacement", "displacement", "displacement", 0, [], datamodel.Vector3, with_binding=False),
        _stream(dm, "VertexPaintTintColor", "VertexPaintTintColor", "", 0, [], datamodel.Vector4, with_binding=False),
        _stream(dm, "VertexPaintBlendParams", "VertexPaintBlendParams", "", 0, [], datamodel.Vector4, with_binding=False),
        _stream(dm, "VertexPaintBlendParams1", "VertexPaintBlendParams1", "", 0, [], datamodel.Vector4, with_binding=False),
    ], datamodel.Element)
    pm["subdivisionData"] = sd

    node = dm.add_element(name, "CMapMesh", id=uuid.uuid4())
    node["nodeID"] = node_id
    node["referenceID"] = datamodel.UInt64(0)
    node["children"] = datamodel.make_array([], datamodel.Element)
    node["variableTargetKeys"] = datamodel.make_array([], str)
    node["variableNames"] = datamodel.make_array([], str)
    node["cubeMapName"] = ""
    node["visexclude"] = False
    node["disablemerging"] = False
    node["renderwithdynamic"] = False
    node["disableHeightDisplacement"] = False
    node["fademindist"] = -1.0
    node["fademaxdist"] = 0.0
    node["bakelighting"] = True
    node["renderToCubemaps"] = True
    node["emissiveLightingEnabled"] = True
    node["emissiveLightingBoost"] = emissive_boost
    node["disableShadows"] = 0
    node["lightingDummy"] = False
    node["smoothingAngle"] = 40.0
    node["tintColor"] = datamodel.Color(list(tint_color))
    node["renderAmt"] = 255
    node["physicsType"] = "default"
    node["physicsGroup"] = ""
    node["physicsInteractsAs"] = ""
    node["physicsInteractsWith"] = ""
    node["physicsInteractsExclude"] = ""
    node["meshData"] = pm
    node["physicsSimplificationOverride"] = False
    node["physicsSimplificationError"] = 0.0
    node["lightGroup"] = ""
    node["precomputelightprobes"] = True
    node["useAsOccluder"] = False
    node["origin"] = datamodel.Vector3([0.0, 0.0, 0.0])
    node["angles"] = datamodel.QAngle([0.0, 0.0, 0.0])
    node["scales"] = datamodel.Vector3([1.0, 1.0, 1.0])
    node["transformLocked"] = False
    node["force_hidden"] = False
    node["editorOnly"] = False
    return node
