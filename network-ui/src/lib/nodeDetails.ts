// network-ui/src/lib/nodeDetails.ts
//
// What the selection panel says about a DAGGER node.

import type { DaggerNode } from '../types';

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
 * The panel sections for a node, in reading order.
 *
 * @param node - The DAGGER node, or undefined when the id is not in the index.
 * @param displayLabel - The label shown for the node.
 */
export function daggerNodeDetails(node: DaggerNode | undefined | null, displayLabel: string): DetailSection[] {
  void node;
  void displayLabel;
  return [];
}
