<script lang="ts">
  import Home from "./Home.svelte";
  import Core from "./Core.svelte";
  import PorchPatrol from "./PorchPatrol.svelte";
  import { host } from "./lib/dd";

  const tabs = ["Home", "Core", "Porch Patrol"] as const;
  let tab = $state<(typeof tabs)[number]>("Home");
</script>

<header>
  <strong>DD</strong>
  <span class="mode">{host ? "desktop" : "browser (view only)"}</span>
  <nav>
    {#each tabs as t}
      <button class={{ on: tab === t }} onclick={() => (tab = t)}>{t}</button>
    {/each}
  </nav>
</header>

<main>
  {#if tab === "Home"}
    <Home />
  {:else if tab === "Core"}
    <Core />
  {:else}
    <PorchPatrol />
  {/if}
</main>

<style>
  header {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 12px 20px;
    border-bottom: 1px solid var(--line);
  }
  strong { color: var(--hot); letter-spacing: 0.3em; }
  .mode { color: var(--dim); font-size: 12px; }
  nav { margin-left: auto; display: flex; gap: 8px; }
  main { padding: 8px 20px 40px; }
</style>
