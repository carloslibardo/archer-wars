// tests/panoramaStyles.test.ts
//
// Guardrail for the R8 playtest bug (2026-07-08): a SINGLE unquoted keyframe
// in one stylesheet zeroed the ENTIRE Panorama HUD. Source 2's Panorama CSS
// parser requires keyframe names to be single-quoted in BOTH the @keyframes
// rule and the animation-name reference:
//
//     @keyframes 'ArrowStreak' { ... }     animation-name: 'ArrowStreak';
//
// An unquoted name is a fatal parse error ("Invalid @keyframe name (missing
// quotes or empty)"). Because every custom panel shares one type="Hud"
// CustomUIElement, that one error aborts the whole layout — native ability
// bar, native tooltips, shop panel, class-select overlay all fail together,
// leaving a bare map. It is invisible outside a headless screenshot, so it is
// pinned here where the whole test suite is one `bun run test` away.
// See docs/decisions/2026-07-08-r8-hud-dead-css-keyframe.md.
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const STYLES_DIR = join(__dirname, "..", "content", "panorama", "styles", "custom_game");

function cssFiles(): string[] {
  return readdirSync(STYLES_DIR).filter((f) => f.endsWith(".css"));
}

/** Strip /* … *\/ block comments so commented-out CSS never trips the scan. */
function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

describe("panorama stylesheet keyframes are quoted (R8 HUD-death guard)", () => {
  for (const file of cssFiles()) {
    it(`${file}: @keyframes names are single-quoted`, () => {
      const css = stripComments(readFileSync(join(STYLES_DIR, file), "utf8"));
      // @keyframes must be followed by a single-quoted name.
      const bad = [...css.matchAll(/@keyframes\s+([^\s{]+)/g)].filter(
        (m) => !/^'[^']+'$/.test(m[1]),
      );
      expect(
        bad.map((m) => m[1]),
        `unquoted @keyframes name(s) in ${file} — Panorama needs @keyframes 'Name'`,
      ).toEqual([]);
    });

    it(`${file}: animation-name references are single-quoted`, () => {
      const css = stripComments(readFileSync(join(STYLES_DIR, file), "utf8"));
      const bad = [...css.matchAll(/animation-name\s*:\s*([^;]+);/g)].filter(
        (m) => !/^'[^']+'$/.test(m[1].trim()),
      );
      expect(
        bad.map((m) => m[1].trim()),
        `unquoted animation-name in ${file} — Panorama needs animation-name: 'Name'`,
      ).toEqual([]);
    });
  }
});
