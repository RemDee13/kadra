import { describe, expect, it } from 'vitest';
import { escapeHtml, previewPageHtml } from './page-html.ts';

describe('previewPageHtml', () => {
  it('names the project file, escaped', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
    );
    const html = previewPageHtml('<scenes>.tsx');
    expect(html).toContain('<title>&lt;scenes&gt;.tsx · kadra preview</title>');
    expect(html).not.toContain('<scenes>');
  });

  it('loads the render page in a frame and the script beside the page', () => {
    const html = previewPageHtml('scenes.tsx');
    expect(html).toContain('<iframe id="render" src="./render/"');
    expect(html).toContain('<script type="module" src="./main.js"></script>');
  });
});
