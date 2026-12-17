import { useCallback, useEffect, useMemo, useRef } from 'react';
import * as d3 from 'd3';
import type { FieldInfo } from '../../lib/parseData';
import type { VisualMapping } from '../../lib/mapping';
import { DEGREE_IN, DEGREE_OUT, DEGREE_TOTAL, isDegreeSentinel } from '../../lib/mapping';
import { fitTransform, nodeBounds, orderForDrawing } from '../../lib/graphView';

/** How far the canvas can zoom out and in. Shared by the zoom behaviour and the
 *  fit-to-view, so a fit never lands on a scale the viewer could not reach. */
const ZOOM_EXTENT: [number, number] = [0.1, 8];
/** Space left around the graph when it is fitted to the canvas, in pixels. */
const FIT_PADDING = 40;

/**
 * Which tier of the DAGGER hierarchy a node belongs to. Supplied per node id by
 * `DataExplorer` from the loader's index (`isTripletNode` / `isClusterNode` /
 * `isCategoryNode`) — this component never re-derives it from a field name.
 */
export type DaggerNodeKind = 'triplet' | 'cluster' | 'category';

/**
 * AA052 — the image thumbnail one node shows in its hover tooltip.
 *
 * Rusty: "I do want an image hover. And of course it will have the blur for it
 * as well."
 *
 * IMAGE ONLY. The tooltip is an HTML surface with `pointer-events: none` that
 * is cleared on `mouseout`, so an `<audio controls>` or a `<video controls`
 * in it could never be operated and a reveal button in it could never be
 * clicked. Dana established that in sprint 1 and nothing has changed. A node
 * with no image — a cluster, a category, an audio-only triplet — is simply
 * absent from the map and gets the tooltip exactly as it was before AA052.
 *
 * `DataExplorer` fills this in, because only it holds the DAGGER index, the
 * reveal threshold, the Hide All / Reveal All override and the panel's per-node
 * reveal. This component paints what it is handed and decides nothing about
 * concealment — there is no second copy of that rule here to drift from
 * `NodeMedia`'s.
 */
export interface NodeTooltipDetail {
  label: string;
  value: string;
}

export interface NodeThumbnail {
  /** Every address to try, in configured-root order, from the same joiner the
   *  media card uses (`mediaCandidates` in `lib/mediaConfig.ts`). The first that
   *  loads wins; when all of them fail there is no thumbnail. */
  urls: string[];
  /** Conceal it — by `NodeMedia`'s own `isRecordConcealed`, never by a rule
   *  restated here. True means the viewer has not chosen to look at this
   *  record, so the thumbnail is blurred and covered exactly as the panel's
   *  media element is. See `lib/contentBlur.ts`. */
  concealed: boolean;
}

interface Props {
  rows: Record<string, unknown>[];
  fields: FieldInfo[];
  mapping: VisualMapping;
  selectedNode: string | null;
  onNodeClick: (id: string | null) => void;
  /** When non-null, dim every node whose id is not in this set. */
  highlightedNodes?: Set<string> | null;
  /** When non-null, mark these "src|||tgt" edges as the active chain (cyan). */
  highlightedEdgeKeys?: Set<string> | null;
  /** When non-null, per-node timeline opacity (0..1) keyed by node id. Nodes
   *  absent from the map (or the whole map being null) are treated as opacity 1. */
  nodeOpacity?: Map<string, number> | null;
  /**
   * node id → display text. When a node id is present here its label is drawn
   * and shown in the tooltip instead of the raw id; ids absent from the map (or
   * a null map) keep rendering the id exactly as before.
   *
   * This is how a DAGGER triplet reads `subject → predicate → object` instead
   * of `01m26bdkvb8nme84khpcqzrmqs_0001`. It is supplied only for files the
   * loader detected as DAGGER-shaped, so every other dataset is unchanged.
   * The graph is still keyed, joined, filtered and selected BY ID — this is
   * presentation only, and two nodes sharing a label stay two nodes.
   */
  nodeLabels?: Map<string, string> | null;
  /**
   * Names what the canvas is showing: the chosen array of the loaded file.
   * When it changes, the viewer's zoom from the previous view no longer means
   * anything, so it is dropped and the new view is fitted to the canvas once
   * its first layout settles.
   */
  viewKey?: string | null;
  /**
   * node id → its DAGGER tier, so a triplet, a cluster and a category are three
   * visibly different things (AA047). Supplied only for a DAGGER-detected file;
   * a null map (or an id absent from it) keeps the previous single fill colour,
   * so every other dataset looks exactly as it did.
   *
   * An explicit `mapping.nodeColorField` still wins: colouring by a field is
   * something the viewer asked for on purpose, and the tier colours are the
   * DEFAULT they replace, not an override of a choice.
   */
  nodeKinds?: Map<string, DaggerNodeKind> | null;
  /**
   * Category node id → its depth (H000 → 0, H001 → 1, …). Only category nodes
   * appear; cluster and triplet nodes have no tier and keep the degree size.
   */
  nodeTiers?: Map<string, number> | null;
  /**
   * The node ids to light up in the selection colour: the node actually clicked
   * plus every OTHER VISIBLE node that is the same thing — the same `triplet_id`
   * on a triplet, the same `cluster_id` on a cluster. A cluster placed under
   * three categories is three node ids, and all three light at once.
   *
   * `DataExplorer` decides membership, because only it knows what a filter has
   * pruned. This component just paints what it is handed; ids that are not drawn
   * simply are not here to paint.
   */
  litNodes?: Set<string> | null;
  /**
   * node id → the image thumbnail its hover tooltip shows (AA052), or null for
   * a file that has none — every non-DAGGER dataset, whose tooltips are then
   * byte-for-byte what they were.
   *
   * Read through a ref at hover time rather than from the effect that builds
   * the graph: the concealment in here changes every time the reveal slider
   * moves, and rebuilding the whole simulation on a slider drag would be a
   * much worse bug than the one this prop fixes.
   */
  nodeThumbnails?: Map<string, NodeThumbnail> | null;
  /** Additional DAGGER content to display in each node's hover tooltip. */
  nodeTooltipDetails?: Map<string, NodeTooltipDetail[]> | null;
  /** Multiplier on link distance + charge strength. 1.0 = default packing. */
  spread?: number;
  /** Hide every triplet unless its message cluster is explicitly expanded. */
  hideAllTriplets?: boolean;
  /** Message cluster node ids whose triplets are collapsed. */
  collapsedClusterNodes?: Set<string>;
  /** Message cluster node ids whose triplets are expanded while Hide All is active. */
  expandedClusterNodes?: Set<string>;
  /** Toggle a message cluster's triplets on double-click. */
  onClusterDoubleClick?: (id: string) => void;
  /** Hide every message cluster unless its category is explicitly expanded. */
  hideAllMessages?: boolean;
  /** Category node ids whose message clusters are collapsed. */
  collapsedCategoryNodes?: Set<string>;
  /** Category node ids whose message clusters are expanded while Hide All is active. */
  expandedCategoryNodes?: Set<string>;
  /** Toggle a category's message clusters on double-click. */
  onCategoryDoubleClick?: (id: string, childCategoryIds?: string[]) => void;
  /**
   * Edge label visibility mode.
   *   · 'auto' — show when total edge count ≤ density cap, hide otherwise
   *   · 'on'   — always show (respects density cap warnings but renders anyway)
   *   · 'off'  — never show
   */
  edgeLabelMode?: 'auto' | 'on' | 'off';
}

// Baseline force constants — multiplied by the `spread` prop at render time.
const BASE_LINK_DISTANCE = 70;
const BASE_CHARGE_STRENGTH = -200;

