// network-ui/src/lib/sanitizeHtml.ts
//
// The one place where HTML that came from a data file is turned into HTML the
// page will render.
//
// `all_info` is pre-formatted HTML written by the pipeline, but by the time it
// reaches the explorer it is simply a field in whatever file a viewer dropped
// onto the upload screen. A file shared between analysts could carry a
// <script>, an `onerror` handler or a `javascript:` link, and rendering it raw
// would run that code with the viewer's session. DOMPurify removes everything
// that can execute and keeps ordinary formatting: bold, italic, coloured spans,
// lists, line breaks and images.

import DOMPurify from 'dompurify';

/**
 * Prepare a node's `all_info` HTML for rendering in the detail panel.
 *
 * @param html - The value of the node's `all_info` (or `info`) field.
 * @returns HTML that is safe to render, or `''` when the value is not a
 *   non-empty string.
 *
 * @example
 *   sanitizeNodeHtml('<b>Irpin</b><img src="x" onerror="alert(1)">')
 *   // → '<b>Irpin</b><img src="x">'
 */
export function sanitizeNodeHtml(html: unknown): string {
  if (typeof html !== 'string' || html.trim() === '') return '';
  return purifier.sanitize(html, {
    // The defaults already strip <script>, <iframe>, every on* attribute and
    // javascript: URLs; FORBID_TAGS spells out the elements that must never be
    // allowed back in, even if the defaults change in a later DOMPurify release.
    // Form controls go too: nothing in all_info needs them, and they are how a
    // crafted file would imitate a prompt from the app itself.
    FORBID_TAGS: [
      'script', 'iframe', 'object', 'embed', 'form',
      'input', 'button', 'textarea', 'select', 'option',
    ],
  });
}

/**
 * A private DOMPurify instance, so the hook below applies to node HTML only and
 * never to any other part of the app that might use DOMPurify.
 */
const purifier = DOMPurify(window);

// Inline styles are kept, because the pipeline colours its spans. A style that
// positions an element is not: `position: fixed` (or absolute/sticky) lifts the
// element out of the panel, so it could cover the whole explorer. Backslashes
// and comments are removed before the check, since CSS lets either split the
// word `position`.
purifier.addHook('uponSanitizeAttribute', (_node, data) => {
  if (data.attrName !== 'style') return;
  const css = data.attrValue.replace(/\\/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  if (/position\s*:/i.test(css)) data.keepAttr = false;
});
