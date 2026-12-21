const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

/** The preview page; its script is built from src/preview. */
export function previewPageHtml(entryName: string): string {
  const name = escapeHtml(entryName);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${name} · kadra preview</title>
    <style>
      :root {
        color-scheme: dark;
        --bg: #111214;
        --panel: #1a1b1f;
        --line: #2b2d33;
        --text: #e8e8ea;
        --muted: #9a9ca5;
        --accent: #ffb547;
        --error: #ff6b6b;
        font: 13px/1.4 system-ui, -apple-system, 'Segoe UI', sans-serif;
      }
      * { box-sizing: border-box; }
      html, body { height: 100%; margin: 0; background: var(--bg); color: var(--text); }
      body { display: grid; grid-template-rows: auto 1fr auto; }
      header, footer { display: flex; gap: 12px; align-items: center; padding: 8px 12px; background: var(--panel); }
      header { border-bottom: 1px solid var(--line); }
      footer { border-top: 1px solid var(--line); }
      header .file { font-weight: 600; }
      header .meta, .time, .status { color: var(--muted); font-variant-numeric: tabular-nums; }
      header .status { margin-left: auto; }
      main { display: grid; grid-template-columns: 1fr 320px; min-height: 0; }
      .stage { position: relative; display: grid; place-items: center; min-width: 0; min-height: 0; overflow: hidden; padding: 16px; }
      .frame {
        position: relative; overflow: hidden; box-shadow: 0 0 0 1px var(--line);
        background: repeating-conic-gradient(#2a2b30 0% 25%, #222327 0% 50%) 0 0 / 16px 16px;
      }
      .frame iframe { position: absolute; top: 0; left: 0; border: 0; transform-origin: 0 0; background: transparent; pointer-events: none;
        /* With the page's dark scheme, Chrome would paint the frame white under transparent scenes. */
        color-scheme: normal; }
      aside { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-left: 1px solid var(--line); background: var(--panel); min-height: 0; }
      aside label { color: var(--muted); }
      textarea {
        flex: 1; min-height: 120px; resize: none; padding: 8px; border: 1px solid var(--line); border-radius: 4px;
        background: var(--bg); color: var(--text); font: 12px/1.5 ui-monospace, 'SF Mono', Menlo, monospace;
      }
      textarea[aria-invalid='true'] { border-color: var(--error); }
      select, input, button {
        padding: 4px 6px; border: 1px solid var(--line); border-radius: 4px; background: var(--bg); color: var(--text); font: inherit;
      }
      button { cursor: pointer; }
      input[type='range'] { flex: 1; padding: 0; accent-color: var(--accent); }
      input[type='number'] { width: 80px; font-variant-numeric: tabular-nums; }
      .error {
        margin: 0; padding: 8px; border-radius: 4px; background: #3a1d1f; color: var(--error);
        white-space: pre-wrap; font: 12px/1.5 ui-monospace, 'SF Mono', Menlo, monospace; overflow: auto; max-height: 40%;
      }
      .error:empty { display: none; }
      .stage .error { position: absolute; left: 16px; right: 16px; bottom: 16px; }
      .keys { color: var(--muted); font-size: 12px; }
      .play { min-width: 64px; }
      .play[aria-pressed='true'] { border-color: var(--accent); color: var(--accent); }
      .option { display: flex; gap: 4px; align-items: center; color: var(--muted); white-space: nowrap; }
      .option input { accent-color: var(--accent); }
    </style>
  </head>
  <body>
    <header>
      <span class="file">${name}</span>
      <select id="composition" aria-label="Composition"></select>
      <span class="meta" id="meta"></span>
      <span class="status" id="status" role="status">Starting…</span>
    </header>
    <main>
      <section class="stage" id="stage">
        <div class="frame" id="frame"><iframe id="render" src="./render/" title="Frame"></iframe></div>
        <pre class="error" id="error" role="alert"></pre>
      </section>
      <aside>
        <label for="props">Props (JSON)</label>
        <textarea id="props" spellcheck="false" aria-describedby="props-error"></textarea>
        <pre class="error" id="props-error"></pre>
        <button type="button" id="reset-props">Reset to defaults</button>
        <p class="keys">Space plays and pauses. ← → one frame, Shift for one second, Home and End for the ends.</p>
      </aside>
    </main>
    <footer>
      <button type="button" id="play" class="play" aria-pressed="false">Play</button>
      <input type="range" id="slider" min="0" max="0" value="0" aria-label="Frame">
      <input type="number" id="frame-number" min="0" value="0" aria-label="Frame number">
      <span class="time" id="time"></span>
      <label class="option"><input type="checkbox" id="loop"> Loop</label>
      <label class="option" title="Slower than real time when a frame takes long to draw, and without sound"><input type="checkbox" id="every-frame"> Every frame</label>
    </footer>
    <script type="module" src="./main.js"></script>
  </body>
</html>
`;
}