interface Node extends d3.SimulationNodeDatum {
  id: string;
  colorKey: string | null;
  sizeValue: number;
  inDegree: number;
  outDegree: number;
}

interface Link extends d3.SimulationLinkDatum<Node> {
  source: string | Node;
  target: string | Node;
  rawRow: Record<string, unknown>;
  label: string;
  weight: number;
  edgeKey: string;
}

const PALETTE = d3.schemeTableau10;

// ── AA047: the node palette ──────────────────────────────────────────────────
//
// Rusty: "I would also like a color scheme to distinguish between triplets,
// clusters, and categories. […] We already have a blue highlight line when a
// section is clicked. Have the actual selected node turn bright green or yellow
// within that blue highlight."
//
// So there are two independent jobs and one constraint. The KIND colours say
// what a node is; the SELECTION colour says what you clicked and where else that
// same thing appears. Neither may be confusable with the other, and
// neither may be confusable with the cyan-blue this graph already uses for a
// selected node's ring, its edges and its arrowheads.
//
// The hues are therefore kept far apart: rose and purple for the two
// data-bearing tiers, a neutral slate for the category scaffolding above them
// (structure, not content — it should recede), and lime for selection, which is
// the "bright green or yellow" he asked for and sits nowhere near cyan. All
// four are read against the graph's near-black `bg-gray-950` surface, and all
// four keep their contrast against the white node ring.
//
// One place, four names. Nothing below writes a colour literal.
const DAGGER_KIND_FILL: Record<DaggerNodeKind, string> = {
  triplet: '#fb7185',   // rose-400
  cluster: '#c084fc',   // purple-400
  category: '#94a3b8',  // slate-400
};
/** The fill every node had before AA047, and still has when no kind is known. */
const NODE_FILL_DEFAULT = '#60a5fa';
/** The clicked node AND every other visible occurrence of the same thing. */
const SELECTION_FILL = '#a3e635';   // lime-400
/** The existing blue highlight on a clicked section — unchanged, just named. */
const SELECTION_RING = '#06b6d4';
/** The ring every other node wears. */
const NODE_RING = '#fff';

// Node glyphs — shape is independent of node colour and size.
function nodeGlyph(kind: DaggerNodeKind | undefined, radius: number): string {
  const size = radius * 1.15;

  switch (kind) {
    case 'triplet':
      return `M0,${-size} L${size},0 L0,${size} L${-size},0 Z`;

    case 'cluster':
      return `M${-size},${-size} H${size} V${size} H${-size} Z`;

    case 'category': {
      const h = size * 0.866;
      return `M${-size / 2},${-h} L${size / 2},${-h} L${size},0 L${size / 2},${h} L${-size / 2},${h} L${-size},0 Z`;
    }

    default:
      return `M0,${-radius} A${radius},${radius} 0 1,1 0,${radius} A${radius},${radius} 0 1,1 0,${-radius} Z`;
  }
}

// ── AA052: the hover thumbnail ───────────────────────────────────────────────
//
// Small enough to sit inside the tooltip's 420px cap without covering the graph
// it is describing, and large enough to be worth having.
const THUMB_WIDTH = 180;
const THUMB_MAX_HEIGHT = 140;
// The panel conceals with Tailwind's `blur-lg` (16px) over a `bg-gray-950/55`
// scrim. These are those two values, so a concealed thumbnail is concealed to
// exactly the degree a concealed media card is — parity, not an approximation.
const THUMB_BLUR_PX = 16;
const THUMB_SCRIM = 'rgba(2, 6, 23, 0.55)';
// A CSS blur fades to transparent at the element's edge, which would leave a
// legible rim of the original image. Scaling the image up inside a clipped
// frame pushes that rim outside the visible box.
const THUMB_BLUR_SCALE = 1.25;

/**
 * Append one node's image thumbnail to the tooltip, or nothing at all.
 *
 * Built as DOM rather than appended to the tooltip's HTML string, for two
 * reasons that are both about correctness:
 *
 *  1. The `<img>` needs a REAL `onerror` handler to walk the configured roots
 *     in order, the same ordered fallback the media card does. Inline `onerror`
 *     markup inside a `.html()` string is script in a string, next to values
 *     that come out of a data file.
 *  2. A concealed thumbnail must be blurred from its FIRST paint. The blur is
 *     therefore set on the element before `src` is, and an `<img>` with no
 *     `src` paints nothing — so there is no frame in which a concealed image
 *     is on screen unblurred. This is the requirement AA052 is really about,
 *     and it is why the ordering below is not cosmetic.
 *
 * There is no reveal control here, deliberately. Concealed stays concealed in
 * the tooltip; the panel is where a viewer chooses to look.
 */
function appendNodeThumbnail(host: HTMLElement | null, thumb: NodeThumbnail | undefined): void {
  if (!host || !thumb || thumb.urls.length === 0) return;

  const frame = document.createElement('div');
  frame.style.position = 'relative';
  frame.style.marginTop = '6px';
  frame.style.width = `${THUMB_WIDTH}px`;
  frame.style.overflow = 'hidden';
  frame.style.borderRadius = '3px';
  frame.style.background = '#000';

  const img = document.createElement('img');
  img.alt = '';
  img.style.display = 'block';
  img.style.width = '100%';
  img.style.maxHeight = `${THUMB_MAX_HEIGHT}px`;
  img.style.objectFit = 'contain';

  if (thumb.concealed) {
    img.style.filter = `blur(${THUMB_BLUR_PX}px)`;
    img.style.transform = `scale(${THUMB_BLUR_SCALE})`;
  }
  frame.appendChild(img);

  if (thumb.concealed) {
    // The scrim says WHY it is unreadable, so a blurred thumbnail does not read
    // as a broken one — and names the panel as the way out without offering a
    // control that could not be clicked through `pointer-events: none` anyway.
    const scrim = document.createElement('div');
    scrim.style.position = 'absolute';
    scrim.style.left = '0';
    scrim.style.top = '0';
    scrim.style.right = '0';
    scrim.style.bottom = '0';
    scrim.style.display = 'flex';
    scrim.style.alignItems = 'center';
    scrim.style.justifyContent = 'center';
    scrim.style.padding = '4px';
    scrim.style.textAlign = 'center';
    scrim.style.lineHeight = '1.3';
    scrim.style.fontSize = '10px';
    scrim.style.color = '#fcd34d';
    scrim.style.background = THUMB_SCRIM;
    scrim.textContent = 'concealed — reveal it in the panel';
    frame.appendChild(scrim);
  }

  // The ordered fallback, exactly as `MediaItem` does it: the element is the
  // probe, a failed load advances the cursor by one, the cursor only ever moves
  // forward. When every configured root has failed there is no thumbnail to
  // show, so the block removes itself and the tooltip is the one it always was.
  let attempt = 0;
  img.onerror = () => {
    attempt += 1;
    if (attempt < thumb.urls.length) img.src = thumb.urls[attempt];
    else frame.remove();
  };
  // LAST. See (2) above.
  img.src = thumb.urls[0];

  host.appendChild(frame);
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  return String(v);
}

