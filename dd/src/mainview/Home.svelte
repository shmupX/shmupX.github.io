<script lang="ts">
  // DD's home: favorites first, then every tool and cloud game, then the eShop
  // web games, which install once and then play with no connection.
  import { onMount } from "svelte";
  import { games, tools, type Entry } from "./lib/catalog";
  import { installable } from "../shared/installable";
  import { host, loadFavorites, openPage, saveFavorites } from "./lib/dd";
  import { startGamepadNav } from "./lib/gamepad.svelte";

  let favorites = $state<string[]>([]);
  let installed = $state<string[]>([]);
  let busy = $state<Record<string, string>>({});
  let error = $state("");

  const all = [...tools, ...games];
  const favEntries = $derived(
    favorites.flatMap((n) => all.filter((e) => e.name === n)),
  );

  onMount(() => {
    loadFavorites().then((f) => (favorites = f));
    refresh();
    return startGamepadNav();
  });

  async function refresh() {
    if (host) installed = (await host.request.listGames({})).installed;
  }

  async function star(name: string) {
    const next = favorites.includes(name)
      ? favorites.filter((n) => n !== name)
      : [...favorites, name];
    favorites = await saveFavorites(next);
  }

  async function act(id: string, what: "install" | "remove" | "play") {
    if (!host) return;
    error = "";
    busy = { ...busy, [id]: what === "install" ? "installing…" : what === "remove" ? "removing…" : "opening…" };
    const r = what === "install"
      ? await host.request.installGame({ id })
      : what === "remove"
      ? await host.request.removeGame({ id })
      : await host.request.playGame({ id });
    if (!r.ok) error = ("error" in r && r.error) || `${what} failed`;
    const { [id]: _, ...rest } = busy;
    busy = rest;
    await refresh();
  }
</script>

{#snippet card(e: Entry)}
  <div class="card">
    <button class="open" onclick={() => openPage(e.url, e.name)}>
      <b>{e.name}</b><small>{e.sub}</small>
    </button>
    <button
      class={{ star: true, on: favorites.includes(e.name) }}
      aria-label={favorites.includes(e.name) ? `Unstar ${e.name}` : `Star ${e.name}`}
      onclick={() => star(e.name)}>★</button>
  </div>
{/snippet}

{#if favEntries.length}
  <h2>FAVORITES</h2>
  <div class="grid">{#each favEntries as e}{@render card(e)}{/each}</div>
{/if}

<h2>TOOLS</h2>
<div class="grid">{#each tools as e}{@render card(e)}{/each}</div>

<h2>GAMES</h2>
<div class="grid">{#each games as e}{@render card(e)}{/each}</div>

<h2>ESHOP · PLAY OFFLINE{host ? "" : " · desktop app only"}</h2>
{#if error}<p class="err">{error}</p>{/if}
<div class="grid">
  {#each installable as g}
    {@const have = installed.includes(g.id)}
    <div class="card col">
      <b>{g.name}</b><small>{g.sub}</small>
      <div class="row">
        {#if busy[g.id]}
          <small>{busy[g.id]}</small>
        {:else if have}
          <button class="on" onclick={() => act(g.id, "play")}>Play</button>
          <button onclick={() => act(g.id, "remove")}>Remove</button>
        {:else}
          <button disabled={!host} onclick={() => act(g.id, "install")}>Install · {g.size}</button>
        {/if}
      </div>
    </div>
  {/each}
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 10px;
  }
  .card {
    position: relative;
    display: flex;
    min-height: 64px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .card.col { flex-direction: column; gap: 4px; padding: 12px; }
  .open {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    text-align: left;
    border: 0;
    background: none;
    padding: 12px 36px 12px 12px;
  }
  .star {
    position: absolute;
    top: 6px;
    right: 6px;
    border: 0;
    background: none;
    color: var(--dim);
    padding: 2px 6px;
  }
  .star.on { color: #ffd84d; }
  .row { display: flex; gap: 6px; margin-top: auto; padding-top: 6px; }
  .row button { font-size: 12px; padding: 4px 10px; white-space: nowrap; }
  small { color: var(--dim); font-size: 11px; }
  .err { color: var(--hot); }
  :global(button:focus-visible) { outline: 2px solid var(--go); outline-offset: 2px; }
</style>
