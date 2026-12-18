<script>
  // A titled code block with a Copy button. The code keeps its own lines and
  // scrolls sideways rather than wrapping, so what you copy is what runs.
  let { title, code } = $props();
  let copied = $state(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // No clipboard API (or no permission): select the text to copy by hand.
      const sel = getSelection();
      const range = document.createRange();
      range.selectNodeContents(pre);
      sel?.removeAllRanges();
      sel?.addRange(range);
      return;
    }
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }

  let pre = $state();
</script>

<figure>
  <figcaption>
    <span>{title}</span>
    <button onclick={copy}>{copied ? "COPIED" : "COPY"}</button>
  </figcaption>
  <pre bind:this={pre}><code>{code}</code></pre>
</figure>

<style>
  figure {
    margin: 0;
    text-align: left;
  }
  figcaption {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 6px;
    font-size: 13px;
    color: var(--ink, #eee);
  }
  button {
    flex: none;
    font-family: var(--font-display, sans-serif);
    font-size: 11px;
    letter-spacing: 0.12em;
    padding: 6px 12px;
    color: var(--select-ink, #000);
    background: var(--accent, #7f7);
    border: 0;
    border-radius: 999px;
    cursor: pointer;
  }
  pre {
    margin: 0;
    padding: 12px;
    overflow-x: auto;
    white-space: pre;
    word-break: normal;
    overflow-wrap: normal;
    font-family: var(--font-mono, monospace);
    font-size: 12px;
    line-height: 1.5;
    tab-size: 2;
    background: var(--surface, #111);
    border: 1px solid var(--line, #333);
    border-radius: 6px;
    color: var(--ink, #eee);
    -webkit-user-select: text;
    user-select: text;
  }
</style>
