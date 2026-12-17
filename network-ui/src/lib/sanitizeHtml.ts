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

// Inline styles are ALLOWLISTED. The pipeline colours and weights its text,
// so those few properties are kept. Everything else goes, because a style is
// how a crafted file would lift an element out of the panel and cover the
// explorer (position, size, z-index, …). A blocklist cannot be trusted here:
// the browser decodes CSS escapes, so `posit\69 on` IS `position` by the time
// it applies. So a style containing any backslash or comment is dropped whole,
// and so is any value that could load or run something.
const SAFE_STYLE_PROPERTIES = new Set([
  'color', 'background-color', 'font-weight', 'font-style', 'text-decoration',
]);

/** The safe part of a style attribute, or '' when nothing safe is left. */
export function allowlistStyle(css: string): string {
  if (/[\\]|\/\*/.test(css)) return '';
  const kept: string[] = [];
  for (const declaration of css.split(';')) {
    const colon = declaration.indexOf(':');
    if (colon === -1) continue;
    const property = declaration.slice(0, colon).trim().toLowerCase();
    const value = declaration.slice(colon + 1).trim();
    if (!SAFE_STYLE_PROPERTIES.has(property) || value === '') continue;
    if (/url\s*\(|expression\s*\(|javascript:/i.test(value)) continue;
    kept.push(`${declaration.slice(0, colon).trim()}:${value}`);
  }
  return kept.join('; ');
}

purifier.addHook('uponSanitizeAttribute', (_node, data) => {
  if (data.attrName !== 'style') return;
  const safe = allowlistStyle(data.attrValue);
  if (safe === '') data.keepAttr = false;
  else data.attrValue = safe;
});
