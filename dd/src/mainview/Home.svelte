<script lang="ts">
  // M1's home: every shmupX tool and cloud game opens from here. The eShop
  // shelf is read from shmupX's own static/games.manifest.json at build time.
  import manifest from "../../../static/games.manifest.json";
  import { openPage } from "./lib/dd";

  const tools = [
    { name: "Launcher", sub: "dashboard, eShop, favorites", url: "/launcher" },
    { name: "Level editor", sub: "2028 base game", url: "/editor/?game=2028-ai" },
    { name: "MV Creator", sub: "BPM and word triggers, spriteX", url: "https://mv.codemonkey.games" },
    { name: "Staff roll", sub: "2028 credits", url: "/staffroll" },
    { name: "Genius Avenue", sub: "the street", url: "/genius" },
    { name: "Short links", sub: "link.codemonkey.games", url: "https://link.codemonkey.games" },
  ];
  const games = [
    { name: "2028", sub: "PsyOps.ai", url: "/games/2028-ai" },
    { name: "foo", sub: "RC0 demo level", url: "https://foo.codemonkey.games" },
    { name: "EVIL INVADERS '95", sub: "95-demo", url: "https://95.codemonkey.games" },
    { name: "kyle", sub: "emoji levels", url: "/games/2028-ai?level=kyle" },
    { name: "rando", sub: "beta demo", url: "/games/2028-ai?level=rando" },
  ];
  const shelf = manifest.eshop.map((e) => ({ name: e.name, sub: e.sub ?? "" }));
</script>

<h2>TOOLS</h2>
<div class="grid">
  {#each tools as t}
    <button class="card" onclick={() => openPage(t.url, t.name)}>
      <b>{t.name}</b><small>{t.sub}</small>
    </button>
  {/each}
</div>

<h2>GAMES</h2>
<div class="grid">
  {#each games as g}
    <button class="card" onclick={() => openPage(g.url, g.name)}>
      <b>{g.name}</b><small>{g.sub}</small>
    </button>
  {/each}
</div>

<h2>ESHOP SHELF · {shelf.length} · installs come in M2</h2>
<div class="grid">
  {#each shelf as s}
    <button class="card" onclick={() => openPage("/launcher", "eShop")}>
      <b>{s.name}</b><small>{s.sub}</small>
    </button>
  {/each}
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 10px;
  }
  .card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding: 12px;
    text-align: left;
    min-height: 64px;
  }
  small { color: var(--dim); font-size: 11px; }
</style>
