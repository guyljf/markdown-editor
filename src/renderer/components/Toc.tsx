import { memo } from 'react';
import { Heading } from '../markdown/headings';

interface Props {
  headings: Heading[];
  onSelect: (heading: Heading, index: number) => void;
  currentIndex?: number;
}

function Toc({ headings, onSelect, currentIndex }: Props): JSX.Element {
  if (headings.length === 0) {
    return (
      <aside className="toc toc-empty">
        <div className="toc-header">Table of Contents</div>
        <div className="toc-empty-msg">No headings yet.</div>
      </aside>
    );
  }
  return (
    <aside className="toc" aria-label="Table of contents">
      <div className="toc-header">Table of Contents</div>
      {/* Plain <ul>/<li>/<button> is already accessible as a list -
          deliberately not role="tree"/"treeitem": this is a flat,
          always-expanded outline with no expand/collapse or roving
          arrow-key navigation, so a tree role without tree keyboard
          behavior would be a half-implemented pattern, worse than no
          role at all. aria-current is the well-supported way to mark
          "this is where you are" in a nav-like list. */}
      <ul className="toc-list">
        {headings.map((h, i) => (
          <li
            key={`${i}-${h.line}-${h.slug}`}
            className={`toc-item toc-level-${h.level}`}
          >
            <button
              type="button"
              aria-current={i === currentIndex ? 'true' : undefined}
              onClick={() => onSelect(h, i)}
            >
              {h.text}
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}

// App re-renders on every keystroke; a long document's TOC has thousands of
// entries, and its headings only change once typing pauses.
export default memo(Toc);
