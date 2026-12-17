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
  // The defaults already strip <script>, <iframe>, every on* attribute and
  // javascript: URLs; FORBID_TAGS spells out the elements that must never be
  // allowed back in, even if the defaults change in a later DOMPurify release.
  return DOMPurify.sanitize(html, {
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
  });
}
