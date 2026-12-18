<script>
  // Digi Daniel's 32-bit recap: a tap-through story of animated cards.
  // This component is the card chrome (progress, words, taps); scene.js is the
  // Phaser canvas underneath it, starring the Digi Daniel fighter.
  import { onDestroy, onMount } from "svelte";
  import { STORY } from "./story.js";
  import { startStory, wakeVideos } from "./scene.js";
  import { adById, adHref, FEATURE } from "./ads.js";
  import { sfx, setMuted, unlock } from "./sfx.js";
  import { atlasFrame, goldFrame } from "./lettering.js";

  const start = Math.min(
    STORY.length - 1,
    Math.max(0, Number(new URLSearchParams(location.search).get("card") ?? 0) | 0),
  );

  let host = $state(null);
  let index = $state(start);
  let elapsed = $state(0);
  let paused = $state(false);
  let muted = $state(false);
  let version = $state("");
  let error = $state("");
  let pops = $state([]);
  let row = $state(-1);
  let pct = $state(0);
  let scoreShown = $state(false);
  let count = $state(0);
  let rankShown = $state(false);
  let stamped = $state(false);
  let toast = $state("");
  let hp = $state(100);
  let micOff = $state(false);
  // The house ad the city is showing on this card (scene.js), for the chip.
  let ad = $state(null);
  let featureVideo = $state(null);
  // Frames from 2028's UI atlas, read when the story loads (lettering.js).
  let art = $state({});

  const card = $derived(STORY[index]);
  const progress = $derived(card.ms ? Math.min(1, elapsed / card.ms) : 1);

  let story = null;
  let raf = 0;
  let last = 0;
  let popId = 0;
  let downAt = 0;
  let holdTimer = 0;
  let held = false;

  function onEvent(e) {
    if (e.type === "pop") {
      const id = ++popId;
      pops = [...pops, { id, ...e }];
      setTimeout(() => (pops = pops.filter((p) => p.id !== id)), 1100);
    } else if (e.type === "row") row = e.row;
    else if (e.type === "pct") pct = e.value;
    else if (e.type === "score") scoreShown = true;
    else if (e.type === "count") count = e.value;
    else if (e.type === "rank") rankShown = true;
    else if (e.type === "stamp") stamped = true;
    else if (e.type === "hp") hp = Math.max(0, e.value);
    else if (e.type === "mute") micOff = e.value;
    else if (e.type === "ad") ad = { ...adById(e.id), where: e.where };
  }

  function go(i) {
    if (i < 0 || i >= STORY.length) return;
    index = i;
    elapsed = 0;
    pops = [];
    row = -1;
    pct = 0;
    scoreShown = false;
    count = 0;
    rankShown = false;
    stamped = false;
    hp = 100;
    micOff = false;
    ad = null;
    story?.show(i);
    const url = new URL(location.href);
    if (i) url.searchParams.set("card", String(i));
    else url.searchParams.delete("card");
    history.replaceState(null, "", url);
  }

  const next = () => go(index + 1);
  const prev = () => go(index - 1);

  function setPaused(p) {
    paused = p;
    if (p) story?.pause();
    else story?.resume();
  }

  function frame(t) {
    const dt = last ? t - last : 0;
    last = t;
    if (!paused && version && card.ms) {
      elapsed += dt;
      if (elapsed >= card.ms) next();
    }
    raf = requestAnimationFrame(frame);
  }

  function down(e) {
    if (e.target.closest("button")) return;
    unlock();
    wakeVideos();
    downAt = performance.now();
    held = false;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      held = true;
      setPaused(true);
    }, 260);
  }

  function up(e) {
    if (e.target.closest("button") || !downAt) return;
    clearTimeout(holdTimer);
    downAt = 0;
    if (held) {
      setPaused(false);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX - r.left < r.width / 3) prev();
    else next();
  }

  function cancel() {
    clearTimeout(holdTimer);
    downAt = 0;
    if (held) setPaused(false);
  }

  function key(e) {
    if (e.key === "ArrowRight" || e.key === " ") {
      unlock();
      next();
      e.preventDefault();
    } else if (e.key === "ArrowLeft") prev();
  }

  function toggleMute() {
    unlock();
    muted = !muted;
    setMuted(muted);
  }

  async function share() {
    const data = { title: "Digi Daniel's 32-bit recap", text: "A gaming history lesson. With fists.", url: location.origin + location.pathname };
    try {
      if (navigator.share) await navigator.share(data);
      else {
        await navigator.clipboard.writeText(data.url);
        flash("Link copied");
      }
    } catch {
      /* the share sheet was closed */
    }
  }

  // The ad chip: PLAY or WATCH opens it on codemonkey.games, SHARE hands its
  // link to the share sheet, 2P opens a game with online two-player on.
  function openAd(path) {
    location.href = adHref(ad, path);
  }

  async function shareAd() {
    const data = { title: ad.name, text: `${ad.name}, on shmupX`, url: adHref(ad) };
    try {
      if (navigator.share) await navigator.share(data);
      else {
        await navigator.clipboard.writeText(data.url);
        flash("Link copied");
      }
    } catch {
      /* the share sheet was closed */
    }
  }

  // The feature on the theater screen holds still while the story is held.
  $effect(() => {
    if (!featureVideo) return;
    featureVideo.muted = true;
    if (paused) featureVideo.pause();
    else featureVideo.play().catch(() => {});
  });

  // "93%" -> 93, "<1%" -> 1: how wide a share bar on the Steam ladder is.
  const barWidth = (share) => Math.max(1, parseFloat(share.replace(/[^0-9.]/g, "")) || 0);

  function flash(t) {
    toast = t;
    setTimeout(() => (toast = ""), 1600);
  }

  onMount(() => {
    atlasFrame(STORY[0].startFrame).then((url) => url && (art = { ...art, [STORY[0].startFrame]: url }));
    goldFrame("stageNum2.gif").then((url) => url && (art = { ...art, round2: url }));
    story = startStory(host, {
      onReady: (v) => {
        version = v;
        story.show(index);
      },
      onEvent,
      onError: (m) => (error = m),
    });
    globalThis.digiStory = {
      get card() {
        return index;
      },
      get phaser() {
        return version;
      },
      go,
    };
    raf = requestAnimationFrame(frame);
    addEventListener("keydown", key);
  });

  onDestroy(() => {
    cancelAnimationFrame(raf);
    removeEventListener("keydown", key);
    story?.destroy();
  });
</script>

