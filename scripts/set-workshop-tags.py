#!/usr/bin/env python3
"""Set workshop tags on an item via the Steamworks flat API (ISteamUGC).

Why this exists: a public Dota 2 custom game without the "Custom Game" workshop
tag is INVISIBLE in the in-game Arcade list (web Workshop pages still show it,
which hides the gap). The GUI Asset Publisher sets the tag automatically, but
nothing else does:

  - steamcmd workshop_build_item ignores any "tags" vdf key (block or csv)
  - steamcommunity.com owner controls have no tag UI for app 570
  - IPublishedFileService/Update rejects user access tokens (publisher-key-only)

So the only non-GUI path is ISteamUGC against a logged-in Steam CLIENT:
StartItemUpdate -> SetItemTags -> SubmitItemUpdate. This is a metadata-only
update: content, preview, title, and description are untouched. Tags persist
across later steamcmd republishes, so this is a one-time fix per item.

Usage (macOS, Steam client running and logged in as the item owner):
    python3 scripts/set-workshop-tags.py [item_id] [tag ...]
Defaults: item 3768134773 (Archer Wars), tag "Custom Game".
Verified 2026-08-05: EResult 1, tag live in GetPublishedFileDetails.
"""
import ctypes, os, sys, tempfile, time

ITEM_ID = int(sys.argv[1]) if len(sys.argv) > 1 else 3768134773
TAGS = [t.encode() for t in sys.argv[2:]] or [b"Custom Game"]
APPID = 570

DYLIB = os.path.expanduser(
    "~/Library/Application Support/Steam/steamapps/common/dota 2 beta"
    "/game/bin/osx64/libsteam_api.dylib")

# SteamAPI_Init reads steam_appid.txt from cwd; keep it out of the repo.
os.chdir(tempfile.mkdtemp(prefix="aw-tags-"))
with open("steam_appid.txt", "w") as f:
    f.write(str(APPID))

lib = ctypes.CDLL(DYLIB)

if hasattr(lib, "SteamAPI_InitFlat"):
    lib.SteamAPI_InitFlat.restype = ctypes.c_int
    err = ctypes.create_string_buffer(1024)
    rc = lib.SteamAPI_InitFlat(err)
    if rc != 0:
        sys.exit(f"SteamAPI_InitFlat failed rc={rc}: {err.value!r} "
                 "(is Steam running and logged in as the item owner?)")
else:
    lib.SteamAPI_Init.restype = ctypes.c_bool
    if not lib.SteamAPI_Init():
        sys.exit("SteamAPI_Init failed (is Steam running and logged in?)")


def get_iface(prefix, versions):
    for v in versions:
        name = f"{prefix}_v{v:03d}"
        if hasattr(lib, name):
            fn = getattr(lib, name)
            fn.restype = ctypes.c_void_p
            p = fn()
            if p:
                print("using", name)
                return p
    return None


ugc = get_iface("SteamAPI_SteamUGC", range(25, 13, -1))
utils = get_iface("SteamAPI_SteamUtils", range(12, 7, -1))
if not ugc:
    sys.exit("no SteamUGC accessor exported by this dylib")

lib.SteamAPI_ISteamUGC_StartItemUpdate.restype = ctypes.c_uint64
lib.SteamAPI_ISteamUGC_StartItemUpdate.argtypes = [
    ctypes.c_void_p, ctypes.c_uint32, ctypes.c_uint64]
h = lib.SteamAPI_ISteamUGC_StartItemUpdate(ugc, APPID, ITEM_ID)
if h in (0, 0xFFFFFFFFFFFFFFFF):
    sys.exit("StartItemUpdate returned an invalid handle")


class SteamParamStringArray(ctypes.Structure):
    _fields_ = [("ppStrings", ctypes.POINTER(ctypes.c_char_p)),
                ("nNumStrings", ctypes.c_int32)]


arr = (ctypes.c_char_p * len(TAGS))(*TAGS)
spsa = SteamParamStringArray(ctypes.cast(arr, ctypes.POINTER(ctypes.c_char_p)),
                             len(TAGS))

lib.SteamAPI_ISteamUGC_SetItemTags.restype = ctypes.c_bool
# Newer SDKs take a 4th bAllowAdminTags param; an extra 0 is harmless on 3-arg
# builds (register calling convention just ignores it).
lib.SteamAPI_ISteamUGC_SetItemTags.argtypes = [
    ctypes.c_void_p, ctypes.c_uint64, ctypes.POINTER(SteamParamStringArray),
    ctypes.c_bool]
if not lib.SteamAPI_ISteamUGC_SetItemTags(ugc, h, ctypes.byref(spsa), False):
    sys.exit("SetItemTags returned false")

lib.SteamAPI_ISteamUGC_SubmitItemUpdate.restype = ctypes.c_uint64
lib.SteamAPI_ISteamUGC_SubmitItemUpdate.argtypes = [
    ctypes.c_void_p, ctypes.c_uint64, ctypes.c_char_p]
note = ("set tags: " + ", ".join(t.decode() for t in TAGS)).encode()
call = lib.SteamAPI_ISteamUGC_SubmitItemUpdate(ugc, h, note)

lib.SteamAPI_RunCallbacks.restype = None
result = None
if utils:
    lib.SteamAPI_ISteamUtils_IsAPICallCompleted.restype = ctypes.c_bool
    lib.SteamAPI_ISteamUtils_IsAPICallCompleted.argtypes = [
        ctypes.c_void_p, ctypes.c_uint64, ctypes.POINTER(ctypes.c_bool)]
    lib.SteamAPI_ISteamUtils_GetAPICallResult.restype = ctypes.c_bool
    lib.SteamAPI_ISteamUtils_GetAPICallResult.argtypes = [
        ctypes.c_void_p, ctypes.c_uint64, ctypes.c_void_p, ctypes.c_int,
        ctypes.c_int, ctypes.POINTER(ctypes.c_bool)]
    failed = ctypes.c_bool(False)
    buf = ctypes.create_string_buffer(64)
    for _ in range(240):  # up to 60s
        lib.SteamAPI_RunCallbacks()
        if lib.SteamAPI_ISteamUtils_IsAPICallCompleted(utils, call,
                                                       ctypes.byref(failed)):
            # SubmitItemUpdateResult_t = 3404; struct begins with EResult int32
            lib.SteamAPI_ISteamUtils_GetAPICallResult(
                utils, call, buf, 64, 3404, ctypes.byref(failed))
            result = ctypes.cast(buf, ctypes.POINTER(ctypes.c_int32)).contents.value
            break
        time.sleep(0.25)
else:
    for _ in range(120):
        lib.SteamAPI_RunCallbacks()
        time.sleep(0.25)

lib.SteamAPI_Shutdown()
print(f"item {ITEM_ID} tags {[t.decode() for t in TAGS]} -> EResult {result} "
      "(1 = OK). Verify: ISteamRemoteStorage/GetPublishedFileDetails")
if result != 1:
    sys.exit(2)
