# mapgen/test_genmap.py — run: python3 mapgen/test_genmap.py
import subprocess, sys, os, math

HERE = os.path.dirname(os.path.abspath(__file__))
SEED = os.path.join(HERE, "seed", "seed.vmap.txt")
if not os.path.exists(SEED):
    SEED = os.path.join(HERE, "seed", "fixture.vmap.txt")
OUT = os.path.join(HERE, "out_test.vmap.txt")

subprocess.check_call([sys.executable, os.path.join(HERE, "genmap.py"),
                       "--seed", SEED, "--out", OUT, "--spawns", "10", "--radius", "3000"])

text = open(OUT, encoding="utf-8").read()
count = text.count("info_player_start_dota")
assert count >= 10, f"expected >=10 spawn entities, found {count}"
print("OK: 10 radial spawns present")
