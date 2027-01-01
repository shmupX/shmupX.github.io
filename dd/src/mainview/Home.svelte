<script lang="ts">
  // M1's home: every shmupX tool and cloud game opens from here.
  import { games, shelf, tools } from "./lib/catalog";
  import { openPage } from "./lib/dd";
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
    <button class="card" onclick={() => openPage(s.url, "eShop")}>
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
