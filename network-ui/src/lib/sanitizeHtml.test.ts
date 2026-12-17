// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { sanitizeNodeHtml } from './sanitizeHtml';

// `all_info` comes from whatever file a viewer drops onto the upload screen,
// and it used to go straight into the page as HTML. These cases are the ways a
// shared file could run code in the viewer's browser.
describe('sanitizeNodeHtml: removes anything that can run code', () => {
  it('drops script elements', () => {
    const out = sanitizeNodeHtml('<b>ok</b><script>alert(1)</script>');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('alert(1)');
    expect(out).toContain('<b>ok</b>');
  });

  it('drops event-handler attributes', () => {
    const out = sanitizeNodeHtml('<img src="a.jpg" onerror="alert(1)"><span onclick="x()">t</span>');
    expect(out).not.toMatch(/onerror|onclick/i);
  });

  it('drops javascript: links', () => {
    const out = sanitizeNodeHtml('<a href="javascript:alert(1)">click</a>');
    expect(out).not.toMatch(/javascript:/i);
  });

  it('drops iframes', () => {
    const out = sanitizeNodeHtml('<iframe src="https://example.com"></iframe><p>text</p>');
    expect(out).not.toContain('<iframe');
    expect(out).toContain('<p>text</p>');
  });
});

describe('sanitizeNodeHtml: keeps the pipeline formatting', () => {
  it('keeps bold, italic, spans, paragraphs, lists and line breaks', () => {
    const html = '<p><b>Bold</b> <i>it</i> <span style="color:red">red</span><br></p><ul><li>one</li></ul>';
    const out = sanitizeNodeHtml(html);
    for (const tag of ['<p>', '<b>', '<i>', '<span', '<br>', '<ul>', '<li>']) {
      expect(out).toContain(tag);
    }
  });

  it('keeps an image with an http(s) or relative source', () => {
    expect(sanitizeNodeHtml('<img src="https://example.com/a.jpg">')).toContain('src="https://example.com/a.jpg"');
    expect(sanitizeNodeHtml('<img src="images/a.jpg">')).toContain('src="images/a.jpg"');
  });
});

describe('sanitizeNodeHtml: input that is not usable HTML', () => {
  it('returns an empty string for empty or non-string input', () => {
    expect(sanitizeNodeHtml('')).toBe('');
    expect(sanitizeNodeHtml(null)).toBe('');
    expect(sanitizeNodeHtml(undefined)).toBe('');
    expect(sanitizeNodeHtml(42)).toBe('');
    expect(sanitizeNodeHtml({ html: '<b>x</b>' })).toBe('');
  });
});
