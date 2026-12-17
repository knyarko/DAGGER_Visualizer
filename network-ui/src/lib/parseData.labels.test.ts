import { describe, expect, it } from 'vitest';
import { buildDaggerIndex, MESSAGE_LABEL_MAX, messageHeadline, nodeDisplayLabel } from './parseData';
import type { DaggerGraph } from '../types';

// A small Graph_Viz shaped like the Ukraine file: one category, one message
// (CLUSTER) placed under it, and two triplets drawn from that message.
function graph(msgText: unknown, clusterLabel = '01M4FD92RMQ0KH089CC90RAGZ5'): DaggerGraph {
  return {
    nodes: [
      { node: 'military_operations', label: 'Military Operations', hierarchy: 'H000', tier: 0 },
      {
        node: '01m4fd92rmq0kh089cc90ragz5_0001', label: clusterLabel, hierarchy: 'CLUSTER',
        cluster_id: '01M4FD92RMQ0KH089CC90RAGZ5', category: 'Military Operations',
      },
      {
        node: '01m4g9ypt68mb6spegrhs90qt9_0001', label: 'Ukrainian armed forces → control → 80% of Irpin',
        hierarchy: 'TRIPLET', triplet_id: '01M4G9YPT68MB6SPEGRHS90QT9',
        cluster_id: '01M4FD92RMQ0KH089CC90RAGZ5', msg_text: msgText,
      },
      {
        node: '01m4g9ypt68mb6spegrhs90qta_0001', label: 'Russian forces → shelled → residential area of Irpin',
        hierarchy: 'TRIPLET', triplet_id: '01M4G9YPT68MB6SPEGRHS90QTA',
        cluster_id: '01M4FD92RMQ0KH089CC90RAGZ5', msg_text: msgText,
      },
    ],
    edges: [{ source: 'a', target: 'b', hierarchy_link: 'TRIPLET_to_CLUSTER' }],
  } as unknown as DaggerGraph;
}

const CLUSTER = '01m4fd92rmq0kh089cc90ragz5_0001';

describe('message (CLUSTER) labels', () => {
  it('uses the first line of the message text as the label', () => {
    const idx = buildDaggerIndex(graph(
      'Kyiv suburb Irpin now 80% under Ukrainian control, mayor says\nOleksandr Markushyn, mayor of…'));
    expect(idx.labelById.get(CLUSTER)).toBe('Kyiv suburb Irpin now 80% under Ukrainian control, mayor says');
  });

  it('skips blank leading lines and collapses whitespace', () => {
    const idx = buildDaggerIndex(graph('\n   \n  Shelling   continues\tin  Irpin  \nbody'));
    expect(idx.labelById.get(CLUSTER)).toBe('Shelling continues in Irpin');
  });

  it('cuts a long headline to 80 characters ending in an ellipsis', () => {
    const long = 'word '.repeat(40).trim();
    const label = buildDaggerIndex(graph(long)).labelById.get(CLUSTER)!;
    expect(label.length).toBeLessThanOrEqual(80);
    expect(label.endsWith('…')).toBe(true);
  });

  it("keeps the pipeline's label when no triplet carries message text", () => {
    expect(buildDaggerIndex(graph('')).labelById.get(CLUSTER)).toBe('01M4FD92RMQ0KH089CC90RAGZ5');
    expect(buildDaggerIndex(graph(undefined)).labelById.get(CLUSTER)).toBe('01M4FD92RMQ0KH089CC90RAGZ5');
    expect(buildDaggerIndex(graph(42)).labelById.get(CLUSTER)).toBe('01M4FD92RMQ0KH089CC90RAGZ5');
  });
});

describe('triplet and category labels are unchanged', () => {
  it('keeps the triplet statement and the category name', () => {
    const idx = buildDaggerIndex(graph('Headline\nbody'));
    expect(idx.labelById.get('01m4g9ypt68mb6spegrhs90qt9_0001')).toBe('Ukrainian armed forces → control → 80% of Irpin');
    expect(idx.labelById.get('military_operations')).toBe('Military Operations');
  });
});

describe('nodeDisplayLabel', () => {
  const labels = new Map([['military_operations', 'Military Operations']]);

  it('returns the label for a known id', () => {
    expect(nodeDisplayLabel(labels, 'military_operations')).toBe('Military Operations');
  });

  it('falls back to the id when there is no label or no label map', () => {
    expect(nodeDisplayLabel(labels, 'unknown_id')).toBe('unknown_id');
    expect(nodeDisplayLabel(null, 'unknown_id')).toBe('unknown_id');
  });
});

// QA round 1.
describe('messageHeadline edge cases', () => {
  it('never splits a character made of two code units at the cut (DEF-T1.4-1)', () => {
    // 78 letters then emoji: a cut by code units would keep only half the emoji.
    const text = 'a'.repeat(78) + '😀😀😀 more';
    const label = messageHeadline(text)!;
    expect(label.endsWith('…')).toBe(true);
    expect(Array.from(label).length).toBeLessThanOrEqual(MESSAGE_LABEL_MAX);
    // No unpaired surrogate anywhere in the label.
    expect(label).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  });

  it('treats a line of invisible characters as blank (DEF-T1.4-2)', () => {
    expect(messageHeadline('​‌‍﻿\nReal headline')).toBe('Real headline');
    expect(messageHeadline('​ ⁠')).toBeNull();
  });
});

// QA round 2 (DEF-T1.4-3).
describe('messageHeadline keeps real text intact', () => {
  it('keeps joiners inside real text', () => {
    const family = '\u{1F468}‍\u{1F469}‍\u{1F467}'; // one family emoji
    expect(messageHeadline(`${family} reunited in Lviv`)).toBe(`${family} reunited in Lviv`);
    const persian = 'می‌خواهم';                         // ZWNJ is part of the word
    expect(messageHeadline(persian)).toBe(persian);
  });

  it('treats every invisible-only line as blank', () => {
    for (const ch of ['⁡', '­', 'ㅤ', '‎', '‏', '᠎', 'ᅟ', 'ﾠ']) {
      expect(messageHeadline(`${ch}${ch}\nReal headline`)).toBe('Real headline');
    }
  });

  it('never splits a flag or family emoji at the cut', () => {
    const flag = '\u{1F1FA}\u{1F1E6}'; // 🇺🇦
    for (let pad = 75; pad <= 80; pad++) {
      const label = messageHeadline('a'.repeat(pad) + flag.repeat(4))!;
      const body = label.endsWith('…') ? label.slice(0, -1) : label;
      const tail = body.slice(pad);
      // Whatever follows the padding is whole flags only.
      expect(tail.length % flag.length).toBe(0);
    }
  });
});

// QA round 3 (DEF-T1.4-4).
it('treats lines of combining grapheme joiners or Braille blanks as blank', () => {
  expect(messageHeadline('͏͏\nReal headline')).toBe('Real headline');
  expect(messageHeadline('⠀ ⠀\nReal headline')).toBe('Real headline');
});
