// The editor's LOADOUT (playerData.loadouts / playerData.startLoadout) as the
// vendored game.bundle.js reads it: authoredDezaKit turns it into the kit the
// weapon code flies, dezaKit prefers a cart's own settings over it and lets
// ?dezaWeapons=0 turn it off, and a web game without one keeps the crossover
// kit's rules.

import { assert, assertEquals, assertStrictEquals } from "@std/assert";

const BUNDLE = "static/games/2028-ai/game.bundle.js";

const js = (
  await Deno.readTextFile(new URL(`../${BUNDLE}`, import.meta.url))
).replaceAll("\r\n", "\n");

function functionSource(name: string): string {
  const start = js.indexOf(`\n  function ${name}(`);
  assert(start >= 0, `no ${name} in ${BUNDLE}`);
  const end = js.indexOf("\n  }\n", start);
  assert(end > start, `${name} does not close`);
  return js.slice(start, end + 4);
}

function constant(name: string): string {
  const m = js.match(new RegExp(`\\n {2}var ${name} = [\\s\\S]*?;\\n`));
  assert(m, `no ${name} in ${BUNDLE}`);
  return m[0];
}

type Kit = {
  ships: unknown[];
  loadouts: Record<string, unknown>[];
  startLoadout: number[];
};
type Rig = {
  dezaKit(scene: unknown): Kit | null;
  dezaWebKit(scene: unknown): boolean;
  crossover: Kit;
};

/** dezaKit and its helpers over stubs for the URL and the level's side. */
function rig(
  opts: { side?: string; param?: string | null; mod?: boolean } = {},
): Rig {
  const src = [
    constant("DEZA_CROSSOVER_KIT"),
    constant("DEZA_LOADOUT_CAPS"),
    functionSource("dezaLoadoutField"),
    functionSource("authoredDezaKit"),
    functionSource("dezaKit"),
    functionSource("dezaWebKit"),
    "return { dezaKit, dezaWebKit, crossover: DEZA_CROSSOVER_KIT };",
  ].join("\n");
  const param = opts.param ?? null;
  const readBooleanSearchParam = (_n: string, d: boolean) =>
    param == null || param === "" ? d : !/^(0|false|off|no)$/i.test(param);
  const componentOn = () =>
    param != null && param !== ""
      ? readBooleanSearchParam("", true)
      : !!opts.mod;
  return new Function(
    "levelSide",
    "readBooleanSearchParam",
    "componentOn",
    src,
  )(() => opts.side ?? "web", readBooleanSearchParam, componentOn) as Rig;
}

const scene = (playerData: unknown, meta?: unknown) => ({
  recipe: { playerData, meta },
});

Deno.test("an authored loadout is the kit a web game flies, in OG", () => {
  const r = rig();
  const s = scene({
    loadouts: [
      { main: 1, sub: 5, charge: 1, bomb: 0 },
      { main: 4, sub: 2, charge: 3, bomb: 6, bombVariant: true },
    ],
    startLoadout: 1,
  });
  const kit = r.dezaKit(s)!;
  assert(kit);
  assertEquals(kit.loadouts[1], {
    main: 4,
    sub: 2,
    charge: 3,
    bomb: 6,
    bombVariant: true,
  });
  assertEquals(kit.startLoadout, [1, 1]);
  assertStrictEquals(kit.ships, r.crossover.ships);
  assertStrictEquals(r.dezaKit(s), kit, "kept between ticks");
  assert(r.dezaWebKit(s));
});

Deno.test("out-of-range fields fall to 0, and the start to preset 1", () => {
  const kit = rig().dezaKit(
    scene({
      loadouts: [{ main: 9, sub: -1, charge: "2", bomb: 3.7 }],
      startLoadout: 3,
    }),
  )!;
  assertEquals(kit.loadouts[0], {
    main: 0,
    sub: 0,
    charge: 2,
    bomb: 3,
    bombVariant: false,
  });
  assertEquals(kit.startLoadout, [0, 0]);
});

Deno.test(
  "?dezaWeapons=0 turns an authored loadout off; a cart's own settings win",
  () => {
    const pd = {
      loadouts: [{ main: 2, sub: 0, charge: 0, bomb: 0 }],
      startLoadout: 0,
    };
    assertEquals(rig({ param: "0" }).dezaKit(scene(pd)), null);
    const cart = { loadouts: [{ main: 7 }], startLoadout: [0, 0] };
    assertStrictEquals(
      rig().dezaKit(scene(pd, { dezaemonSettings: cart })),
      cart,
    );
    assertEquals(rig({ side: "deza" }).dezaKit(scene(pd)), null);
  },
);

Deno.test(
  "a web game without a loadout keeps the crossover kit's rules",
  () => {
    assertEquals(rig().dezaKit(scene({})), null);
    const mod = rig({ mod: true });
    assertStrictEquals(mod.dezaKit(scene({})), mod.crossover);
    assert(mod.dezaWebKit(scene({})));
    assertEquals(rig().dezaKit(scene({ loadouts: [] })), null);
  },
);
