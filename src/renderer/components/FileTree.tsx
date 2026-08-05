import { useCallback, useMemo, useRef, useState } from 'react';
import type { FileNode, FolderResult } from '../../shared/types';

interface Props {
  folder: FolderResult;
  activePath: string | null;
  onSelect: (path: string) => void;
  showHidden: boolean;
  onToggleShowHidden: () => void;
  // True while a rescan is in flight (e.g. toggling "show hidden"). The
  // previous tree stays visible underneath - this is a small "still
  // working" cue, not a replacement for it.
  loading?: boolean;
}

interface FlatItem {
  node: FileNode;
  depth: number;
  parentPath: string | null;
}

function rootName(root: string): string {
  return root.split(/[\\/]/).filter(Boolean).pop() ?? root;
}

// Flattens the tree into visible-order items, skipping children of
// collapsed directories. Both rendering and keyboard navigation walk this
// same list, so they always agree on what's currently visible and in
// what order - a single source of truth instead of two.
function flattenVisible(
  nodes: FileNode[],
  depth: number,
  closedDirs: Set<string>,
  parentPath: string | null,
): FlatItem[] {
  const out: FlatItem[] = [];
  for (const node of nodes) {
    out.push({ node, depth, parentPath });
    if (node.type === 'dir' && node.children && !closedDirs.has(node.path)) {
      out.push(...flattenVisible(node.children, depth + 1, closedDirs, node.path));
    }
  }
  return out;
}

export default function FileTree({
  folder,
  activePath,
  onSelect,
  showHidden,
  onToggleShowHidden,
  loading,
}: Props): JSX.Element {
  // Closed set, not open set: matches the old per-node default of
  // starting expanded, without needing to enumerate every dir path up
  // front just to seed an "all open" set.
  const [closedDirs, setClosedDirs] = useState<Set<string>>(() => new Set());
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const flat = useMemo(
    () => flattenVisible(folder.tree, 0, closedDirs, null),
    [folder.tree, closedDirs],
  );

  // Roving tabindex target: the last-focused item, or the active file, or
  // just the first item - always something.
  const currentPath = focusedPath ?? activePath ?? flat[0]?.node.path ?? null;

  const toggleDir = useCallback((path: string) => {
    setClosedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const focusItem = useCallback((path: string) => {
    setFocusedPath(path);
    // Defer to after the re-render so a newly-revealed item's ref exists.
    requestAnimationFrame(() => itemRefs.current.get(path)?.focus());
  }, []);

  const onTreeKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const idx = flat.findIndex((f) => f.node.path === currentPath);
      if (idx === -1) return;
      const item = flat[idx]!;
      switch (e.key) {
        case 'ArrowDown': {
          e.preventDefault();
          const next = flat[Math.min(idx + 1, flat.length - 1)];
          if (next) focusItem(next.node.path);
          break;
        }
        case 'ArrowUp': {
          e.preventDefault();
          const prev = flat[Math.max(idx - 1, 0)];
          if (prev) focusItem(prev.node.path);
          break;
        }
        case 'ArrowRight': {
          e.preventDefault();
          if (item.node.type !== 'dir') break;
          if (closedDirs.has(item.node.path)) {
            toggleDir(item.node.path);
          } else {
            const next = flat[idx + 1];
            if (next && next.depth > item.depth) focusItem(next.node.path);
          }
          break;
        }
        case 'ArrowLeft': {
          e.preventDefault();
          if (item.node.type === 'dir' && !closedDirs.has(item.node.path)) {
            toggleDir(item.node.path);
          } else if (item.parentPath) {
            focusItem(item.parentPath);
          }
          break;
        }
        case 'Home': {
          e.preventDefault();
          if (flat[0]) focusItem(flat[0].node.path);
          break;
        }
        case 'End': {
          e.preventDefault();
          const last = flat[flat.length - 1];
          if (last) focusItem(last.node.path);
          break;
        }
        default:
          return;
      }
    },
    [flat, currentPath, closedDirs, toggleDir, focusItem],
  );

  return (
    <aside className="filetree">
      <div className="filetree-header">
        <span className="filetree-header-name" title={folder.root}>
          {rootName(folder.root)}
        </span>
        <button
          type="button"
          className={`filetree-hidden-toggle ${showHidden ? 'active' : ''}`}
          onClick={onToggleShowHidden}
          title={showHidden ? 'Hide hidden files' : 'Show hidden files (e.g. .claude)'}
        >
          Hidden
        </button>
      </div>
      {loading && <div className="filetree-refreshing">Refreshing…</div>}
      {folder.tree.length === 0 ? (
        <div className="filetree-empty-msg">No markdown files found.</div>
      ) : (
        // A flat list with aria-level (rather than nested <ul role="group">
        // per folder) is an accepted WAI-ARIA tree pattern and matches how
        // this was already laid out (indentation via padding, not DOM
        // nesting) - avoids restructuring the DOM just to add semantics.
        <ul
          className="filetree-list"
          role="tree"
          aria-label="Markdown files"
          onKeyDown={onTreeKeyDown}
        >
          {flat.map(({ node, depth }) => {
            const isDir = node.type === 'dir';
            const isActive = activePath === node.path;
            const isFocused = currentPath === node.path;
            const pad = isDir ? 8 + depth * 12 : 8 + depth * 12 + 14;
            return (
              <li key={node.path} className="filetree-item" role="none">
                <button
                  type="button"
                  ref={(el) => {
                    if (el) itemRefs.current.set(node.path, el);
                    else itemRefs.current.delete(node.path);
                  }}
                  role="treeitem"
                  aria-level={depth + 1}
                  aria-expanded={isDir ? !closedDirs.has(node.path) : undefined}
                  aria-selected={!isDir && isActive ? true : undefined}
                  tabIndex={isFocused ? 0 : -1}
                  className={isDir ? 'filetree-dir' : `filetree-file ${isActive ? 'active' : ''}`}
                  style={{ paddingLeft: pad }}
                  title={isDir ? undefined : node.path}
                  onClick={() => {
                    setFocusedPath(node.path);
                    if (isDir) toggleDir(node.path);
                    else onSelect(node.path);
                  }}
                >
                  {isDir && (
                    <span className="filetree-caret">
                      {closedDirs.has(node.path) ? '▸' : '▾'}
                    </span>
                  )}
                  {node.name}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
