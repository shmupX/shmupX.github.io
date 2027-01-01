<script>
  // Every device in one list: the tailnet's from the local Tailscale daemon,
  // and the hand-kept ones that never join it. /widget is the compact view
  // the home-screen shortcut opens.
  const compact = location.pathname === "/widget";
  const REFRESH_MS = 30_000;

  let devices = $state([]);
  let error = $state(null);
  let updatedAt = $state(null);
  let loading = $state(true);
  let now = $state(Date.now());

  const tailnet = $derived(
    devices
      .filter((d) => d.source === "tailscale")
      .sort((a, b) =>
        Number(b.online) - Number(a.online) || a.name.localeCompare(b.name)
      ),
  );
  const manual = $derived(devices.filter((d) => d.source === "manual"));
  const onlineCount = $derived(tailnet.filter((d) => d.online).length);
  const accounts = $derived([
    ...new Set(devices.map((d) => d.account).filter(Boolean)),
  ]);

  async function load() {
    try {
      const res = await fetch("/api/devices", { cache: "no-store" });
      const body = await res.json();
      devices = body.devices;
      error = body.error;
      updatedAt = body.updatedAt;
    } catch (err) {
      error = String(err);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    load();
    const poll = setInterval(load, REFRESH_MS);
    const tick = setInterval(() => (now = Date.now()), 10_000);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  });

  function ago(iso) {
    if (!iso) return "never";
    const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
    if (s < 60) return "just now";
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 48) return `${h} h ago`;
    return `${Math.round(h / 24)} days ago`;
  }

  // Shows "work" or "personal" style labels: the part before @ is enough to
  // tell two accounts apart on a small screen.
  function accountLabel(account) {
    if (!account) return "";
    return accounts.length > 1 ? account : "";
  }
</script>

<main class={{ compact }}>
  <header>
    <h1>My devices</h1>
    {#if !loading}
      <p class="summary">
        {onlineCount} of {tailnet.length} online{#if manual.length}, plus {manual.length} off the tailnet{/if}
      </p>
    {/if}
  </header>

  {#if error}
    <p class="error">Couldn't read Tailscale: {error}</p>
  {/if}

  {#if loading}
    <p class="muted">Loading…</p>
  {:else}
    <ul>
      {#each tailnet as d (d.id)}
        <li>
          <span class={["dot", { on: d.online }]}></span>
          <span class="name">{d.name}{#if d.self}<em> (this server)</em>{/if}</span>
          <span class="meta">
            {d.os}{#if !compact && d.ip} · {d.ip}{/if}
            {#if accountLabel(d.account)}<br /><span class="acct">{d.account}</span>{/if}
          </span>
          <span class="seen">{d.online ? "online" : ago(d.lastSeen)}</span>
        </li>
      {/each}
    </ul>

    {#if manual.length}
      <h2>Not on Tailscale</h2>
      <ul>
        {#each manual as d (d.id)}
          <li>
            <span class="dot off"></span>
            <span class="name">{d.name}</span>
            <span class="meta">
              {d.os}{#if d.note} · {d.note}{/if}
              {#if accountLabel(d.account)}<br /><span class="acct">{d.account}</span>{/if}
            </span>
            <span class="seen">—</span>
          </li>
        {/each}
      </ul>
    {/if}

    {#if updatedAt}
      <p class="muted foot">Checked {ago(updatedAt)} · refreshes every 30 s</p>
    {/if}
  {/if}
</main>

<style>
  main { max-width: 640px; margin: 0 auto; padding: 20px 16px 32px; }
  header { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
  h1 { font-size: 22px; margin: 0; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.08em; color: #8a93a6; margin: 24px 0 8px; }
  .summary { margin: 0; color: #7cf0b0; }
  ul { list-style: none; margin: 16px 0 0; padding: 0; }
  li {
    display: grid;
    grid-template-columns: 14px 1fr auto;
    grid-template-areas: "dot name seen" "dot meta seen";
    column-gap: 12px;
    padding: 12px 14px;
    margin-bottom: 8px;
    background: #151923;
    border-radius: 12px;
  }
  .dot { grid-area: dot; align-self: center; width: 10px; height: 10px; border-radius: 50%; background: #3a4152; }
  .dot.on { background: #7cf0b0; box-shadow: 0 0 8px #7cf0b0aa; }
  .dot.off { background: transparent; border: 2px solid #3a4152; width: 6px; height: 6px; }
  .name { grid-area: name; font-weight: 600; }
  .name em { font-weight: 400; color: #8a93a6; font-style: normal; }
  .meta { grid-area: meta; color: #8a93a6; font-size: 13px; }
  .acct { color: #6b7488; }
  .seen { grid-area: seen; align-self: center; color: #8a93a6; font-size: 13px; }
  .error { color: #ff8a8a; }
  .muted { color: #8a93a6; }
  .foot { font-size: 12px; margin-top: 16px; }
  .compact { padding: 12px 10px; }
  .compact li { padding: 9px 12px; margin-bottom: 6px; }
  .compact h1 { font-size: 18px; }
</style>