// Tooltips render with .html(), so we must defensively escape values — a
// number of datasets (e.g. the Causal_Links / Relationship_Graph ones) embed
// raw HTML in fields like `info` that would otherwise render unintentionally.
function escapeHTML(s: string): string {
  return s.replace(/[&<>]/g, c => (
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'
  ));
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

// Field names treated as long-form explanatory text — pinned to the top of
// tooltips regardless of column position, and allowed more characters before
// truncation.
const JUSTIFICATION_PATTERNS = [
  'justification', 'rationale', 'reason', 'explanation',
  'description', 'summary', 'note', 'comment',
];

function isJustificationField(name: string): boolean {
  const lower = name.toLowerCase();
  return JUSTIFICATION_PATTERNS.some(p => lower.includes(p));
}

export default function DirectedGraph({
  rows,
  fields,
  mapping,
  selectedNode,
  onNodeClick,
  highlightedNodes = null,
  highlightedEdgeKeys = null,
  nodeOpacity = null,
  nodeLabels = null,
  viewKey = null,
  nodeKinds = null,
  nodeTiers = null,
  litNodes = null,
  nodeThumbnails = null,
  nodeTooltipDetails = null,
  spread = 1.0,
  edgeLabelMode = 'auto',
  hideAllTriplets = false,
  collapsedClusterNodes = new Set<string>(),
  expandedClusterNodes = new Set<string>(),
  onClusterDoubleClick = () => {},
  hideAllMessages = false,
  collapsedCategoryNodes = new Set<string>(),
  expandedCategoryNodes = new Set<string>(),
  onCategoryDoubleClick = () => {},
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  // Stable handle to the running simulation so we can retune forces without
  // rebuilding the whole SVG when the spread slider moves.
  const simRef = useRef<d3.Simulation<Node, Link> | null>(null);
  const nodePositionsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  // ONE zoom behaviour for the component's lifetime. The canvas is rebuilt
  // whenever the graph changes, sometimes twice within a few milliseconds of a
  // load; a behaviour created per rebuild would leave a wheel gesture that is
  // still running on the old one transforming a <g> that has been removed. The
  // shared behaviour applies every transform to whichever <g> is current, and
  // d3's own stored transform (`__zoom` on the <svg>) is the only record of the
  // zoom, so what is drawn and what d3 holds can never disagree.
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const currentGroupRef = useRef<d3.Selection<SVGGElement, unknown, null, undefined> | null>(null);
  // True once this view has been fitted, or the viewer has zoomed or panned it
  // themselves. Until then the view is fitted when its layout settles.
  const viewSettledRef = useRef(false);
  // The viewKey the current zoom belongs to; undefined until the first build.
  const viewKeyRef = useRef<string | null | undefined>(undefined);
  const spreadRef = useRef(spread);
  spreadRef.current = spread;
  // AA052. Same trick as `spreadRef` above, for the same reason: the tooltip
  // handlers are installed once by the effect that builds the graph, and the
  // thumbnails change on every move of the reveal slider and every press of
  // Hide All / Reveal All. Reading them through a ref keeps that a re-render
  // and not a rebuild of the simulation — and keeps the CURRENT concealment in
  // force at the moment of the hover, which is the whole safety requirement.
  const thumbnailsRef = useRef(nodeThumbnails);
  const tooltipDetailsRef = useRef(nodeTooltipDetails);
  tooltipDetailsRef.current = nodeTooltipDetails;
  // Written in an effect, not during render: React forbids the second, and an
  // effect is early enough regardless — it runs on commit, before any hover
  // the new value has to answer for.
  useEffect(() => {
    thumbnailsRef.current = nodeThumbnails;
  }, [nodeThumbnails]);

  const fieldsByName = useMemo(() => new Map(fields.map(f => [f.name, f])), [fields]);

  const graph = useMemo(() => {
    const { sourceField, targetField, nodeColorField, nodeSizeField, edgeLabelField, edgeWeightField } = mapping;
    const nodeMap = new Map<string, Node>();
    const links: Link[] = [];

    const colorFieldInfo = nodeColorField ? fieldsByName.get(nodeColorField) : undefined;
    const sizeIsDegree = isDegreeSentinel(nodeSizeField);
    const sizeFieldInfo = !sizeIsDegree && nodeSizeField ? fieldsByName.get(nodeSizeField) : undefined;
    const weightFieldInfo = edgeWeightField ? fieldsByName.get(edgeWeightField) : undefined;

    for (const row of rows) {
      const src = row[sourceField];
      const tgt = row[targetField];
      if (src === null || src === undefined || src === '') continue;
      if (tgt === null || tgt === undefined || tgt === '') continue;
      const srcId = String(src);
      const tgtId = String(tgt);

      const ensure = (id: string, row: Record<string, unknown>) => {
        let n = nodeMap.get(id);
        if (!n) {
          n = {
            id,
            colorKey: colorFieldInfo ? (row[colorFieldInfo.name] != null ? String(row[colorFieldInfo.name]) : null) : null,
            sizeValue: 0,
            inDegree: 0,
            outDegree: 0,
          };
          nodeMap.set(id, n);
        }
        return n;
      };
      const srcNode = ensure(srcId, row);
      const tgtNode = ensure(tgtId, row);
      srcNode.outDegree += 1;
      tgtNode.inDegree += 1;

      // Track size value for source if numeric; sum across rows
      if (sizeFieldInfo && sizeFieldInfo.type === 'number') {
        const v = Number(row[sizeFieldInfo.name]);
        if (Number.isFinite(v)) srcNode.sizeValue += v;
      }

      const label = edgeLabelField ? fmt(row[edgeLabelField]) : '';
      let weight = 1;
      if (weightFieldInfo && weightFieldInfo.type === 'number') {
        const v = Number(row[weightFieldInfo.name]);
        if (Number.isFinite(v)) weight = v;
      }

      links.push({
        source: srcId,
        target: tgtId,
        rawRow: row,
        label,
        weight,
        edgeKey: `${srcId}|||${tgtId}`,
      });
    }

    // Resolve sizeValue based on mapping mode:
    //   · numeric field selected → already summed above
    //   · degree sentinel selected → use in/out/total degree
    //   · nothing selected → fall back to total degree (better than 0)
    if (!sizeFieldInfo || sizeFieldInfo.type !== 'number') {
      const mode = sizeIsDegree ? nodeSizeField : DEGREE_TOTAL;
      for (const n of nodeMap.values()) {
        if (mode === DEGREE_IN) n.sizeValue = n.inDegree;
        else if (mode === DEGREE_OUT) n.sizeValue = n.outDegree;
        else n.sizeValue = n.inDegree + n.outDegree;
      }
    }

    return { nodes: Array.from(nodeMap.values()), links };
  }, [rows, mapping, fieldsByName]);

  const displayGraph = useMemo(() => {
    const hiddenMessages = new Set<string>();
    const hiddenTriplets = new Set<string>();

    if (hideAllMessages) {
      for (const node of graph.nodes) {
        if (nodeKinds?.get(node.id) === 'cluster') hiddenMessages.add(node.id);
      }
    }

    // A collapsed category hides every descendant tier. When it is expanded,
    // its direct child categories can remain visible while their own children
    // stay collapsed, allowing the hierarchy to open one level at a time.
    const categoryChildren = new Map<string, Set<string>>();
    const categoryDescendants = new Map<string, Set<string>>();
    for (const link of graph.links) {
      const sourceId = typeof link.source === 'string' ? link.source : link.source.id;
      const targetId = typeof link.target === 'string' ? link.target : link.target.id;
      if (nodeKinds?.get(sourceId) === 'category' && nodeKinds?.get(targetId) === 'category') {
        if (!categoryChildren.has(sourceId)) categoryChildren.set(sourceId, new Set());
        categoryChildren.get(sourceId)!.add(targetId);
      }
    }
    const hideCategoryDescendants = (rootId: string) => {
      const pending = [...(categoryChildren.get(rootId) ?? [])];
      const visited = new Set<string>();
      visited.add(rootId);
      while (pending.length) {
        const childId = pending.pop()!;
        if (visited.has(childId)) continue;
        visited.add(childId);
        if (nodeKinds?.get(childId) === 'category') {
          hiddenMessages.add(childId);
          pending.push(...(categoryChildren.get(childId) ?? []));
        }
      }
      for (const link of graph.links) {
        const sourceId = typeof link.source === 'string' ? link.source : link.source.id;
        const targetId = typeof link.target === 'string' ? link.target : link.target.id;
        if (visited.has(sourceId) && nodeKinds?.get(targetId) === 'cluster') hiddenMessages.add(targetId);
        if (visited.has(targetId) && nodeKinds?.get(sourceId) === 'cluster') hiddenMessages.add(sourceId);
      }
      for (const clusterId of hiddenMessages) {
        if (nodeKinds?.get(clusterId) !== 'cluster') continue;
        for (const link of graph.links) {
          const sourceId = typeof link.source === 'string' ? link.source : link.source.id;
          const targetId = typeof link.target === 'string' ? link.target : link.target.id;
          if (sourceId === clusterId && nodeKinds?.get(targetId) === 'triplet') hiddenTriplets.add(targetId);
          if (targetId === clusterId && nodeKinds?.get(sourceId) === 'triplet') hiddenTriplets.add(sourceId);
        }
      }
    };
    for (const id of collapsedCategoryNodes) hideCategoryDescendants(id);

    for (const link of graph.links) {
      const sourceId = typeof link.source === 'string' ? link.source : link.source.id;
      const targetId = typeof link.target === 'string' ? link.target : link.target.id;
      const sourceKind = nodeKinds?.get(sourceId);
      const targetKind = nodeKinds?.get(targetId);

      if (sourceKind === 'category' && targetKind === 'cluster') {
        if (hideAllMessages && expandedCategoryNodes.has(sourceId)) hiddenMessages.delete(targetId);
        if (!hideAllMessages && collapsedCategoryNodes.has(sourceId)) hiddenMessages.add(targetId);
      }
      if (targetKind === 'category' && sourceKind === 'cluster') {
        if (hideAllMessages && expandedCategoryNodes.has(targetId)) hiddenMessages.delete(sourceId);
        if (!hideAllMessages && collapsedCategoryNodes.has(targetId)) hiddenMessages.add(sourceId);
      }
    }

    if (hideAllTriplets) {
      for (const node of graph.nodes) {
        if (nodeKinds?.get(node.id) === 'triplet') hiddenTriplets.add(node.id);
      }

      for (const link of graph.links) {
        const sourceId = typeof link.source === 'string' ? link.source : link.source.id;
        const targetId = typeof link.target === 'string' ? link.target : link.target.id;
        if (!hiddenMessages.has(sourceId) && expandedClusterNodes.has(sourceId) && nodeKinds?.get(targetId) === 'triplet') {
          hiddenTriplets.delete(targetId);
        }
        if (!hiddenMessages.has(targetId) && expandedClusterNodes.has(targetId) && nodeKinds?.get(sourceId) === 'triplet') {
          hiddenTriplets.delete(sourceId);
        }
      }
    } else {
      for (const link of graph.links) {
        const sourceId = typeof link.source === 'string' ? link.source : link.source.id;
        const targetId = typeof link.target === 'string' ? link.target : link.target.id;
        if (collapsedClusterNodes.has(sourceId) && nodeKinds?.get(targetId) === 'triplet') {
          hiddenTriplets.add(targetId);
        }
        if (collapsedClusterNodes.has(targetId) && nodeKinds?.get(sourceId) === 'triplet') {
          hiddenTriplets.add(sourceId);
        }
      }
    }

    for (const link of graph.links) {
      const sourceId = typeof link.source === 'string' ? link.source : link.source.id;
      const targetId = typeof link.target === 'string' ? link.target : link.target.id;
      if (hiddenMessages.has(sourceId) && nodeKinds?.get(targetId) === 'triplet') hiddenTriplets.add(targetId);
      if (hiddenMessages.has(targetId) && nodeKinds?.get(sourceId) === 'triplet') hiddenTriplets.add(sourceId);
    }

    if (hiddenMessages.size === 0 && hiddenTriplets.size === 0) return graph;

    const nodes = graph.nodes.filter(node => !hiddenMessages.has(node.id) && !hiddenTriplets.has(node.id));
    const links = graph.links.filter(link => {
      const sourceId = typeof link.source === 'string' ? link.source : link.source.id;
      const targetId = typeof link.target === 'string' ? link.target : link.target.id;
      return !hiddenMessages.has(sourceId) && !hiddenMessages.has(targetId) && !hiddenTriplets.has(sourceId) && !hiddenTriplets.has(targetId);
    });

    return { nodes, links };
  }, [graph, nodeKinds, hideAllTriplets, collapsedClusterNodes, expandedClusterNodes, hideAllMessages, collapsedCategoryNodes, expandedCategoryNodes]);

  // Build color scale once per change in graph
  const colorScale = useMemo(() => {
    if (!mapping.nodeColorField) return null;
    const keys = Array.from(new Set(graph.nodes.map(n => n.colorKey).filter((v): v is string => v != null)));
    return d3.scaleOrdinal<string, string>().domain(keys).range(PALETTE);
  }, [graph.nodes, mapping.nodeColorField]);

  // A node's colour when it is NOT lit by the selection (AA047). Precedence:
  //   1. an explicit `nodeColorField` mapping — the viewer asked for that
  //   2. the node's DAGGER tier, when the loader detected one
  //   3. the flat default every dataset had before this sprint
  // Shared by the build effect and the selection effect so a node repaints to
  // exactly the colour it started with when it stops being lit.
  const nodeFill = useCallback((id: string, colorKey: string | null): string => {
    if (colorScale && colorKey != null) return colorScale(colorKey);
    const kind = nodeKinds?.get(id);
    return kind ? DAGGER_KIND_FILL[kind] : NODE_FILL_DEFAULT;
  }, [colorScale, nodeKinds]);

  const sizeScale = useMemo(() => {
    const max = d3.max(graph.nodes, n => n.sizeValue) ?? 1;
    return d3.scaleSqrt().domain([0, Math.max(max, 1)]).range([6, 30]);
  }, [graph.nodes]);

  // Category nodes are sized by hierarchy depth instead of degree: a category
  // that owns subcategories reads bigger than the ones it owns. The top level
  // differs per file (H003 in one, H023 in another), so the ramp is derived
  // from the levels actually present rather than from a fixed table. It starts
  // at the degree scale's ceiling, so no category is ever smaller than a leaf.
  const nodeRadius = useMemo(() => {
    const present = graph.nodes
      .map(n => nodeTiers?.get(n.id))
      .filter((t): t is number => t !== undefined);
    const maxTier = present.length ? Math.max(...present) : 0;

    const FLOOR = 30; // top of the degree scale's range
    const CEIL = 76;
    const step = maxTier > 0 ? (CEIL - FLOOR) / maxTier : 0;

    return (n: Node) => {
      const tier = nodeTiers?.get(n.id);
      if (tier === undefined) return sizeScale(n.sizeValue);
      return FLOOR + step * tier;
    };
  }, [graph.nodes, nodeTiers, sizeScale]);

  const weightScale = useMemo(() => {
    const max = d3.max(graph.links, l => l.weight) ?? 1;
    return d3.scaleLinear().domain([0, Math.max(max, 1)]).range([0.5, 6]);
  }, [graph.links]);

  // Main render
  useEffect(() => {
    if (!svgRef.current) return;
    const svg = d3.select(svgRef.current);
    const width = svgRef.current.clientWidth;
    const height = svgRef.current.clientHeight;

    svg.selectAll('*').remove();

    // Arrow markers.
    // refX = 0 anchors the BACK of the arrowhead to the line endpoint, so the
    // arrowhead extends FORWARD from where the line ends. We shorten the line
    // by ARROW_LEN below so the arrowhead's tip lands right at the target
    // circle's perimeter — gives a clean "line → arrowhead → node" look
    // instead of an arrowhead pasted on top of the line.
    // `userSpaceOnUse` keeps them a constant pixel size regardless of stroke width.
    const ARROW_LEN = 10;
    const ARROW_HALF = 3.5;
    const defs = svg.append('defs');
    defs.append('marker')
      .attr('id', 'arrow')
      .attr('viewBox', `0 -${ARROW_HALF} ${ARROW_LEN} ${ARROW_HALF * 2}`)
      .attr('refX', 0)
      .attr('refY', 0)
      .attr('markerUnits', 'userSpaceOnUse')
      .attr('markerWidth', ARROW_LEN)
      .attr('markerHeight', ARROW_HALF * 2)
      .attr('orient', 'auto')
      .append('path')
      .attr('d', `M0,-${ARROW_HALF}L${ARROW_LEN},0L0,${ARROW_HALF}z`)
      .attr('fill', '#9ca3af');

    defs.append('marker')
      .attr('id', 'arrow-selected')
      .attr('viewBox', `0 -${ARROW_HALF + 0.5} ${ARROW_LEN + 1} ${(ARROW_HALF + 0.5) * 2}`)
      .attr('refX', 0)
      .attr('refY', 0)
      .attr('markerUnits', 'userSpaceOnUse')
      .attr('markerWidth', ARROW_LEN + 1)
      .attr('markerHeight', (ARROW_HALF + 0.5) * 2)
      .attr('orient', 'auto')
      .append('path')
      .attr('d', `M0,-${ARROW_HALF + 0.5}L${ARROW_LEN + 1},0L0,${ARROW_HALF + 0.5}z`)
      .attr('fill', SELECTION_RING);

    const g = svg.append('g');
    currentGroupRef.current = g;

    if (!zoomRef.current) {
      zoomRef.current = d3.zoom<SVGSVGElement, unknown>()
        .scaleExtent(ZOOM_EXTENT)
        .on('zoom', (event) => {
          currentGroupRef.current?.attr('transform', event.transform);
          // A sourceEvent means a person did this (wheel, drag, pinch); the
          // automatic fit has none. The viewer's own view always wins.
          if (event.sourceEvent) viewSettledRef.current = true;
        });
    }
    const zoom = zoomRef.current;
    svg.call(zoom);
    if (viewKeyRef.current !== viewKey) {
      // A different view: its old zoom no longer means anything. Stop any fit
      // still animating, reset d3's stored transform, and fit afresh.
      viewKeyRef.current = viewKey;
      viewSettledRef.current = false;
      svg.interrupt();
      svg.property('__zoom', d3.zoomIdentity);
    }
    // Draw the new <g> at the zoom d3 currently holds.
    g.attr('transform', d3.zoomTransform(svg.node()!).toString());
    // Fit this view once its layout settles (see the 'end' handler below),
    // unless it has already been fitted or the viewer has taken over.
    const fitWhenSettled = !viewSettledRef.current;

    // Reuse the last known position for every node that is still visible.
    // Newly revealed triplets start beside their connected cluster instead of
    // appearing at a random location, so expanding a message feels continuous.
    const previousPositions = nodePositionsRef.current;
    const anchoredNodes: Node[] = [];
    for (const node of displayGraph.nodes) {
      const positionedNode = node as Node & d3.SimulationNodeDatum;
      const previous = previousPositions.get(node.id);
      if (previous) {
        positionedNode.x = previous.x;
        positionedNode.y = previous.y;
        anchoredNodes.push(positionedNode);
        continue;
      }

      for (const link of displayGraph.links) {
        const sourceId = typeof link.source === 'string' ? link.source : link.source.id;
        const targetId = typeof link.target === 'string' ? link.target : link.target.id;
        const otherId = sourceId === node.id ? targetId : targetId === node.id ? sourceId : null;
        if (!otherId) continue;
        const other = previousPositions.get(otherId);
        if (other) {
          positionedNode.x = other.x;
          positionedNode.y = other.y;
          break;
        }
      }
    }

    const initialSpread = spreadRef.current;
    const sim = d3.forceSimulation<Node>(displayGraph.nodes)
      .force('link', d3.forceLink<Node, Link>(displayGraph.links).id(d => d.id).distance(BASE_LINK_DISTANCE * initialSpread).strength(0.5))
      .force('charge', d3.forceManyBody<Node>().strength(BASE_CHARGE_STRENGTH * initialSpread))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('collision', d3.forceCollide<Node>().radius(n => nodeRadius(n) + 4));
    simRef.current = sim;

    // Keep the existing graph visually anchored while newly revealed triplets
    // settle into place. Releasing the anchors after a short transition lets
    // the normal force layout resume without making the whole graph jump.
    let releaseAnchorsTimer: ReturnType<typeof setTimeout> | null = null;
    if (anchoredNodes.length > 0) {
      for (const node of anchoredNodes) {
        const anchoredNode = node as Node & d3.SimulationNodeDatum;
        anchoredNode.fx = anchoredNode.x;
        anchoredNode.fy = anchoredNode.y;
      }
      sim.alpha(0.12).alphaDecay(0.08).restart();
      releaseAnchorsTimer = setTimeout(() => {
        for (const node of anchoredNodes) {
          const anchoredNode = node as Node & d3.SimulationNodeDatum;
          anchoredNode.fx = null;
          anchoredNode.fy = null;
        }
        sim.alpha(0.08).restart();
      }, 450);
    } else {
      sim.alpha(1).restart();
    }

    const linkSel = g.append('g')
      .attr('class', 'links')
      .selectAll<SVGLineElement, Link>('line')
      .data(displayGraph.links)
      .join('line')
      .attr('stroke', '#9ca3af')
      .attr('stroke-opacity', 0.6) // initial; selection effect overrides per-edge
      .attr('stroke-width', l => weightScale(l.weight))
      .attr('marker-end', 'url(#arrow)');

    // Edge labels — drawn at the midpoint and rotated to follow the edge.
    // Visibility is the AND of:
    //   · a label field is mapped and some links actually have text
    //   · mode allows it (auto = density cap, on = always, off = never)
    const EDGE_LABEL_DENSITY_CAP = 500;
   /* Keeping incase conflict: Merge of code segment
      const showEdgeLabels = !!mapping.edgeLabelField &&
      displayGraph.links.some(l => l.label) &&
      displayGraph.links.length <= EDGE_LABEL_DENSITY_CAP;*/
    const labelsAvailable = !!mapping.edgeLabelField && displayGraph.links.some(l => l.label);
    const showEdgeLabels = labelsAvailable && (
      edgeLabelMode === 'on'
        ? true
        : edgeLabelMode === 'off'
          ? false
          : displayGraph.links.length <= EDGE_LABEL_DENSITY_CAP
    );

    const labelSel = showEdgeLabels
      ? g.append('g')
          .attr('class', 'edge-labels')
          .selectAll<SVGTextElement, Link>('text')
          .data(displayGraph.links)
          .join('text')
          .text(l => l.label)
          .attr('text-anchor', 'middle')
          .attr('dy', -3)
          .attr('font-size', 9)
          .attr('fill', '#e5e7eb')
          .attr('paint-order', 'stroke')
          .attr('stroke', '#111827')
          .attr('stroke-width', 3)
          .style('pointer-events', 'none')
          .style('user-select', 'none')
      : null;

    const nodeSel = g.append('g')
      .attr('class', 'nodes')
      .selectAll<SVGGElement, Node>('g')
      // Categories first, so they are painted beneath messages and triplets.
      .data(orderForDrawing(displayGraph.nodes, id => nodeKinds?.get(id)))
      .join('g')
      .style('cursor', 'pointer')
      .on('click', (event, d) => {
        event.stopPropagation();
        onNodeClick(d.id === selectedNode ? null : d.id);
      })
      .on('dblclick', (event, d) => {
        event.stopPropagation();
        if (nodeKinds?.get(d.id) === 'cluster') onClusterDoubleClick(d.id);
        else if (nodeKinds?.get(d.id) === 'category') {
          const childCategoryIds = graph.links.flatMap(link => {
            const sourceId = typeof link.source === 'string' ? link.source : link.source.id;
            const targetId = typeof link.target === 'string' ? link.target : link.target.id;
            if (sourceId === d.id && nodeKinds?.get(targetId) === 'category') return [targetId];
            if (targetId === d.id && nodeKinds?.get(sourceId) === 'category') return [sourceId];
            return [];
          });
          onCategoryDoubleClick(d.id, childCategoryIds);
        }
      })
      .call(
        d3.drag<SVGGElement, Node>()
          .on('start', (event, d) => {
            if (!event.active) sim.alphaTarget(0.3).restart();
            d.fx = d.x;
            d.fy = d.y;
          })
          .on('drag', (event, d) => {
            d.fx = event.x;
            d.fy = event.y;
          })
          .on('end', (event, d) => {
            if (!event.active) sim.alphaTarget(0);
            d.fx = null;
            d.fy = null;
          })
      );

    nodeSel.append('path')
      .attr('d', n => nodeGlyph(nodeKinds?.get(n.id), nodeRadius(n)))
      .attr('fill', n => nodeFill(n.id, n.colorKey))
      .attr('stroke', NODE_RING)
      .attr('stroke-width', 1);

    // Display text for a node id: its label when the loader supplied one,
    // otherwise the id itself — the pre-existing behaviour for every dataset
    // that has no label map.
    const displayLabel = (id: string): string => nodeLabels?.get(id) ?? id;

    nodeSel.append('text')
      .text(n => displayLabel(n.id))
      .attr('text-anchor', 'middle')
      .attr('dy', n => nodeRadius(n) + 11)
      .attr('font-size', 10)
      .attr('fill', '#e5e7eb')
      .attr('paint-order', 'stroke')
      .attr('stroke', '#111827')
      .attr('stroke-width', 3)
      .style('pointer-events', 'none')
      .style('user-select', 'none');

    // Background click clears selection
    svg.on('click', () => onNodeClick(null));

    // Tooltips
    const tooltip = d3.select('body')
      .append('div')
      .style('position', 'absolute')
      .style('visibility', 'hidden')
      .style('background-color', 'rgba(0, 0, 0, 0.9)')
      .style('color', 'white')
      .style('padding', '6px 10px')
      .style('border-radius', '4px')
      .style('font-size', '12px')
      .style('pointer-events', 'none')
      .style('max-width', '420px')
      .style('z-index', '1000');

    nodeSel
      .on('mouseover', (event, d) => {
        // Tooltips render with .html(), so the label is escaped like every
        // other value — it comes from the data file, not from us.
        const lines: string[] = [`<strong>${escapeHTML(displayLabel(d.id))}</strong>`];
        if (mapping.nodeColorField && d.colorKey != null) {
          lines.push(`${mapping.nodeColorField}: ${d.colorKey}`);
        }
        lines.push(`in: ${d.inDegree} · out: ${d.outDegree}`);
        for (const detail of tooltipDetailsRef.current?.get(d.id) ?? []) {
          lines.push(`<strong>${escapeHTML(detail.label)}:</strong> ${escapeHTML(detail.value).replace(/\n/g, '<br/>')}`);
        }
        if (mapping.nodeSizeField && fieldsByName.get(mapping.nodeSizeField)?.type === 'number') {
          lines.push(`${mapping.nodeSizeField}: ${d.sizeValue}`);
        }
        // AA052 — the text first, then the image under it. `.html()` replaces
        // the tooltip's whole contents, so the previous node's thumbnail is
        // gone before this one's is built: a thumbnail cannot outlive the node
        // it belongs to, and a concealed node's cover cannot be left behind
        // over the next node's image.
        tooltip.html(lines.join('<br/>'));
        appendNodeThumbnail(tooltip.node(), thumbnailsRef.current?.get(d.id));
        tooltip.style('visibility', 'visible');
      })
      .on('mousemove', (event) => {
        tooltip.style('top', (event.pageY - 10) + 'px').style('left', (event.pageX + 12) + 'px');
      })
      .on('mouseout', () => tooltip.style('visibility', 'hidden'));

    linkSel
      .on('mouseover', (event, l) => {
        const srcId = typeof l.source === 'string' ? l.source : l.source.id;
        const tgtId = typeof l.target === 'string' ? l.target : l.target.id;
        const lines: string[] = [`<strong>${escapeHTML(srcId)} → ${escapeHTML(tgtId)}</strong>`];
        if (l.label && mapping.edgeLabelField) {
          lines.push(`<em style="color:#9ca3af">${escapeHTML(mapping.edgeLabelField)}:</em> <strong>${escapeHTML(l.label)}</strong>`);
        }
        if (mapping.edgeWeightField) lines.push(`<em style="color:#9ca3af">${escapeHTML(mapping.edgeWeightField)}:</em> ${l.weight}`);

        /* Another merge of code segment */
        //const skip = new Set([mapping.sourceField, mapping.targetField, mapping.edgeLabelField].filter(Boolean) as string[]);
        const skip = new Set([
          mapping.sourceField,
          mapping.targetField,
          mapping.edgeLabelField,
          // Auto-skip "noise" fields common in edge-list JSON:
          //   · <source>_label / <target>_label → redundant display copies of the IDs
          //   · legend_key_id                    → internal index, never user-facing
          `${mapping.sourceField}_label`,
          `${mapping.targetField}_label`,
          'legend_key_id',
        ].filter(Boolean) as string[]);
        const shown = new Set<string>();

        // First pass: pin any justification-like fields with content. These
        // get more characters and an italic label so they stand out.
        for (const f of fields) {
          if (skip.has(f.name) || !isJustificationField(f.name)) continue;
          const v = l.rawRow[f.name];
          if (v === null || v === undefined || v === '') continue;
          const text = truncate(String(v), 400);
          lines.push(`<div style="margin-top:4px"><em style="color:#9ca3af">${escapeHTML(f.name)}:</em><br/>${escapeHTML(text)}</div>`);
          shown.add(f.name);
        }

        // Second pass: fill with other non-empty fields up to a cap
        const MAX_OTHER = 6;
        let count = 0;
        for (const f of fields) {
          if (count >= MAX_OTHER) break;
          if (shown.has(f.name) || skip.has(f.name)) continue;
          const v = l.rawRow[f.name];
          if (v === null || v === undefined || v === '') continue;
          lines.push(`${escapeHTML(f.name)}: ${escapeHTML(truncate(fmt(v), 120))}`);
          count++;
        }

        tooltip.html(lines.join('<br/>')).style('visibility', 'visible');
      })
      .on('mousemove', (event) => {
        tooltip.style('top', (event.pageY - 10) + 'px').style('left', (event.pageX + 12) + 'px');
      })
      .on('mouseout', () => tooltip.style('visibility', 'hidden'));

    sim.on('tick', () => {
      // Stop the line short of the target circle by (radius + arrowhead length + 1px gap).
      // With marker refX=0, the arrowhead starts at the line endpoint and extends forward,
      // so its tip lands ~1px outside the target circle — clean line → arrow → node.
      linkSel
        .attr('x1', l => (l.source as Node).x ?? 0)
        .attr('y1', l => (l.source as Node).y ?? 0)
        .attr('x2', l => {
          const s = l.source as Node;
          const t = l.target as Node;
          const dx = (t.x ?? 0) - (s.x ?? 0);
          const dy = (t.y ?? 0) - (s.y ?? 0);
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const r = nodeRadius(t) + ARROW_LEN + 1;
          // Safety: don't let the line invert when nodes overlap
          const offset = Math.min(r, dist);
          return (t.x ?? 0) - (dx / dist) * offset;
        })
        .attr('y2', l => {
          const s = l.source as Node;
          const t = l.target as Node;
          const dx = (t.x ?? 0) - (s.x ?? 0);
          const dy = (t.y ?? 0) - (s.y ?? 0);
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const r = nodeRadius(t) + ARROW_LEN + 1;
          const offset = Math.min(r, dist);
          return (t.y ?? 0) - (dy / dist) * offset;
        });

      nodeSel.attr('transform', d => `translate(${d.x ?? 0},${d.y ?? 0})`);

      // Position edge labels at the midpoint, rotated to follow the edge.
      // Flip when the natural angle would render text upside-down.
      if (labelSel) {
        labelSel.attr('transform', l => {
          const s = l.source as Node;
          const t = l.target as Node;
          const sx = s.x ?? 0, sy = s.y ?? 0;
          const tx = t.x ?? 0, ty = t.y ?? 0;
          const cx = (sx + tx) / 2;
          const cy = (sy + ty) / 2;
          let angle = Math.atan2(ty - sy, tx - sx) * 180 / Math.PI;
          if (angle > 90 || angle < -90) angle += 180;
          return `translate(${cx},${cy}) rotate(${angle})`;
        });
      }
    });

    if (fitWhenSettled) {
      sim.on('end', () => {
        // The viewer may have zoomed or panned while the layout ran; their
        // view wins over the automatic fit.
        if (viewSettledRef.current) return;
        viewSettledRef.current = true;
        const t = fitTransform(nodeBounds(displayGraph.nodes), width, height, FIT_PADDING, ZOOM_EXTENT);
        svg.transition().duration(400)
          .call(zoom.transform, d3.zoomIdentity.translate(t.x, t.y).scale(t.k));
      });
    }

    return () => {
      if (releaseAnchorsTimer) clearTimeout(releaseAnchorsTimer);
      for (const node of displayGraph.nodes) {
        const positionedNode = node as Node & d3.SimulationNodeDatum;
        if (typeof positionedNode.x === 'number' && typeof positionedNode.y === 'number') {
          nodePositionsRef.current.set(node.id, { x: positionedNode.x, y: positionedNode.y });
        }
      }
      sim.stop();
      simRef.current = null;
      tooltip.remove();
    };
  }, [displayGraph, colorScale, nodeFill, sizeScale, nodeRadius, weightScale, mapping, fields, fieldsByName, onNodeClick, edgeLabelMode, nodeLabels, onClusterDoubleClick, onCategoryDoubleClick, viewKey]); // Kept edgeLabelMode
  // selectedNode handled by a separate effect below to avoid restarting the simulation on selection

  // Spread control — retune the existing simulation's link/charge forces
  // without rebuilding the SVG. Wakes the simulation with a small alpha kick.
  useEffect(() => {
    const sim = simRef.current;
    if (!sim) return;
    const linkForce = sim.force('link') as d3.ForceLink<Node, Link> | undefined;
    const chargeForce = sim.force('charge') as d3.ForceManyBody<Node> | undefined;
    if (linkForce) linkForce.distance(BASE_LINK_DISTANCE * spread);
    if (chargeForce) chargeForce.strength(BASE_CHARGE_STRENGTH * spread);
    sim.alpha(0.3).restart();
  }, [spread]);

  // Selection + chain-highlight rendering (without rebuilding the simulation).
  // Three exclusive cases:
  //   1. chain highlight active (highlightedNodes set, optionally with specific
  //      edges in highlightedEdgeKeys) → dim outside, brighten inside
  //   2. node selected but no chain → highlight direct neighbours (legacy)
  //   3. nothing selected → default neutral palette
  //
  // AA047 rides on top of all three: whatever the case, a node in `litNodes`
  // wears the selection fill and is never dimmed, because the whole point is to
  // see the clicked thing's other occurrences in branches you did not click.
  //
  // `graph` is in the dependency list so this runs again after the build effect
  // rebuilds the SVG. Without it a filter change while a node is selected drew
  // fresh circles with no selection styling at all — the clicked node lost its
  // ring and its lit occurrences went out (B032).
  useEffect(() => {
    if (!svgRef.current) return;
    const svg = d3.select(svgRef.current);

    // Timeline opacity for a node id (1 when timeline off or id undated).
    const timeOpacity = (id: string): number => {
      if (!nodeOpacity) return 1;
      const v = nodeOpacity.get(id);
      return v === undefined ? 1 : v;
    };
    // A node is considered "gone" (fully faded) below this threshold; its
    // edges are then hidden entirely.
    const GONE = 0.02;

    // AA047: is this node the clicked one, or another visible occurrence of the
    // same triplet_id / cluster_id? `DataExplorer` has already excluded anything
    // a filter pruned — "this does not reflect on if the nodes are not visible."
    const isLit = (id: string): boolean => !!litNodes && litNodes.has(id);

    const isLinkInChain = (l: Link): boolean => {
      if (!highlightedEdgeKeys) return false;
      return highlightedEdgeKeys.has(l.edgeKey);
    };
    const nodeInHighlight = (id: string): boolean =>
      !highlightedNodes || highlightedNodes.has(id);
    const linkInHighlight = (l: Link): boolean => {
      if (!highlightedNodes) return true;
      const sId = typeof l.source === 'string' ? l.source : l.source.id;
      const tId = typeof l.target === 'string' ? l.target : l.target.id;
      return highlightedNodes.has(sId) && highlightedNodes.has(tId);
    };
    // Edge timeline opacity = min of endpoints; 0 (hidden) if either is gone.
    const linkTimeOpacity = (l: Link): number => {
      const sId = typeof l.source === 'string' ? l.source : l.source.id;
      const tId = typeof l.target === 'string' ? l.target : l.target.id;
      const so = timeOpacity(sId);
      const to = timeOpacity(tId);
      const m = Math.min(so, to);
      return m < GONE ? 0 : m;
    };

    // The "interactive subnetwork" is wider than the visual highlight: it
    // determines which nodes/edges still respond to hover. In chain mode we
    // reuse the highlight set; in plain node-selection mode we include the
    // selected node plus its direct neighbours (so tooltips work on what
    // you're actually looking at, not on the dense background you're not).
    let interactiveNodes: Set<string> | null = null;
    if (highlightedNodes) {
      interactiveNodes = highlightedNodes;
    } else if (selectedNode) {
      interactiveNodes = new Set<string>([selectedNode]);
      svg.selectAll<SVGLineElement, Link>('g.links line').each(function(l) {
        const sId = typeof l.source === 'string' ? l.source : l.source.id;
        const tId = typeof l.target === 'string' ? l.target : l.target.id;
        if (sId === selectedNode) interactiveNodes!.add(tId);
        else if (tId === selectedNode) interactiveNodes!.add(sId);
      });
    }
    const isNodeInteractive = (id: string): boolean =>
      !interactiveNodes || interactiveNodes.has(id);
    const isLinkInteractive = (l: Link): boolean => {
      if (!interactiveNodes) return true;
      const sId = typeof l.source === 'string' ? l.source : l.source.id;
      const tId = typeof l.target === 'string' ? l.target : l.target.id;
      return interactiveNodes.has(sId) && interactiveNodes.has(tId);
    };

    // Node circles: dim everything outside the focus subnetwork (chain mode
    // OR selected+neighbours in plain selection). When nothing is selected,
    // interactiveNodes is null so all nodes stay at full opacity.
    //
    // AA047 adds the fill: a lit node turns lime, everything else repaints to
    // the colour it would have had anyway (mapped field → tier → default). The
    // clicked node keeps the cyan ring it always had, so it reads as "green
    // INSIDE the blue highlight"; its other occurrences get the same fill and a
    // slightly heavier white ring, which says "same thing, not the one you
    // clicked". A lit node is also never dimmed, or the feature would be
    // invisible in exactly the branches it exists to show.
    svg.selectAll<SVGPathElement, Node>('g.nodes g path')
      .attr('fill', d => isLit(d.id) ? SELECTION_FILL : nodeFill(d.id, d.colorKey))
      .attr('stroke', d => d.id === selectedNode ? SELECTION_RING : NODE_RING)
      .attr('stroke-width', d => d.id === selectedNode ? 3 : isLit(d.id) ? 2 : 1)
      .attr('opacity', d => ((isNodeInteractive(d.id) || isLit(d.id)) ? 1 : 0.12) * timeOpacity(d.id)); // node presence follows the timeline in every state

    // Node labels: hide entirely on out-of-focus nodes (display:none rather
    // than just fading), so the focused subnetwork's labels read cleanly
    // without leftover ghost text from the background.
    svg.selectAll<SVGTextElement, Node>('g.nodes g text')
      .style('display', d => ((!isNodeInteractive(d.id) && !isLit(d.id)) || timeOpacity(d.id) < GONE) ? 'none' : null);

    // Disable pointer events (click + tooltip) on nodes that are either
    // outside the interactive subnetwork (chain highlight set OR selected node
    // + direct neighbours) OR fully faded out by the timeline. A node must be
    // both in-focus AND present to stay interactive, so a ghost circle that has
    // decayed to zero can't be clicked or hovered. When nothing is selected,
    // interactiveNodes is null and only the timeline gate applies.
    // A lit node stays clickable as well as visible: seeing the same cluster in
    // another branch and not being able to click it there would be a tease.
    svg.selectAll<SVGGElement, Node>('g.nodes > g')
      .style('pointer-events', d =>
        ((isNodeInteractive(d.id) || isLit(d.id)) && timeOpacity(d.id) >= GONE) ? null : 'none');

    svg.selectAll<SVGLineElement, Link>('g.links line')
      .attr('stroke', l => {
        // Chain edge wins
        if (isLinkInChain(l)) return SELECTION_RING;
        if (highlightedNodes) return linkInHighlight(l) ? '#9ca3af' : '#374151';
        if (!selectedNode) return '#9ca3af';
        const sId = typeof l.source === 'string' ? l.source : l.source.id;
        const tId = typeof l.target === 'string' ? l.target : l.target.id;
        return sId === selectedNode || tId === selectedNode ? SELECTION_RING : '#374151';
      })
      .attr('stroke-opacity', l => {
        const t = linkTimeOpacity(l);
        if (t === 0) return 0;
        let base: number;
        if (isLinkInChain(l)) base = 1;
        else if (highlightedNodes) base = linkInHighlight(l) ? 0.6 : 0.05;
        else if (!selectedNode) base = 0.6;
        else {
          const sId = typeof l.source === 'string' ? l.source : l.source.id;
          const tId = typeof l.target === 'string' ? l.target : l.target.id;
          base = sId === selectedNode || tId === selectedNode ? 1 : 0.15;
        }
        return base * t;
      })
      .attr('marker-end', l => {
        if (linkTimeOpacity(l) === 0) return null;
        if (isLinkInChain(l)) return 'url(#arrow-selected)';
        if (highlightedNodes && !linkInHighlight(l)) return 'url(#arrow)';
        if (!selectedNode) return 'url(#arrow)';
        const sId = typeof l.source === 'string' ? l.source : l.source.id;
        const tId = typeof l.target === 'string' ? l.target : l.target.id;
        return sId === selectedNode || tId === selectedNode ? 'url(#arrow-selected)' : 'url(#arrow)';
      })
      // Disable hover/tooltip on edges that are out of focus OR fully faded by
      // the timeline (either endpoint gone), so a ghost edge can't surface its
      // edge-label info after the nodes it connects have disappeared.
      .style('pointer-events', l => (isLinkInteractive(l) && linkTimeOpacity(l) > 0) ? null : 'none');

    // Edge labels — visibility follows the focus subnetwork. When a node is
    // selected, only labels for edges touching the focus (the active chain
    // OR edges between selected+neighbour nodes) stay visible; everything
    // else is fully hidden. Reverts to default on deselection.
    svg.selectAll<SVGTextElement, Link>('g.edge-labels text')
      .style('display', l => {
        if (linkTimeOpacity(l) === 0) return 'none'; // faded-out edge → no label at all
        if (!selectedNode) return null;        // no selection → show per user's mode
        if (isLinkInChain(l)) return null;     // chain edges keep their label
        if (isLinkInteractive(l)) return null; // edges in focus subnetwork keep theirs
        return 'none';                          // everything else hidden
      })
      
    // Edge labels visibility follows the link (and its timeline opacity)
    svg.selectAll<SVGTextElement, Link>('g.edge-labels text')
      .attr('opacity', l => {
        const t = linkTimeOpacity(l);
        if (t === 0) return 0;
        if (isLinkInChain(l)) return 1 * t;
        if (highlightedNodes) return (linkInHighlight(l) ? 0.9 : 0.05) * t;
        return 0.9 * t;
      });
  }, [selectedNode, highlightedNodes, highlightedEdgeKeys, nodeOpacity, litNodes, nodeFill, displayGraph]);

  // Legend for color scale
  const legendItems = useMemo(() => {
    if (!colorScale || !mapping.nodeColorField) return [];
    return colorScale.domain().slice(0, 12).map(k => ({ key: k, color: colorScale(k) }));
  }, [colorScale, mapping.nodeColorField]);

  return (
    <div className="relative w-full h-full">
      <svg ref={svgRef} className="w-full h-full bg-gray-950" />
      <div className="absolute top-2 left-2 bg-gray-900/70 backdrop-blur-sm rounded px-3 py-2 text-xs">
        <div className="text-gray-400">
          {displayGraph.nodes.length} nodes · {displayGraph.links.length} edges
        </div>
        {mapping.edgeLabelField && displayGraph.links.length > 500 && (
          <div className="text-amber-400/80 text-[10px] mt-1">
            edge labels auto-hidden ({'>'}500 edges) — toggle "on" in Layout to force
          </div>
        )}
        {legendItems.length > 0 && (
          <div className="mt-2 pt-2 border-t border-gray-700">
            <div className="text-gray-500 text-[10px] uppercase tracking-wider mb-1">
              {mapping.nodeColorField}
            </div>
            <div className="flex flex-wrap gap-1 max-w-xs">
              {legendItems.map(item => (
                <div key={item.key} className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ background: item.color }} />
                  <span className="text-gray-300">{item.key}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="absolute bottom-2 left-1/2 -translate-x-1/2 text-xs text-gray-500 bg-gray-900/70 backdrop-blur-sm rounded px-3 py-1">
        click nodes · drag to move · scroll to zoom
      </div>
    </div>
  );
}