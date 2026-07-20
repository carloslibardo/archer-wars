import { describe, expect, it } from "vitest";
import { injectExpose } from "../scripts/inject-modifier-globals";

// Minimal shape of a tstl-compiled modifier file (see
// game/scripts/vscripts/modifiers/*.lua): the class lives in a chunk-local,
// so the injected expose closure must be declared BEFORE that local exists —
// its global write then binds lexically to the chunk environment, which is
// the scope the engine inspects when LinkLuaModifier loads the file on the
// retail macOS client (no debug/getfenv → adapter can only mirror into _G).
const COMPILED = `local ____lualib = require("lualib_bundle")
local __TS__Class = ____lualib.__TS__Class
local ____exports = {}
local ____dota_ts_adapter = require("lib.dota_ts_adapter")
local registerModifier = ____dota_ts_adapter.registerModifier
____exports.modifier_grapple_pull = __TS__Class()
local modifier_grapple_pull = ____exports.modifier_grapple_pull
modifier_grapple_pull.name = "modifier_grapple_pull"
function modifier_grapple_pull.prototype.OnCreated(self, params)
end
____exports.modifier_grapple_pull = modifier_grapple_pull
return ____exports
`;

describe("injectExpose", () => {
    it("declares the expose closure before the class local and calls it before return", () => {
        const out = injectExpose(COMPILED);

        const declAt = out.indexOf("local ____aw_expose");
        const classLocalAt = out.indexOf("local modifier_grapple_pull");
        const callAt = out.lastIndexOf("____aw_expose()");
        const returnAt = out.lastIndexOf("return ____exports");

        expect(declAt).toBeGreaterThan(-1);
        expect(declAt).toBeLessThan(classLocalAt);
        expect(callAt).toBeGreaterThan(declAt);
        expect(callAt).toBeLessThan(returnAt);
        expect(out).toContain(
            'modifier_grapple_pull = rawget(_G, "modifier_grapple_pull") or ____exports.modifier_grapple_pull',
        );
    });

    it("is idempotent", () => {
        const once = injectExpose(COMPILED);
        expect(injectExpose(once)).toBe(once);
    });

    it("exposes every modifier class in a multi-class file", () => {
        const multi = COMPILED.replace(
            "____exports.modifier_grapple_pull = __TS__Class()",
            "____exports.modifier_grapple_pull = __TS__Class()\n____exports.modifier_grapple_stun = __TS__Class()",
        );
        const out = injectExpose(multi);
        expect(out).toContain('modifier_grapple_pull = rawget(_G, "modifier_grapple_pull")');
        expect(out).toContain('modifier_grapple_stun = rawget(_G, "modifier_grapple_stun")');
    });

    it("leaves files without modifier classes untouched", () => {
        const plain = `local ____exports = {}\n____exports.helper = function() end\nreturn ____exports\n`;
        expect(injectExpose(plain)).toBe(plain);
    });
});
