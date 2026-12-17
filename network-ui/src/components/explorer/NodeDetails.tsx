// network-ui/src/components/explorer/NodeDetails.tsx
//
// Draws the sections `daggerNodeDetails` (lib/nodeDetails.ts) builds for the
// selected DAGGER node. All decisions about WHAT to show live in that module;
// this component only decides how each kind of section looks.

import type { DetailSection } from '../../lib/nodeDetails';

interface Props {
  sections: DetailSection[];
}

export default function NodeDetails({ sections }: Props) {
  if (sections.length === 0) {
    return <div className="p-2 text-xs text-gray-500">No details recorded for this node.</div>;
  }
  return (
    <div className="space-y-3">
      {sections.map(section => (
        <section key={section.heading}>
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-1">
            {section.heading}
          </h3>
          {section.body.type === 'text' && (
            // Source messages run to several paragraphs; keep their line breaks
            // and let a long one scroll inside its own box.
            <p className={`text-xs text-gray-200 whitespace-pre-line ${
              section.heading === 'Source message' ? 'max-h-48 overflow-y-auto pr-1' : ''
            }`}>
              {section.body.text}
            </p>
          )}
          {section.body.type === 'chips' && (
            <ul className="flex flex-wrap gap-1">
              {section.body.items.map(item => (
                <li key={item} className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-800 text-emerald-300">
                  {item}
                </li>
              ))}
            </ul>
          )}
          {section.body.type === 'fields' && (
            <dl className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-xs">
              {section.body.rows.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-gray-400">{label}</dt>
                  <dd className="text-gray-200">{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      ))}
    </div>
  );
}
