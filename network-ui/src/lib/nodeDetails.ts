// network-ui/src/lib/nodeDetails.ts
//
// What the selection panel says about a DAGGER node.
//
// The panel used to render only the legacy `all_info` HTML blob. The current
// pipeline (graph_viz.py) does not write that field; it writes the triplet's
// parts as separate fields instead. So for every Ukraine triplet the panel said
// "No additional info for this node" while the file held the statement, its
// confidence, the justification, both category lists, an assessment and the
// source message. This module turns those fields into display-ready sections.
//
// It is pure (no React, no DOM) so every rule below is unit-tested, and the
// panel only has to draw what it is given.

import type { DaggerNode } from '../types';
import { isCategoryNode, isClusterNode, isTripletNode } from './parseData';

/** The body of one panel section. */
export type DetailBody =
  | { type: 'text'; text: string }
  | { type: 'chips'; items: string[] }
  | { type: 'fields'; rows: [string, string][] };

/** One titled block of the selection panel. */
export interface DetailSection {
  heading: string;
  body: DetailBody;
}

/**
 * The assessment fields of `eti_message`, in display order, with their labels.
 * `timestamp` is left out on purpose: in DAGGER data it records when the
 * message was accessed, not when the event happened, and showing it beside the
 * event would invite exactly that misreading. `uoi_value` is folded into the
 * UOI assessment row instead of getting a row of its own.
 */
const ASSESSMENT_FIELDS: [key: string, label: string][] = [
  ['recommendation', 'Recommendation'],
  ['taxonomy', 'Taxonomy'],
  ['uoi_assessment', 'UOI assessment'],
  ['combat_element', 'Combat element'],
  ['source', 'Source'],
  ['justification', 'Assessment note'],
];

/**
 * A value as display text, or null when there is nothing a reader should see.
 * Strings are trimmed, finite numbers and booleans are printed, and arrays are
 * joined from their own displayable items. Objects, null, undefined and blank
 * strings all return null, which is what keeps "undefined", "null" and
 * "[object Object]" out of the panel.
 */
function displayText(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() === '' ? null : value.trim();
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) {
    const items = value.map(displayText).filter((item): item is string => item !== null);
    return items.length > 0 ? items.join(', ') : null;
  }
  return null;
}

/** The displayable items of a list field, or [] when it is not a list. */
function displayItems(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(displayText).filter((item): item is string => item !== null);
}

/** `combat_element` → `Combat element`. */
function readableKey(key: string): string {
  const words = key.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Confidence as a percentage when it is a 0–1 score (`0.95` → `95%`).
 * Anything else that is still displayable (a label such as `high`, or a score
 * already on another scale) is shown as given rather than guessed at.
 */
function confidenceText(value: unknown): string | null {
  // Some files store the score as text ("0.9"); read it as the number it is.
  const score = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 1) {
    return `${Math.round(score * 100)}%`;
  }
  return displayText(value);
}

/** Add a fields section if at least one row survived. */
function pushFields(sections: DetailSection[], heading: string, rows: [string, string | null][]): void {
  const kept = rows.filter((row): row is [string, string] => row[1] !== null);
  if (kept.length > 0) sections.push({ heading, body: { type: 'fields', rows: kept } });
}

/** Add a text section if the value is displayable. */
function pushText(sections: DetailSection[], heading: string, text: string | null): void {
  if (text !== null) sections.push({ heading, body: { type: 'text', text } });
}

/** Add a chips section if the list has at least one displayable item. */
function pushChips(sections: DetailSection[], heading: string, value: unknown): void {
  const items = displayItems(value);
  if (items.length > 0) sections.push({ heading, body: { type: 'chips', items } });
}

/**
 * The panel sections for a node, in reading order. A section, and a row within
 * one, appears only when its field holds something displayable.
 *
 * - **Triplet:** Statement, Confidence, Justification, Attributes, Triplet
 *   categories, Relationship categories, Assessment, Event, Source message.
 * - **Message (CLUSTER):** one Message section with its headline, category
 *   and number of triplets.
 * - **Category:** one Category section with its name, tier, and an
 *   "Unconverged" row when the pipeline marked it `misc`.
 *
 * @param node - The DAGGER node, or undefined when the id is not in the index.
 * @param displayLabel - The label shown for the node. For a message this is the
 *   headline that `buildDaggerIndex` derived from its message text.
 * @returns The sections to render; `[]` for a missing or unrecognised node.
 */
export function daggerNodeDetails(node: DaggerNode | undefined | null, displayLabel: string): DetailSection[] {
  const sections: DetailSection[] = [];
  if (!node) return sections;

  if (isTripletNode(node)) {
    pushFields(sections, 'Statement', [
      ['Subject', displayText(node.subject)],
      ['Predicate', displayText(node.predicate)],
      ['Object', displayText(node.object)],
    ]);
    pushText(sections, 'Confidence', confidenceText(node.confidence));
    pushText(sections, 'Justification', displayText(node.justification));

    const attributes = node.attributes;
    if (attributes && typeof attributes === 'object' && !Array.isArray(attributes)) {
      // An attribute with a blank name has nothing to label its row with, so it
      // is left out. So is a value with no displayable text, such as a nested
      // object: printing it would mean "[object Object]" or raw JSON.
      pushFields(sections, 'Attributes', Object.entries(attributes)
        .filter(([key]) => key.trim() !== '')
        .map(([key, value]) => [readableKey(key), displayText(value)]));
    }

    pushChips(sections, 'Triplet categories', node.triplet_categories);
    pushChips(sections, 'Relationship categories', node.relationship_category);

    const eti = node.eti_message;
    if (eti && typeof eti === 'object' && !Array.isArray(eti)) {
      pushFields(sections, 'Assessment', ASSESSMENT_FIELDS.map(([key, label]) => {
        const text = displayText(eti[key]);
        if (key === 'uoi_assessment' && text !== null) {
          const score = displayText(eti.uoi_value);
          return [label, score !== null ? `${text} (${score})` : text];
        }
        return [label, text];
      }));
    }

    pushText(sections, 'Event', displayText(node.event_name));
    pushText(sections, 'Source message', displayText(node.msg_text));
    return sections;
  }

  if (isClusterNode(node)) {
    pushFields(sections, 'Message', [
      ['Headline', displayText(displayLabel)],
      ['Category', displayText(node.category)],
      ['Triplets', displayText(node.triplet_count)],
    ]);
    return sections;
  }

  if (isCategoryNode(node)) {
    pushFields(sections, 'Category', [
      ['Name', displayText(displayLabel)],
      ['Tier', displayText(node.tier)],
      ['Unconverged', node.misc === true ? 'Yes' : null],
    ]);
    return sections;
  }

  return sections;
}
