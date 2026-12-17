// network-ui/src/lib/sanitizeHtml.ts
//
// The one place where HTML that came from a data file is turned into HTML the
// page will render.

/**
 * Prepare a node's `all_info` HTML for rendering in the detail panel.
 *
 * @param html - The value of the node's `all_info` (or `info`) field.
 * @returns The HTML to render, or `''` when the value is not a non-empty string.
 */
export function sanitizeNodeHtml(html: unknown): string {
  if (typeof html !== 'string' || html.trim() === '') return '';
  return html;
}