<div class="stage">
  <div
    class="card bg-{card.bg}"
    role="button"
    tabindex="0"
    aria-label="Story card {index + 1} of {STORY.length}. Tap the right side for the next card, the left side to go back."
    onpointerdown={down}
    onpointerup={up}
    onpointercancel={cancel}
    onpointerleave={cancel}
    oncontextmenu={(e) => e.preventDefault()}
  >
    <div class="canvas" bind:this={host}></div>

    <div class="bars" aria-hidden="true">
      {#each STORY as _, i}
        <span><i style="width: {i < index ? 100 : i === index ? progress * 100 : 0}%"></i></span>
      {/each}
    </div>

    {#if !version && !error}
      <div class="loading">LOADING DIGI DANIEL…</div>
    {/if}
    {#if error}
      <div class="loading">{error}</div>
    {/if}

    {#key index}
      <div class="words">
        {#if card.bubble}
          <div class="bubble" class:left={card.scene === "eras"}>
            {#each card.bubble as line}<span>{line}</span>{/each}
          </div>
        {/if}
        {#if card.tag}<span class="tag">{card.tag}</span>{/if}
        {#if card.sub}<p class="sub">{card.sub}</p>{/if}
        {#if card.startFrame && art[card.startFrame]}
          <img class="start" src={art[card.startFrame]} alt="Tap or click start" />
        {/if}

        {#if card.title}
          <div class="chapter">
            <span class="kicker">{card.kicker}</span>
            <h1>{card.title}</h1>
          </div>
        {/if}
        {#if card.caption}<p class="caption">{card.caption}</p>{/if}

        {#if card.list}
          <ol class="list">
            {#each card.list as [move, count], i}
              <li class:on={row === i} style="--d: {300 + i * 140}ms">
                <b>{i + 1}</b><span class="dots"></span><span class="move">{move}</span><span class="count">{count}</span>
              </li>
            {/each}
          </ol>
        {/if}

        {#if card.eras}
          <div class="calendar">
            <div class="year"><span>{card.year}</span></div>
            {#each card.eras as [month, label, tone], i}
              <div class="era {tone}" style="--d: {400 + i * 260}ms">
                <b>{month}</b><span>{label}</span>
              </div>
            {/each}
          </div>
        {/if}

        {#if card.era}
          {@const [month, label, tone] = card.era}
          <div class="era-head {tone}">
            <b>{month}</b><span>{label}</span>
          </div>
          {#if card.line}<p class="line">{card.line}</p>{/if}
          {#if card.videos}
          <ul class="videos {tone}">
            {#each card.videos as title, i}
              <li class:on={row === i} style="--d: {500 + i * 300}ms">
                <span class="crt" aria-hidden="true"><i>▶</i></span>
                <span class="vt">{title}</span>
              </li>
            {/each}
          </ul>
          {/if}
          {#if card.dossier}
            <div class="dossier">
              <span class="eyes">TOP SECRET · EYES ONLY</span>
              {#each card.dossier as [k, v], i}
                <div class="drow" style="--d: {500 + i * 220}ms">
                  <span>{k}</span>
                  {#if v === "REDACTED"}<i class="bar" aria-label="redacted"></i>{:else}<b>{v}</b>{/if}
                </div>
              {/each}
              {#if stamped}<span class="stamp">DISCLOSED</span>{/if}
            </div>
          {/if}
        {/if}

        {#if card.fan}
          {#if card.kicker}<span class="bonus">{card.kicker}</span>{/if}
          <div class="receipt">
            <div class="arrows" aria-hidden="true">{"▶".repeat(40)}</div>
            <h2>{card.fan.headline}</h2>
            <div class="seal" class:on={rankShown}><span>{rankShown ? card.fan.rank : "?"}</span></div>
            <h3>{card.fan.channel}</h3>
            <div class="barcode" aria-hidden="true"></div>
            <div class="rank">
              <span class="ticks" aria-hidden="true"></span>
              <span>GLOBAL RANK<br /><b class:on={rankShown}>{rankShown ? card.fan.rank : "#---"}</b></span>
              <span class="ticks" aria-hidden="true"></span>
            </div>
            <div class="watched"><span>VIDEOS WATCHED</span><b>{count}</b></div>
            <div class="arrows" aria-hidden="true">{"▶".repeat(40)}</div>
          </div>
        {/if}

        {#if card.ladder}
          {@const pick = row >= 0 ? card.ladder[row] : null}
          {#if pick}
            {#key row}
              <div class="lpanel" style="--tone: {pick[1]}">
                <div class="lmonth"><b>{pick[0]}</b><span>TOP 3 · SHARE OF PLAYTIME</span></div>
                {#each pick[2] as [name, share], i}
                  <div class="lrow" style="--d: {120 + i * 130}ms">
                    <span class="lname">{name}</span>
                    <span class="lbar"><i style="width: {barWidth(share)}%"></i></span>
                    <b>{share}</b>
                  </div>
                {/each}
              </div>
            {/key}
          {:else}
            <div class="lpanel idle"><span>INSERT COIN</span></div>
          {/if}
          <div class="marquees" aria-hidden="true">
            {#each card.ladder as [month, tone], i}
              <span class:on={i <= row} style="left: {((22 + i * 27) / 180) * 100}%; --tone: {tone}">{month}</span>
            {/each}
          </div>
        {/if}

        {#if card.roster}
          <div class="roster">
            {#each card.roster as f, i}
              <div class="pick" class:on={row === i} class:locked={stamped && i === 0} style="--d: {250 + i * 120}ms">
                <span class="slot">{i + 1}</span>
                <b class="share">{f.share}</b>
                <span class="pname">{f.name}</span>
                <span class="pstats">{f.stats}</span>
                {#if row === i}<span class="p1">{stamped ? "P1 ✔" : "P1"}</span>{/if}
              </div>
            {/each}
          </div>
          {#if row >= 0}
            {#key row}<p class="pline">{card.roster[row].line}</p>{/key}
          {/if}
        {/if}

        {#if card.combo}
          {@const c = card.combo}
          <div class="combo" class:on={count > 0}>
            {#key count}<b>{count}</b>{/key}<span>{count === 1 ? "HIT" : "HITS"}</span>
          </div>
          <div class="dates"><span>{c.from}</span><i></i><span>{c.to}</span></div>
          <div class="chips">
            <span class="chips-head">{c.games.length} GAMES IN THE COMBO</span>
            {#each c.games as game, i}<span class="chip" style="--d: {500 + i * 90}ms">{game}</span>{/each}
          </div>
          {#if stamped}<div class="median">STEAM MEDIAN: {c.median} DAYS</div>{/if}
        {/if}

        {#if card.versus}
          {@const v = card.versus}
          <div class="hud">
            <div class="hp mine"><i></i></div>
            <span class="vs">VS</span>
            <div class="hp theirs"><i style="width: {hp}%"></i></div>
            <span class="nm">{v.p1}</span>
            <span></span>
            <span class="nm r">{v.p2}</span>
          </div>
          <div class="tape">
            <span class="tape-head">TALE OF THE TAPE</span>
            {#each v.tape as [label, a, b], i}
              <div class="trow" class:on={row >= i}>
                <b class="a">{a}</b><span>{label}</span><b class="b">{b}</b>
              </div>
            {/each}
            <div class="tstyle"><span>FIGHTING STYLE</span>{v.style}</div>
          </div>
          {#if stamped}<div class="ko">K.O.</div>{/if}
        {/if}

        {#if card.tally}
          <ol class="tally">
            {#each card.tally as [label, value, note], i}
              <li class:on={row >= i}>
                <span class="tl">{label}</span><b class="tv">{value}</b>
                <span class="tn">{note}</span>
              </li>
            {/each}
          </ol>
        {/if}

        <!-- Chapter 5: the Discord year -->
        {#if card.voice}
          <div class="vcount">
            <b>{count}</b>
            <span class="vlabel">{card.voice.label}</span>
            {#if stamped}<span class="vlong">{card.voice.long}</span>
            {:else}<span class="mic" class:off={micOff}>{micOff ? "MUTED" : "● LIVE"}</span>{/if}
          </div>
        {/if}

        {#if card.chat}
          {@const c = card.chat}
          <div class="vcount chat">
            <b>{count}</b>
            <span class="vlabel">MESSAGES SENT</span>
            {#if stamped}<span class="ghost">{c.ghosted}</span>{/if}
          </div>
          {#if stamped}
            <div class="moves">
              <span class="moves-head">{c.emoji} EMOJI USED · FAVE MOVES</span>
              {#each c.faves as [glyph, name], i}
                <div class="move" class:on={row === i} class:done={row > i} style="--d: {i * 90}ms">
                  <span class="mn">{i + 1}</span>
                  <span class="glyph" class:word={glyph.length > 2}>{glyph}</span>
                  <span class="mname">{name}</span>
                </div>
              {/each}
            </div>
          {/if}
        {/if}

        {#if card.servers}
          <div class="stages">
            {#each card.servers as srv, i}
              <div
                class="stagecard"
                class:on={row === i}
                class:locked={stamped && i === 0}
                style="--tone: {srv.tone}; --d: {250 + i * 140}ms"
              >
                <span class="snum">#{i + 1}</span>
                <span class="sname">{srv.name}</span>
                <span class="snote">
                  {srv.note}{#if srv.voice !== undefined && stamped && i === 0}&nbsp;· 🎙 {srv.voice} MIN · 💬 {srv.msgs}{/if}
                </span>
                {#if row === i}<span class="cursor">{stamped && i === 0 ? "LOCKED" : "▶"}</span>{/if}
              </div>
            {/each}
          </div>
          {#if stamped}
            <div class="days">
              <b>{count}</b><span>{card.days.line}</span>
              {#if rankShown}<em>{card.days.rank}</em>{/if}
            </div>
          {/if}
        {/if}

        {#if card.world}
          <div class="board">
            {#each card.world as [label, value], i}
              <div class="brow" class:on={row >= i}>
                <span>{label}</span><b>{value}</b>
              </div>
            {/each}
          </div>
          {#if stamped}
            <div class="verdict">
              <span>{card.verdict[0]}</span>
              <b>{card.verdict[1]}</b>
            </div>
          {/if}
        {/if}

        {#if card.squad}
          {@const sk = card.sidekick}
          <div class="squad">
            {#each card.squad as [name, tone], i}
              <div class="mate" class:on={row >= i} style="--tone: {tone}">
                <span class="badge" aria-hidden="true">{name[0]}</span>
                <span class="mname2">{name}</span>
                <span class="pn">P{i + 2}</span>
              </div>
            {/each}
          </div>
          {#if stamped}
            <div class="sidekick">
              <span class="sk-head">SIDEKICK</span>
              <b class="sk-name">{sk.name}</b>
              <div class="sk-stats">
                <span>💬 {sk.msgs}</span><span>🎙 {count} MIN</span>
              </div>
              {#if rankShown}<p class="sk-line">{sk.line}</p>{/if}
            </div>
          {/if}
        {/if}

        {#if card.unlocks}
          <ol class="unlocks">
            {#each card.unlocks as [name, slot], i}
              <li class:on={row === i} class:got={row >= i}>
                <span class="uslot">{slot}</span><b>{name}</b><span class="ucheck">{row >= i ? "UNLOCKED" : "???"}</span>
              </li>
            {/each}
          </ol>
          {#if row >= 0}
            {#key row}<p class="ufor">FOR: {card.unlocks[row][2]}</p>{/key}
          {/if}
          {#if stamped}<div class="earned">{card.earned}</div>{/if}
        {/if}

        <!-- Chapter 6: the Lime year -->
        {#if card.first}
          {@const f = card.first}
          <div class="cal">
            <span class="cal-rings" aria-hidden="true">{#each [0, 1, 2, 3, 4] as _}<i></i>{/each}</span>
            <span class="cal-month">{f.month}</span>
            <b class="cal-day">{count || 1}</b>
            {#if stamped}
              <svg class="cal-circle" viewBox="0 0 100 60" aria-hidden="true"><ellipse cx="50" cy="31" rx="45" ry="25" /></svg>
              <span class="cal-place">{f.place}</span>
            {/if}
          </div>
        {/if}

        {#if card.area && stamped}
          <div class="place-tag">{card.area}</div>
        {/if}

        {#if card.trips}
          {@const t = card.trips}
          <div class="lstamps">
            {#each Array(t.total) as _, i}
              <div class="lstamp" class:on={count > i} style="--r: {((i * 37) % 30) - 15}deg">
                {#if count > i}
                  <span class="ls-top">{t.stamp}</span><b>{i + 1}</b><span class="ls-year">2026</span>
                {/if}
              </div>
            {/each}
          </div>
          <div class="tripcount" class:on={stamped}><b>{count}</b><span>{t.line}</span></div>
        {/if}

        {#if card.longest}
          <div class="odo">
            <b>{(count / 10).toFixed(1)}</b>
            <span class="odo-unit">MILES</span>
            {#if stamped}<span class="odo-stamp">{card.longest.line}</span>{/if}
          </div>
        {/if}

        {#if card.battery}
          {@const b = card.battery}
          <div class="vcount limecount">
            <b>{count.toLocaleString("en-US")}</b>
            <span class="vlabel">{b.label}</span>
            {#if stamped}<span class="vlong">{b.share}</span>{/if}
          </div>
          {#if rankShown}
            <div class="replay">
              <span class="rp-head">{card.replay.head}</span>
              <div class="rp-stats">
                {#each card.replay.stats as [k, v]}<span><em>{k}</em><b>{v}</b></span>{/each}
              </div>
            </div>
          {/if}
        {/if}

        {#if card.theater}
          <div class="screen-frame">
            <video
              class="screen"
              bind:this={featureVideo}
              src={FEATURE.video}
              poster={FEATURE.poster}
              muted
              autoplay
              loop
              playsinline
              preload="auto"
              aria-label="The C2 Short by Team Sleep, made with the shmupX trailer kit"
            ></video>
          </div>
          <p class="genres">{card.theater.genres}</p>
          {#if stamped}
            <blockquote class="quote">
              <p>“{card.theater.quote}”</p>
              <cite>{card.theater.credit}</cite>
            </blockquote>
          {/if}
        {/if}

        {#if card.scene === "loading"}
          <div class="pct">{pct}%</div>
          {#if scoreShown}<div class="score">{card.score}</div>{/if}
        {/if}

        {#if card.end}
          <div class="end">
            <button class="btn" onclick={() => go(0)}>WATCH AGAIN</button>
            <button class="btn solid" onclick={share}>SHARE</button>
          </div>
        {/if}
      </div>
    {/key}

    {#each pops as p (p.id)}
      {#if p.art}
        {#if art[p.art]}<img class="pop art" src={art[p.art]} alt="" style="left: {p.x * 100}%; top: {p.y * 100}%" />{/if}
      {:else}
        <span class="pop" style="left: {p.x * 100}%; top: {p.y * 100}%; color: {p.color}">{p.text}</span>
      {/if}
    {/each}

    {#if paused}<div class="paused">PAUSED</div>{/if}
    {#if toast}<div class="toast">{toast}</div>{/if}

    <div class="foot">
      {#if ad}
        <div class="adchip" class:mv={ad.kind === "mv"}>
          <span class="where">{ad.where}</span>
          <b class="adname">{ad.name}</b>
          <button class="adbtn" onclick={() => openAd(ad.url)}>{ad.kind === "game" ? "PLAY" : "WATCH"}</button>
          <button class="adbtn" onclick={shareAd}>SHARE</button>
          {#if ad.online}<button class="adbtn" onclick={() => openAd(ad.online)}>2P</button>{/if}
        </div>
      {:else}
        <span class="ver">{version ? `PHASER ${version}` : ""}</span>
      {/if}
      <button class="mute" onclick={toggleMute} aria-label={muted ? "Sound on" : "Sound off"}>{muted ? "🔇" : "🔊"}</button>
    </div>
  </div>
</div>

<style>
  .stage {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    background: #000;
  }
  .card {
    position: relative;
    height: min(100dvh, calc(100vw * 16 / 9));
    aspect-ratio: 9 / 16;
    overflow: hidden;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    touch-action: manipulation;
    cursor: pointer;
    container-type: size;
    font-family: var(--font-mono, monospace);
    outline: none;
  }
  .canvas,
  .canvas :global(canvas) {
    position: absolute;
    inset: 0;
    width: 100% !important;
    height: 100% !important;
    margin: 0 !important;
  }
  .bars {
    position: absolute;
    top: 1.4cqh;
    left: 3cqw;
    right: 3cqw;
    display: flex;
    gap: 1.2cqw;
    z-index: 3;
  }
  .bars span {
    flex: 1;
    height: 0.55cqh;
    min-height: 3px;
    border-radius: 2px;
    background: rgb(255 255 255 / 0.35);
    overflow: hidden;
  }
  .bars i {
    display: block;
    height: 100%;
    background: #fff;
  }
  .words {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .loading {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: #fff;
    font: 700 4cqw var(--font-display, sans-serif);
    letter-spacing: 0.12em;
  }

  /* Speech-bubble titles, like a sticker on the card. */
  .bubble {
    position: absolute;
    top: 4.5cqh;
    left: 50%;
    translate: -50% 0;
    padding: 2.2cqh 9cqw;
    background: #fff;
    border: 0.9cqw solid #111;
    border-radius: 50%;
    box-shadow: 0 0.6cqh 0 rgb(0 0 0 / 0.25);
    display: flex;
    flex-direction: column;
    align-items: center;
    color: #111;
    font: 900 7.4cqw/1.05 var(--font-display, "Arial Black", sans-serif);
    letter-spacing: 0.02em;
    white-space: nowrap;
    animation: pop-in 520ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .bubble.left {
    left: 6cqw;
    translate: 0 0;
  }
  .sub {
    position: absolute;
    top: 22.5cqh;
    left: 8cqw;
    right: 8cqw;
    margin: 0;
    text-align: center;
    color: #10213a;
    font-size: 4.4cqw;
    font-weight: 700;
    animation: rise 600ms 250ms both;
  }
  /* 2028's TAP OR CLICK START line, blinking the way the title screen's does. */
  .start {
    position: absolute;
    top: 31cqh;
    left: 50%;
    width: 84cqw;
    translate: -50% 0;
    image-rendering: pixelated;
    filter: drop-shadow(0 0.6cqw 0 #111);
    animation: rise 400ms 600ms both, blink 1s 1s steps(1) infinite;
  }

  /* Chapter cards */
  .chapter {
    position: absolute;
    top: 6cqh;
    left: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.2cqh;
  }
  .kicker {
    padding: 0.6cqh 3cqw;
    border-radius: 99px;
    background: #111;
    color: #fff;
    font: 700 3.2cqw var(--font-display, sans-serif);
    letter-spacing: 0.16em;
    animation: rise 400ms both;
  }
  .chapter h1 {
    margin: 0;
    color: #fff;
    font: 900 8cqw/1.05 var(--font-display, "Arial Black", sans-serif);
    text-align: center;
    padding: 0 4cqw;
    text-shadow: 0.5cqw 0.5cqw 0 #111, -0.3cqw -0.3cqw 0 #111, 0.3cqw -0.3cqw 0 #111, -0.3cqw 0.3cqw 0 #111;
    animation: slam 600ms 150ms cubic-bezier(0.2, 1.5, 0.4, 1) both;
  }
  .caption {
    position: absolute;
    left: 5cqw;
    right: 5cqw;
    bottom: 7cqh;
    margin: 0;
    padding: 2cqh 4cqw;
    background: #fff;
    border: 0.7cqw solid #111;
    border-radius: 3cqw;
    color: #111;
    font-size: 4.3cqw;
    line-height: 1.3;
    animation: rise 500ms 900ms both;
  }

  /* Top moves */
  .list {
    position: absolute;
    left: 6cqw;
    right: 8cqw;
    top: 54cqh;
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2.2cqh;
  }
  .list li {
    display: flex;
    align-items: center;
    gap: 2cqw;
    color: #10213a;
    font: 800 4.4cqw var(--font-display, sans-serif);
    transition: transform 150ms, color 150ms;
    transform-origin: left center;
    animation: rise 400ms var(--d) both;
  }
  .list li.on {
    color: #e0245e;
    transform: translateX(1.5cqw);
  }
  .list b {
    display: grid;
    place-items: center;
    width: 6cqw;
    height: 6cqw;
    border: 0.5cqw solid currentColor;
    border-radius: 50%;
    font-size: 3.4cqw;
  }
  .list .dots {
    flex: 1;
    border-bottom: 0.7cqw dotted currentColor;
    opacity: 0.6;
    order: 2;
  }
  .list .move {
    order: 1;
  }
  .list .count {
    order: 3;
    font-family: var(--font-mono, monospace);
  }

  /* Eras calendar */
  .calendar {
    position: absolute;
    top: 29cqh;
    left: 7cqw;
    right: 7cqw;
    bottom: 5cqh;
    display: flex;
    flex-direction: column;
    filter: drop-shadow(0 1cqh 1.4cqh rgb(0 0 0 / 0.25));
  }
  .year {
    flex: 0 0 23%;
    display: grid;
    place-items: center;
    background: linear-gradient(#ff3d4f, #ff7a86);
    border-top: 1.2cqh dotted #888;
  }
  .year span {
    font: 900 20cqw/1 var(--font-display, "Arial Black", sans-serif);
    color: #eef6ff;
    text-shadow: 0.6cqw 0.6cqw 0 rgb(0 0 0 / 0.2);
    animation: slam 600ms 150ms both;
  }
  .era {
    flex: 1;
    display: flex;
    gap: 6cqw;
    padding: 1.8cqh 4cqw;
    color: #111;
    font: 800 4.2cqw/1.15 var(--font-display, sans-serif);
    clip-path: polygon(0 0, 100% 0, 100% 62%, 84% 100%, 0 100%);
    animation: flip 520ms var(--d) cubic-bezier(0.2, 1.3, 0.4, 1) both;
    transform-origin: top center;
  }
  .era b {
    flex: 0 0 13cqw;
  }
  .era.teal {
    background: linear-gradient(#bff3e6, #f2fffb);
  }
  .era.teal b {
    color: #0b8a73;
  }
  .era.violet {
    background: linear-gradient(#e2d2ff, #faf6ff);
  }
  .era.violet b {
    color: #7a2ee6;
  }
  .era.gold {
    background: linear-gradient(#ffe9a8, #fffaea);
  }
  .era.gold b {
    color: #c78a00;
  }
  .era.red {
    background: linear-gradient(#ffb3b8, #fff0f1);
  }
  .era.red b {
    color: #d1162a;
  }


  /* YouTube recap tag on the eras card */
  .tag {
    position: absolute;
    top: 20.5cqh;
    left: 6cqw;
    padding: 0.7cqh 2.6cqw;
    background: #ff2a2a;
    color: #fff;
    border: 0.6cqw solid #111;
    font: 900 3cqw var(--font-display, sans-serif);
    letter-spacing: 0.1em;
    rotate: -4deg;
    animation: pop-in 480ms 450ms both;
  }

  /* One era and its videos */
  .era-head {
    position: absolute;
    top: 4.5cqh;
    left: 4cqw;
    right: 4cqw;
    display: flex;
    gap: 4cqw;
    align-items: flex-start;
    padding: 1.6cqh 4cqw 2.2cqh;
    border: 0.7cqw solid #111;
    color: #111;
    font: 900 5cqw/1.1 var(--font-display, "Arial Black", sans-serif);
    clip-path: polygon(0 0, 100% 0, 100% 64%, 90% 100%, 0 100%);
    animation: flip 520ms 100ms cubic-bezier(0.2, 1.3, 0.4, 1) both;
    transform-origin: top center;
  }
  .era-head b {
    flex: 0 0 auto;
  }
  .era-head.teal {
    background: linear-gradient(#9ff0dc, #e6fff8);
  }
  .era-head.teal b {
    color: #0b8a73;
  }
  .era-head.violet {
    background: linear-gradient(#d2baff, #f6f0ff);
  }
  .era-head.violet b {
    color: #7a2ee6;
  }
  .era-head.red {
    background: linear-gradient(#ff9aa4, #ffecee);
  }
  .era-head.red b {
    color: #d1162a;
  }
  .videos {
    position: absolute;
    top: 25cqh;
    left: 5cqw;
    right: 5cqw;
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    gap: 4cqw;
  }
  .videos li {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.9cqh;
    color: #111;
    font: 700 3.9cqw/1.2 var(--font-display, sans-serif);
    transition: transform 160ms;
    transform-origin: center top;
    animation: rise 450ms var(--d) both;
  }
  .videos li.on {
    transform: scale(1.06) rotate(-1.5deg);
  }
  .crt {
    position: relative;
    display: grid;
    place-items: center;
    aspect-ratio: 16 / 9;
    border: 0.8cqw solid #111;
    border-radius: 2cqw;
    background:
      repeating-linear-gradient(0deg, rgb(0 0 0 / 0.28) 0 2px, transparent 2px 4px),
      radial-gradient(circle at 50% 45%, #3a4b7a, #0c1020 75%);
    box-shadow: 0 0.6cqh 0 rgb(0 0 0 / 0.3);
    overflow: hidden;
  }
  .crt i {
    font-style: normal;
    color: rgb(255 255 255 / 0.7);
    font-size: 7cqw;
    transition: color 160ms, scale 160ms;
  }
  .videos li.on .crt {
    background:
      repeating-linear-gradient(0deg, rgb(0 0 0 / 0.22) 0 2px, transparent 2px 4px),
      radial-gradient(circle at 50% 45%, #ff4f6a, #3a0a18 80%);
  }
  .videos li.on .crt i {
    color: #fff;
    scale: 1.2;
  }
  .videos.teal li.on .crt {
    background:
      repeating-linear-gradient(0deg, rgb(0 0 0 / 0.22) 0 2px, transparent 2px 4px),
      radial-gradient(circle at 50% 45%, #4fffd2, #063a30 80%);
  }
  .videos.violet li.on .crt {
    background:
      repeating-linear-gradient(0deg, rgb(0 0 0 / 0.22) 0 2px, transparent 2px 4px),
      radial-gradient(circle at 50% 45%, #b07cff, #1c0a3a 80%);
  }


  .era-head.gold {
    background: linear-gradient(#ffe08a, #fff8e2);
  }
  .era-head.gold b {
    color: #c78a00;
  }
  .line {
    position: absolute;
    top: 16cqh;
    left: 6cqw;
    right: 6cqw;
    margin: 0;
    color: #111;
    font: 700 3.6cqw/1.3 var(--font-display, sans-serif);
    animation: rise 450ms 350ms both;
  }
  .bg-night .line {
    color: #fff3a0;
  }
  .dossier {
    position: absolute;
    top: 25cqh;
    left: 8cqw;
    right: 8cqw;
    padding: 2cqh 5cqw 2.4cqh;
    background: #e9d3a1;
    border: 0.6cqw solid #6b4a2b;
    box-shadow: 0 1cqh 0 rgb(0 0 0 / 0.35);
    color: #2a1a0c;
    display: flex;
    flex-direction: column;
    gap: 1.3cqh;
    font: 700 3.7cqw var(--font-mono, monospace);
    rotate: -2deg;
    animation: rise 500ms 250ms both;
  }
  .eyes {
    align-self: center;
    padding: 0.4cqh 2cqw;
    border: 0.5cqw solid #b3121f;
    color: #b3121f;
    font: 900 3.2cqw var(--font-display, sans-serif);
    letter-spacing: 0.12em;
  }
  .drow {
    display: flex;
    justify-content: space-between;
    gap: 3cqw;
    animation: rise 350ms var(--d) both;
  }
  .drow .bar {
    flex: 0 0 34cqw;
    height: 2.4cqh;
    background: #111;
  }
  .stamp {
    position: absolute;
    right: 3cqw;
    bottom: 1.5cqh;
    padding: 0.6cqh 2.4cqw;
    border: 0.8cqw solid #b3121f;
    color: #b3121f;
    font: 900 6cqw var(--font-display, "Arial Black", sans-serif);
    rotate: -14deg;
    opacity: 0.85;
    animation: slam 420ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .bonus {
    position: absolute;
    top: 3.4cqh;
    left: 50%;
    translate: -50% 0;
    z-index: 1;
    padding: 0.6cqh 3cqw;
    border-radius: 99px;
    background: #111;
    color: #ffc83d;
    font: 900 3.4cqw var(--font-display, sans-serif);
    letter-spacing: 0.16em;
    animation: slam 500ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }

  /* Top fan receipt */
  .receipt {
    position: absolute;
    top: 7.5cqh;
    left: 9cqw;
    right: 9cqw;
    padding: 1.6cqh 6cqw;
    background: #fff;
    box-shadow: 0 1cqh 1.6cqh rgb(0 0 0 / 0.25);
    color: #111;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.4cqh;
    font-family: var(--font-display, sans-serif);
    animation: rise 520ms both;
  }
  .receipt .arrows {
    align-self: stretch;
    overflow: hidden;
    white-space: nowrap;
    font: 3.4cqw/1 sans-serif;
    letter-spacing: -0.2cqw;
    color: #111;
  }
  .receipt h2 {
    margin: 0.6cqh 0 0;
    font: 900 5.6cqw/1.05 var(--font-display, "Arial Black", sans-serif);
    text-align: center;
  }
  .seal {
    display: grid;
    place-items: center;
    width: 30cqw;
    aspect-ratio: 1;
    border-radius: 50%;
    background: #111;
    background-image: radial-gradient(rgb(255 80 100 / 0.35) 1px, transparent 1.5px);
    background-size: 2.4cqw 2.4cqw;
  }
  .seal span {
    color: #ffc83d;
    font: 900 9cqw/1 var(--font-display, "Arial Black", sans-serif);
  }
  .seal.on span {
    animation: slam 500ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .receipt h3 {
    margin: 0;
    font: 900 5cqw var(--font-display, "Arial Black", sans-serif);
    letter-spacing: 0.06em;
  }
  .barcode {
    align-self: stretch;
    height: 3cqh;
    background: repeating-linear-gradient(90deg, #111 0 1px, transparent 1px 3px, #111 3px 5px, transparent 5px 6px);
  }
  .rank {
    align-self: stretch;
    display: flex;
    justify-content: space-between;
    align-items: center;
    text-align: center;
    font: 600 4cqw/1.35 var(--font-display, sans-serif);
  }
  .rank b {
    font-weight: 900;
  }
  .rank b.on {
    display: inline-block;
    animation: slam 500ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .ticks {
    width: 6cqw;
    height: 6cqh;
    background: repeating-linear-gradient(0deg, #111 0 1px, transparent 1px 4px);
  }
  .watched {
    align-self: stretch;
    display: flex;
    justify-content: space-between;
    padding: 1.2cqh 0;
    border-top: 0.4cqw dashed #111;
    border-bottom: 0.4cqw dashed #111;
    font: 900 4.2cqw var(--font-display, sans-serif);
  }
  .watched b {
    font-family: var(--font-mono, monospace);
  }

  /* Final boss */
  .pct {
    position: absolute;
    top: 44.5cqh;
    left: 0;
    right: 0;
    text-align: center;
    color: #4fffd2;
    font: 700 5cqw var(--font-mono, monospace);
  }
  .score {
    position: absolute;
    left: 6cqw;
    right: 6cqw;
    bottom: 9cqh;
    padding: 2cqh 3cqw;
    background: #ffe14d;
    border: 0.8cqw solid #111;
    color: #111;
    text-align: center;
    font: 900 4.8cqw var(--font-display, sans-serif);
    rotate: -3deg;
    animation: slam 500ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }

  /* Outro */
  .end {
    position: absolute;
    left: 6cqw;
    right: 6cqw;
    bottom: 5cqh;
    display: flex;
    gap: 3cqw;
    pointer-events: auto;
    animation: rise 500ms 800ms both;
  }
  .btn {
    flex: 1;
    padding: 2cqh 0;
    border: 0.7cqw solid #111;
    border-radius: 99px;
    background: #fff;
    color: #111;
    font: 800 3.8cqw var(--font-display, sans-serif);
    letter-spacing: 0.08em;
    cursor: pointer;
  }
  .btn.solid {
    background: #111;
    color: #fff;
  }

  .pop {
    position: absolute;
    translate: -50% -50%;
    font: 900 5cqw var(--font-display, "Arial Black", sans-serif);
    white-space: nowrap;
    text-shadow: 0.4cqw 0.4cqw 0 #111, -0.25cqw -0.25cqw 0 #111, 0.25cqw -0.25cqw 0 #111, -0.25cqw 0.25cqw 0 #111;
    pointer-events: none;
    animation: popfly 1.1s ease-out forwards;
    z-index: 2;
  }
  .paused,
  .toast {
    position: absolute;
    top: 6cqh;
    left: 50%;
    translate: -50% 0;
    padding: 0.8cqh 3cqw;
    border-radius: 99px;
    background: rgb(0 0 0 / 0.7);
    color: #fff;
    font: 700 3.2cqw var(--font-display, sans-serif);
    letter-spacing: 0.14em;
    z-index: 4;
  }
  .foot {
    position: absolute;
    left: 3cqw;
    right: 2cqw;
    bottom: 0.6cqh;
    display: flex;
    justify-content: space-between;
    align-items: center;
    z-index: 3;
  }
  .ver {
    color: rgb(255 255 255 / 0.55);
    font-size: 2.4cqw;
    letter-spacing: 0.1em;
    text-shadow: 0 0 2px #000;
  }
  /* The house ad on this card: where it is, what it is, and its links. */
  .adchip {
    flex: 1;
    min-width: 0;
    margin-right: 2cqw;
    display: flex;
    align-items: center;
    gap: 1.2cqw;
    padding: 0.7cqw 1cqw 0.7cqw 2cqw;
    border: 0.5cqw solid #4fffd2;
    border-radius: 99px;
    background: rgb(10 10 18 / 0.85);
    color: #fff;
    font: 700 2.5cqw var(--font-display, sans-serif);
    letter-spacing: 0.06em;
    pointer-events: auto;
    animation: rise 400ms both;
  }
  .adchip.mv {
    border-color: #ff4fd8;
  }
  .where {
    color: #4fffd2;
    white-space: nowrap;
  }
  .adchip.mv .where {
    color: #ff4fd8;
  }
  .adname {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .adbtn {
    flex: none;
    padding: 1cqw 2cqw;
    border: 0;
    border-radius: 99px;
    background: #fff;
    color: #111;
    font: 800 2.6cqw var(--font-display, sans-serif);
    letter-spacing: 0.06em;
    cursor: pointer;
  }

  /* ── Chapter 7: the movie theater ──────────────────────────────────── */
  .screen-frame {
    position: absolute;
    top: 20cqh;
    left: 50%;
    width: 40cqw;
    aspect-ratio: 9 / 16;
    translate: -50% 0;
    padding: 1cqw;
    background: #000;
    border-radius: 1cqw;
    outline: 1.1cqw dotted #ffe14d;
    outline-offset: 1cqw;
    box-shadow: 0 0 6cqw rgb(255 243 192 / 0.35);
    animation: rise 500ms 300ms both, bulbs 0.8s steps(1) infinite;
  }
  .screen {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 0.6cqw;
  }
  .genres {
    position: absolute;
    top: 63.5cqh;
    left: 0;
    right: 0;
    margin: 0;
    text-align: center;
    color: #ffe14d;
    font: 800 3cqw var(--font-display, sans-serif);
    letter-spacing: 0.14em;
    animation: rise 400ms 700ms both;
  }
  .quote {
    position: absolute;
    top: 67.5cqh;
    left: 6cqw;
    right: 6cqw;
    margin: 0;
    padding: 1.6cqh 4cqw;
    background: #fff;
    border: 0.7cqw solid #111;
    border-radius: 3cqw;
    color: #111;
    animation: rise 500ms both;
  }
  .quote p {
    margin: 0;
    font-size: 4cqw;
    line-height: 1.3;
  }
  .quote cite {
    display: block;
    margin-top: 0.8cqh;
    font: 800 2.6cqw var(--font-display, sans-serif);
    font-style: normal;
    letter-spacing: 0.12em;
    color: #6a2f6e;
  }

  .mute {
    border: 0;
    background: none;
    font-size: 4.5cqw;
    padding: 1cqw;
    cursor: pointer;
    opacity: 0.8;
  }

  /* ── Chapter 4: the Steam year ─────────────────────────────────────── */
  /* Arcade ladder: the month's top three above a row of cabinets. */
  .lpanel {
    position: absolute;
    top: 19.5cqh;
    left: 6cqw;
    right: 6cqw;
    padding: 1.8cqh 4cqw 2.2cqh;
    background: #0a0a12;
    border: 0.8cqw solid var(--tone, #fff);
    border-radius: 2cqw;
    box-shadow: 0 0 3cqw color-mix(in srgb, var(--tone, #fff) 55%, transparent), 0 1cqh 0 rgb(0 0 0 / 0.5);
    color: #fff;
    display: flex;
    flex-direction: column;
    gap: 1.6cqh;
    animation: flip 420ms cubic-bezier(0.2, 1.3, 0.4, 1) both;
    transform-origin: top center;
  }
  .lpanel.idle {
    align-items: center;
    padding: 6cqh 0;
    border-color: #555;
    box-shadow: none;
    font: 900 6cqw var(--font-display, sans-serif);
    color: #ffe14d;
    letter-spacing: 0.1em;
  }
  .lpanel.idle span {
    animation: blink 0.9s steps(1) infinite;
  }
  .lmonth {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 3cqw;
  }
  .lmonth b {
    color: var(--tone);
    font: 900 9cqw/1 var(--font-display, "Arial Black", sans-serif);
  }
  .lmonth span {
    color: rgb(255 255 255 / 0.65);
    font: 700 3cqw var(--font-mono, monospace);
    text-align: right;
  }
  .lrow {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.6cqh 3cqw;
    align-items: center;
    animation: rise 380ms var(--d) both;
  }
  .lname {
    grid-column: 1 / -1;
    font: 700 3.5cqw/1.15 var(--font-display, sans-serif);
  }
  .lmonth + .lrow .lname {
    color: var(--tone);
    font-size: 4.2cqw;
  }
  .lbar {
    height: 1.4cqh;
    background: rgb(255 255 255 / 0.12);
    border-radius: 99px;
    overflow: hidden;
  }
  .lbar i {
    display: block;
    height: 100%;
    background: var(--tone);
    border-radius: inherit;
    transform-origin: left center;
    animation: grow 700ms calc(var(--d) + 150ms) cubic-bezier(0.2, 1, 0.3, 1) both;
  }
  .lrow b {
    min-width: 11cqw;
    text-align: right;
    font: 700 4.4cqw var(--font-mono, monospace);
  }
  .marquees span {
    position: absolute;
    top: 69.5cqh;
    translate: -50% 0;
    color: rgb(255 255 255 / 0.35);
    font: 900 3cqw var(--font-display, sans-serif);
    transition: color 200ms;
  }
  .marquees span.on {
    color: var(--tone);
    text-shadow: 0 0 1.5cqw var(--tone);
  }

  /* Player select: the top four as a 2x2 roster. */
  .roster {
    position: absolute;
    top: 19cqh;
    left: 5cqw;
    right: 5cqw;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 3cqw;
  }
  .pick {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.7cqh;
    padding: 1.4cqh 3cqw 1.6cqh;
    background: #fff;
    border: 0.7cqw solid #111;
    border-radius: 2cqw;
    color: #111;
    box-shadow: 0 0.8cqh 0 rgb(0 0 0 / 0.35);
    transition: transform 140ms, box-shadow 140ms, background 140ms;
    animation: rise 420ms var(--d) both;
  }
  .pick.on {
    background: #ffe14d;
    transform: translateY(-0.8cqh) rotate(-1.2deg);
    box-shadow: 0 0 0 0.9cqw #ff3355, 0 1.4cqh 0 rgb(0 0 0 / 0.35);
  }
  .pick.locked {
    background: #ff3355;
    color: #fff;
  }
  .slot {
    position: absolute;
    top: 1cqh;
    right: 2.4cqw;
    font: 900 3.4cqw var(--font-display, sans-serif);
    opacity: 0.45;
  }
  .share {
    font: 900 7.5cqw/1 var(--font-display, "Arial Black", sans-serif);
  }
  .pname {
    font: 800 3.2cqw/1.15 var(--font-display, sans-serif);
  }
  .pstats {
    margin-top: auto;
    font: 700 3cqw/1.2 var(--font-mono, monospace);
    opacity: 0.8;
  }
  .p1 {
    position: absolute;
    top: -2.2cqh;
    left: 2cqw;
    padding: 0.3cqh 2cqw;
    background: #ff3355;
    border: 0.5cqw solid #111;
    color: #fff;
    font: 900 3.2cqw var(--font-display, sans-serif);
    animation: pop-in 260ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .pline {
    position: absolute;
    top: 65cqh;
    left: 8cqw;
    right: 8cqw;
    margin: 0;
    padding: 1cqh 3cqw;
    background: #111;
    border-radius: 2cqw;
    text-align: center;
    color: #ffe14d;
    font: 800 3.4cqw/1.3 var(--font-display, sans-serif);
    animation: rise 300ms both;
  }

  /* 8-day combo */
  .combo {
    position: absolute;
    top: 18.5cqh;
    left: 0;
    right: 0;
    display: flex;
    justify-content: center;
    align-items: baseline;
    gap: 2cqw;
    color: #ffe14d;
    font-family: var(--font-display, "Arial Black", sans-serif);
    text-shadow: 0.6cqw 0.6cqw 0 #111, -0.35cqw -0.35cqw 0 #111, 0.35cqw -0.35cqw 0 #111, -0.35cqw 0.35cqw 0 #111;
    opacity: 0;
    transition: opacity 150ms;
  }
  .combo.on {
    opacity: 1;
  }
  .combo b {
    display: inline-block;
    font: 900 20cqw/1 var(--font-display, "Arial Black", sans-serif);
    animation: slam 260ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .combo span {
    font: 900 8cqw/1 var(--font-display, "Arial Black", sans-serif);
    color: #ff3355;
  }
  .dates {
    position: absolute;
    top: 33cqh;
    left: 6cqw;
    right: 6cqw;
    display: flex;
    align-items: center;
    gap: 2cqw;
    color: #111;
    font: 800 3.6cqw var(--font-mono, monospace);
    animation: rise 400ms 300ms both;
  }
  .dates i {
    flex: 1;
    height: 0.8cqh;
    background: repeating-linear-gradient(90deg, #111 0 2cqw, transparent 2cqw 3cqw);
  }
  .chips {
    position: absolute;
    top: 38.5cqh;
    left: 5cqw;
    right: 5cqw;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 1.2cqh 2cqw;
  }
  .chips-head {
    flex: 0 0 100%;
    text-align: center;
    color: #111;
    font: 900 3.4cqw var(--font-display, sans-serif);
    letter-spacing: 0.08em;
    animation: rise 400ms 400ms both;
  }
  .chip {
    padding: 0.7cqh 2.6cqw;
    background: #fff;
    border: 0.6cqw solid #111;
    border-radius: 99px;
    color: #111;
    font: 800 3.2cqw var(--font-display, sans-serif);
    animation: pop-in 360ms var(--d) cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .median {
    position: absolute;
    top: 58.5cqh;
    left: 50%;
    translate: -50% 0;
    padding: 0.8cqh 3cqw;
    background: #111;
    color: #ffe14d;
    font: 900 3.8cqw var(--font-display, sans-serif);
    white-space: nowrap;
    rotate: -3deg;
    animation: slam 420ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }

  /* Mirror match: health bars and the tale of the tape */
  .hud {
    position: absolute;
    top: 4cqh;
    left: 4cqw;
    right: 4cqw;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    gap: 0.8cqh 2cqw;
    align-items: center;
    animation: rise 400ms both;
  }
  .hp {
    height: 3cqh;
    background: #b3121f;
    border: 0.6cqw solid #fff;
    outline: 0.5cqw solid #111;
    display: flex;
    overflow: hidden;
  }
  .hp i {
    display: block;
    width: 100%;
    background: linear-gradient(#ffe14d, #ffb020);
    transition: width 380ms ease-out;
  }
  .hp.mine {
    justify-content: flex-end;
  }
  .vs {
    color: #ffe14d;
    font: 900 6cqw var(--font-display, "Arial Black", sans-serif);
    text-shadow: 0.4cqw 0.4cqw 0 #111;
  }
  .nm {
    color: #fff;
    font: 900 3.2cqw var(--font-display, sans-serif);
    text-shadow: 0.3cqw 0.3cqw 0 #111;
  }
  .nm.r {
    text-align: right;
  }
  .tape {
    position: absolute;
    top: 17cqh;
    left: 6cqw;
    right: 6cqw;
    padding: 1.8cqh 4cqw 2cqh;
    background: #fff;
    border: 0.7cqw solid #111;
    border-radius: 3cqw;
    color: #111;
    display: flex;
    flex-direction: column;
    gap: 1.6cqh;
    box-shadow: 0 1cqh 0 rgb(0 0 0 / 0.35);
    animation: rise 480ms 250ms both;
  }
  .tape-head {
    align-self: center;
    padding: 0.4cqh 3cqw;
    background: #111;
    color: #fff;
    font: 900 3.2cqw var(--font-display, sans-serif);
    letter-spacing: 0.14em;
  }
  .trow {
    display: grid;
    grid-template-columns: 1fr 1.4fr 1fr;
    align-items: center;
    gap: 2cqw;
    text-align: center;
    opacity: 0.25;
    transition: opacity 200ms;
  }
  .trow span {
    font: 800 3.1cqw/1.2 var(--font-display, sans-serif);
  }
  .trow b {
    font: 900 5.4cqw/1 var(--font-mono, monospace);
  }
  .trow .a {
    color: #e0245e;
  }
  .trow .b {
    color: #777;
  }
  .trow.on {
    opacity: 1;
  }
  .trow.on .a {
    animation: slam 420ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .tstyle {
    padding-top: 1.4cqh;
    border-top: 0.4cqw dashed #111;
    text-align: center;
    font: 800 3.2cqw/1.35 var(--font-display, sans-serif);
  }
  .tstyle span {
    display: block;
    margin-bottom: 0.4cqh;
    color: #e0245e;
    font-size: 2.9cqw;
    letter-spacing: 0.12em;
  }
  .ko {
    position: absolute;
    top: 51cqh;
    left: 0;
    right: 0;
    text-align: center;
    color: #ff3355;
    font: 900 16cqw/1 var(--font-display, "Arial Black", sans-serif);
    text-shadow: 0.8cqw 0.8cqw 0 #111, -0.4cqw -0.4cqw 0 #fff, 0.4cqw -0.4cqw 0 #fff, -0.4cqw 0.4cqw 0 #fff;
    rotate: -5deg;
    animation: slam 520ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }

  /* Bonus tally */
  .tally {
    position: absolute;
    top: 19cqh;
    left: 6cqw;
    right: 6cqw;
    margin: 0;
    padding: 1.4cqh 4cqw;
    list-style: none;
    background: #fff;
    border: 0.7cqw solid #111;
    border-radius: 3cqw;
    box-shadow: 0 1cqh 0 rgb(0 0 0 / 0.25);
    display: flex;
    flex-direction: column;
    animation: rise 450ms 200ms both;
  }
  .tally li {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: baseline;
    gap: 0.2cqh 3cqw;
    padding: 1cqh 0;
    color: #10213a;
    opacity: 0;
  }
  .tally li + li {
    border-top: 0.35cqw dotted rgb(16 33 58 / 0.4);
  }
  .tally li.on {
    animation: rise 320ms both;
    opacity: 1;
  }
  .tl {
    font: 800 3.5cqw var(--font-display, sans-serif);
  }
  .tv {
    color: #e0245e;
    font: 900 5.4cqw/1 var(--font-mono, monospace);
  }
  .tn {
    grid-column: 1 / -1;
    font: 700 3cqw/1.25 var(--font-mono, monospace);
    opacity: 0.75;
  }

  /* ── Chapter 5: the Discord year ───────────────────────────────────── */
  .bg-teal .chapter h1 {
    color: #3ee6f0;
  }
  .vcount {
    position: absolute;
    top: 21cqh;
    left: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.8cqh;
    color: #3ee6f0;
  }
  .vcount b {
    font: 900 19cqw/1 var(--font-mono, monospace);
    text-shadow: 0 0 3cqw rgb(62 230 240 / 0.6), 0.6cqw 0.6cqw 0 #02090c;
  }
  .vlabel {
    color: #fff;
    font: 900 4.2cqw var(--font-display, sans-serif);
    letter-spacing: 0.14em;
  }
  .mic {
    padding: 0.4cqh 2.6cqw;
    border: 0.5cqw solid currentColor;
    border-radius: 99px;
    color: #4fffd2;
    font: 900 3cqw var(--font-display, sans-serif);
    letter-spacing: 0.1em;
  }
  .mic.off {
    color: #ff3355;
    background: rgb(255 51 85 / 0.15);
  }
  .vlong,
  .ghost {
    padding: 0.6cqh 3cqw;
    background: #3ee6f0;
    color: #02090c;
    font: 900 3.6cqw var(--font-display, sans-serif);
    rotate: -2deg;
    animation: slam 420ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .ghost {
    background: #ff3355;
    color: #fff;
  }
  .moves {
    position: absolute;
    top: 42cqh;
    left: 8cqw;
    right: 8cqw;
    padding: 1.4cqh 4cqw;
    background: rgb(2 9 12 / 0.85);
    border: 0.6cqw solid #3ee6f0;
    border-radius: 2cqw;
    display: flex;
    flex-direction: column;
    gap: 0.6cqh;
    animation: flip 420ms cubic-bezier(0.2, 1.3, 0.4, 1) both;
  }
  .moves-head {
    color: #3ee6f0;
    font: 900 3.2cqw var(--font-display, sans-serif);
    letter-spacing: 0.08em;
    text-align: center;
  }
  /* Scoped to the move list: a bare .move also caught Chapter 1's Top Moves
     names (.list .move) and washed them out to 45% white on mint. */
  .moves .move {
    display: grid;
    grid-template-columns: 5cqw 14cqw 1fr;
    align-items: center;
    gap: 2cqw;
    color: rgb(255 255 255 / 0.45);
    font: 800 3.8cqw var(--font-display, sans-serif);
    animation: rise 300ms var(--d) both;
  }
  .moves .move.on,
  .moves .move.done {
    color: #fff;
  }
  .moves .move.on {
    color: #ffe14d;
  }
  .mn {
    font-family: var(--font-mono, monospace);
  }
  .glyph {
    font-size: 5.4cqw;
    line-height: 1;
  }
  .glyph.word {
    font: 900 2.8cqw var(--font-display, sans-serif);
    padding: 0.4cqh 1cqw;
    border: 0.4cqw solid currentColor;
    border-radius: 1cqw;
    text-align: center;
  }
  .stages {
    position: absolute;
    top: 20cqh;
    left: 6cqw;
    right: 6cqw;
    display: flex;
    flex-direction: column;
    gap: 1.6cqh;
  }
  .stagecard {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.4cqh;
    padding: 1.2cqh 4cqw 1.2cqh 14cqw;
    background: rgb(2 9 12 / 0.8);
    border: 0.6cqw solid rgb(62 230 240 / 0.45);
    border-radius: 1.6cqw;
    color: #fff;
    animation: rise 380ms var(--d) both;
    transition: transform 140ms, border-color 140ms, box-shadow 140ms;
  }
  .stagecard.on {
    border-color: var(--tone);
    box-shadow: 0 0 3cqw color-mix(in srgb, var(--tone) 60%, transparent);
    transform: translateX(2cqw);
  }
  .stagecard.locked {
    background: var(--tone);
    color: #111;
  }
  .snum {
    position: absolute;
    left: 3cqw;
    top: 50%;
    translate: 0 -50%;
    color: var(--tone);
    font: 900 6cqw var(--font-display, "Arial Black", sans-serif);
  }
  .stagecard.locked .snum {
    color: #111;
  }
  .sname {
    font: 900 3.8cqw/1.15 var(--font-display, sans-serif);
  }
  .snote {
    font: 700 2.9cqw var(--font-mono, monospace);
    opacity: 0.8;
  }
  .cursor {
    position: absolute;
    right: 2cqw;
    top: -1.6cqh;
    padding: 0.2cqh 1.6cqw;
    background: #ff3355;
    border: 0.4cqw solid #111;
    color: #fff;
    font: 900 2.8cqw var(--font-display, sans-serif);
    animation: pop-in 220ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .days {
    position: absolute;
    top: 50cqh;
    left: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.4cqh;
    color: #fff;
    font: 900 3.6cqw var(--font-display, sans-serif);
    animation: rise 300ms both;
  }
  .days b {
    color: #ffc83d;
    font: 900 12cqw/1 var(--font-mono, monospace);
    text-shadow: 0.5cqw 0.5cqw 0 #02090c;
  }
  .days em {
    font-style: normal;
    padding: 0.4cqh 2.4cqw;
    background: #3ee6f0;
    color: #02090c;
    rotate: -2deg;
    animation: slam 420ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .board {
    position: absolute;
    top: 21cqh;
    left: 6cqw;
    right: 6cqw;
    padding: 1.2cqh 4cqw;
    background: #02040c;
    border: 0.6cqw solid #7c8cff;
    border-radius: 1.6cqw;
    display: flex;
    flex-direction: column;
    gap: 1cqh;
    animation: rise 400ms 200ms both;
  }
  .brow {
    display: flex;
    flex-direction: column;
    gap: 0.2cqh;
    opacity: 0.15;
    transition: opacity 200ms;
  }
  .brow + .brow {
    padding-top: 1cqh;
    border-top: 0.3cqw dashed rgb(124 140 255 / 0.5);
  }
  .brow.on {
    opacity: 1;
  }
  .brow span {
    color: #7c8cff;
    font: 800 2.9cqw var(--font-mono, monospace);
    letter-spacing: 0.08em;
  }
  .brow b {
    color: #fff;
    font: 900 4.4cqw/1.1 var(--font-display, sans-serif);
  }
  .brow.on b {
    animation: rise 260ms both;
  }
  .verdict {
    position: absolute;
    top: 62cqh;
    left: 6cqw;
    right: 6cqw;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.8cqh;
    text-align: center;
    animation: rise 300ms both;
  }
  .verdict span {
    color: rgb(255 255 255 / 0.75);
    font: 700 3cqw var(--font-mono, monospace);
  }
  .verdict b {
    padding: 0.6cqh 3cqw;
    background: #ffe14d;
    color: #111;
    font: 900 4.2cqw var(--font-display, sans-serif);
    rotate: -3deg;
    animation: slam 420ms 300ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .squad {
    position: absolute;
    top: 20cqh;
    left: 8cqw;
    right: 8cqw;
    display: flex;
    flex-direction: column;
    gap: 1.2cqh;
  }
  .mate {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 3cqw;
    padding: 0.8cqh 3cqw;
    background: #fff;
    border: 0.6cqw solid #111;
    border-radius: 99px;
    color: #111;
    opacity: 0;
    transform: translateX(-6cqw);
    transition: opacity 200ms, transform 260ms cubic-bezier(0.2, 1.5, 0.4, 1);
  }
  .mate.on {
    opacity: 1;
    transform: none;
  }
  .badge {
    display: grid;
    place-items: center;
    width: 7cqw;
    height: 7cqw;
    border-radius: 50%;
    background: var(--tone);
    border: 0.5cqw solid #111;
    font: 900 4cqw var(--font-display, sans-serif);
  }
  .mname2 {
    font: 900 3.8cqw var(--font-display, sans-serif);
  }
  .pn {
    color: #8f6bff;
    font: 900 3.2cqw var(--font-mono, monospace);
  }
  .sidekick {
    position: absolute;
    top: 45cqh;
    left: 8cqw;
    right: 8cqw;
    padding: 1.2cqh 4cqw 1.4cqh;
    background: #1a1033;
    border: 0.7cqw solid #ff7a2f;
    border-radius: 2cqw;
    color: #fff;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6cqh;
    animation: flip 420ms cubic-bezier(0.2, 1.3, 0.4, 1) both;
  }
  .sk-head {
    color: #ff7a2f;
    font: 900 6cqw/1 var(--font-display, "Arial Black", sans-serif);
    letter-spacing: 0.04em;
  }
  .sk-name {
    font: 900 4cqw var(--font-display, sans-serif);
  }
  .sk-stats {
    display: flex;
    gap: 6cqw;
    font: 900 4.4cqw var(--font-mono, monospace);
    color: #3ee6f0;
  }
  .sk-line {
    margin: 0;
    text-align: center;
    color: #ffe14d;
    font: 800 3.3cqw/1.3 var(--font-display, sans-serif);
    animation: rise 300ms both;
  }
  .unlocks {
    position: absolute;
    top: 19cqh;
    left: 8cqw;
    right: 8cqw;
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 0.6cqh;
  }
  .unlocks li {
    display: grid;
    grid-template-columns: 14cqw 1fr auto;
    align-items: center;
    gap: 2cqw;
    padding: 0.5cqh 2.6cqw;
    border: 0.4cqw solid rgb(62 230 240 / 0.3);
    border-radius: 1.2cqw;
    background: rgb(2 9 12 / 0.7);
    color: rgb(255 255 255 / 0.35);
    transition: color 200ms, border-color 200ms, background 200ms;
  }
  .unlocks li.got {
    color: #fff;
    border-color: #3ee6f0;
  }
  .unlocks li.on {
    background: #3ee6f0;
    color: #02090c;
  }
  .unlocks li.on .ucheck {
    color: #6e34aa;
  }
  .uslot {
    font: 700 2.6cqw var(--font-mono, monospace);
    opacity: 0.8;
  }
  .unlocks b {
    font: 900 3.6cqw var(--font-display, sans-serif);
  }
  .ucheck {
    color: #4fffd2;
    font: 900 2.6cqw var(--font-display, sans-serif);
  }
  .ufor {
    position: absolute;
    top: 84cqh;
    left: 6cqw;
    right: 6cqw;
    margin: 0;
    text-align: center;
    color: #fff;
    font: 800 3.4cqw var(--font-display, sans-serif);
    animation: rise 260ms both;
  }
  .earned {
    position: absolute;
    top: 89cqh;
    left: 50%;
    translate: -50% 0;
    padding: 0.5cqh 3cqw;
    background: #6e34aa;
    color: #fff;
    white-space: nowrap;
    font: 900 3.4cqw var(--font-display, sans-serif);
    animation: slam 420ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }

  /* ── Chapter 6: the Lime year ──────────────────────────────────────── */
  .bg-lime .kicker {
    background: #0e7a22;
  }
  .cal {
    position: absolute;
    top: 21cqh;
    left: 50%;
    width: 58cqw;
    translate: -50% 0;
    rotate: -3deg;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding-bottom: 2.4cqh;
    background: #fffdf6;
    border: 0.7cqw solid #0e7a22;
    border-radius: 2.4cqw;
    box-shadow: 0.8cqw 0.8cqw 0 rgb(14 122 34 / 0.5);
    animation: flip 420ms cubic-bezier(0.2, 1.3, 0.4, 1) both;
  }
  .cal-rings {
    position: absolute;
    top: -2.2cqh;
    left: 8cqw;
    right: 8cqw;
    display: flex;
    justify-content: space-between;
  }
  .cal-rings i {
    width: 2.6cqw;
    height: 4.2cqh;
    border-radius: 99px;
    background: #1fd13a;
    border: 0.4cqw solid #0e7a22;
  }
  .cal-month {
    align-self: stretch;
    padding: 1.4cqh 0 1cqh;
    background: #1fd13a;
    border-radius: 1.6cqw 1.6cqw 0 0;
    color: #fff;
    text-align: center;
    font: 900 6.4cqw var(--font-display, "Arial Black", sans-serif);
    letter-spacing: 0.06em;
  }
  .cal-day {
    position: relative;
    margin-top: 1cqh;
    color: #1fd13a;
    font: 900 26cqw/1 var(--font-display, "Arial Black", sans-serif);
  }
  .cal-circle {
    position: absolute;
    top: 9.5cqh;
    left: 6cqw;
    width: 46cqw;
    fill: none;
    stroke: #111;
    stroke-width: 3;
    stroke-linecap: round;
    stroke-dasharray: 230;
    stroke-dashoffset: 230;
    animation: draw 500ms ease-out forwards;
  }
  .cal-place,
  .place-tag {
    color: #111;
    font: 900 6cqw "Permanent Marker", "Marker Felt", "Comic Sans MS", var(--font-display, sans-serif);
    letter-spacing: 0.06em;
    rotate: -4deg;
    animation: slam 420ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .place-tag {
    position: absolute;
    top: 22cqh;
    left: 50%;
    translate: -50% 0;
    padding: 1cqh 6cqw;
    background: #fffdf6;
    border: 0.7cqw solid #1fd13a;
    box-shadow: 0.8cqw 0.8cqw 0 rgb(0 0 0 / 0.3);
    font-size: 9cqw;
  }
  .lstamps {
    position: absolute;
    top: 23cqh;
    left: 6cqw;
    right: 6cqw;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 2.4cqw;
    justify-items: center;
  }
  .lstamp {
    width: 19cqw;
    aspect-ratio: 1;
    border-radius: 50%;
    border: 0.5cqw dashed rgb(14 122 34 / 0.35);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    rotate: var(--r);
    color: #0e9a2a;
  }
  .lstamp.on {
    border: 0.9cqw double #1fd13a;
    background: rgb(255 253 246 / 0.85);
    animation: slam 300ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .ls-top,
  .ls-year {
    font: 900 1.9cqw/1.1 var(--font-display, sans-serif);
    letter-spacing: 0.04em;
    text-align: center;
  }
  .lstamp b {
    font: 900 7cqw/1 var(--font-display, "Arial Black", sans-serif);
  }
  .tripcount {
    position: absolute;
    top: 49cqh;
    left: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    color: #0e7a22;
    font: 900 4cqw var(--font-display, sans-serif);
    letter-spacing: 0.12em;
  }
  .tripcount b {
    color: #111;
    font: 900 13cqw/1 var(--font-mono, monospace);
  }
  .tripcount.on b {
    animation: slam 420ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .odo {
    position: absolute;
    top: 21cqh;
    left: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.8cqh;
  }
  .odo b {
    padding: 0.6cqh 4cqw;
    background: #111;
    border: 0.7cqw solid #1fd13a;
    border-radius: 1.6cqw;
    color: #4dff6a;
    font: 900 15cqw/1 var(--font-mono, monospace);
    text-shadow: 0 0 2.4cqw rgb(77 255 106 / 0.6);
  }
  .odo-unit {
    color: #10213a;
    font: 900 4.4cqw var(--font-display, sans-serif);
    letter-spacing: 0.16em;
  }
  .odo-stamp {
    padding: 0.6cqh 3cqw;
    background: #1fd13a;
    color: #111;
    font: 900 3.6cqw var(--font-display, sans-serif);
    rotate: -2deg;
    animation: slam 420ms cubic-bezier(0.2, 1.6, 0.4, 1) both;
  }
  .limecount {
    color: #4dff6a;
  }
  .limecount b {
    font-size: 10.5cqw;
    text-shadow: 0 0 3cqw rgb(77 255 106 / 0.5), 0.6cqw 0.6cqw 0 #02040c;
  }
  .limecount .vlabel {
    padding: 0 8cqw;
    font-size: 3.4cqw;
    text-align: center;
  }
  .limecount .vlong {
    background: #1fd13a;
  }
  .replay {
    position: absolute;
    left: 5cqw;
    right: 5cqw;
    bottom: 6cqh;
    padding: 1.4cqh 4cqw;
    background: #fffdf6;
    border: 0.8cqw solid #1fd13a;
    border-radius: 1.6cqw;
    color: #111;
    display: flex;
    flex-direction: column;
    gap: 1cqh;
    animation: rise 420ms both;
  }
  .rp-head {
    color: #0e9a2a;
    font: 900 3.2cqw/1.2 var(--font-display, sans-serif);
    text-align: center;
    letter-spacing: 0.04em;
  }
  .rp-stats {
    display: flex;
    flex-direction: column;
    gap: 0.6cqh;
  }
  .rp-stats span {
    display: flex;
    justify-content: space-between;
    gap: 2cqw;
    font: 800 3.4cqw var(--font-display, sans-serif);
  }
  .rp-stats em {
    font-style: normal;
    opacity: 0.7;
  }

  @keyframes draw {
    to {
      stroke-dashoffset: 0;
    }
  }
  @keyframes grow {
    from {
      transform: scaleX(0);
    }
  }
  @keyframes bulbs {
    50% {
      outline-color: #ff8a5c;
    }
  }
  @keyframes blink {
    50% {
      opacity: 0;
    }
  }

  @keyframes pop-in {
    from {
      scale: 0.2;
      opacity: 0;
    }
  }
  @keyframes rise {
    from {
      transform: translateY(3cqh);
      opacity: 0;
    }
  }
  @keyframes slam {
    from {
      scale: 2.4;
      opacity: 0;
    }
  }
  @keyframes flip {
    from {
      transform: perspective(60cqw) rotateX(-80deg);
      opacity: 0;
    }
  }
  .pop.art {
    width: 44cqw;
    image-rendering: pixelated;
  }
  @keyframes popfly {
    0% {
      scale: 0.4;
      opacity: 0;
    }
    15% {
      scale: 1.15;
      opacity: 1;
    }
    30% {
      scale: 1;
    }
    100% {
      transform: translateY(-6cqh);
      opacity: 0;
    }
  }
</style>
