import { CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorState } from '@codemirror/state';
import { openSearchPanel } from '@codemirror/search';
import Toolbar from './components/Toolbar';
import Editor, { EditorHandle } from './components/Editor';
import Preview, { PreviewHandle } from './components/Preview';
import Toc from './components/Toc';
import FileTree from './components/FileTree';
import ShortcutsDialog from './components/ShortcutsDialog';
import SettingsDialog from './components/SettingsDialog';
import { extractHeadings, Heading } from './markdown/headings';
import { buildExtensions } from './editor/extensions';
import { setFormatMarkers } from './editor/shortcuts';
import {
  Settings,
  loadSettings,
  saveSettings,
  applyTheme,
  loadLastFolder,
  saveLastFolder,
  loadShowHiddenFiles,
  saveShowHiddenFiles,
} from './settings';
import { exportPreviewToPdf } from './export';
import type { FolderResult, Draft } from '../shared/types';
import welcomeContent from './welcome.md?raw';

const INITIAL_SETTINGS = loadSettings();
// Windows opened via New/Open carry `?blank=1` so they start empty instead of
// showing the welcome document.
const START_BLANK = new URLSearchParams(window.location.search).has('blank');
const INITIAL_DOC =
  INITIAL_SETTINGS.showWelcomeOnLaunch && !START_BLANK ? welcomeContent : '';

setFormatMarkers({
  bold: INITIAL_SETTINGS.boldMarker,
  italic: INITIAL_SETTINGS.italicMarker,
  strike: INITIAL_SETTINGS.strikethroughMarker,
  underline: INITIAL_SETTINGS.underlineMarker,
});

applyTheme(INITIAL_SETTINGS.theme);

export default function App(): JSX.Element {
  const editorRef = useRef<EditorHandle>(null);
  const previewRef = useRef<PreviewHandle>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const [buffer, setBuffer] = useState(INITIAL_DOC);
  const [savedContent, setSavedContent] = useState(INITIAL_DOC);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'split' | 'tabs'>(INITIAL_SETTINGS.defaultView);
  const [activeTab, setActiveTab] = useState<'editor' | 'preview'>(INITIAL_SETTINGS.activeTab);
  const [tocVisible, setTocVisible] = useState(INITIAL_SETTINGS.tocVisible);
  const [folder, setFolder] = useState<FolderResult | null>(null);
  const [folderLoading, setFolderLoading] = useState(false);
  const [fileTreeVisible, setFileTreeVisible] = useState(INITIAL_SETTINGS.fileTreeVisible);
  const [showHidden, setShowHidden] = useState(loadShowHiddenFiles);
  const [ghMode, setGhMode] = useState(INITIAL_SETTINGS.ghOnByDefault);
  const [leftFraction, setLeftFraction] = useState(0.5);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<Settings>(INITIAL_SETTINGS);

  // A leftover draft file here means the app didn't shut down cleanly
  // last time (crash, force-quit) while something was unsaved. Checked
  // once on mount, before the autosave effect below gets a chance to
  // clear it (dirty starts false on a fresh mount, which would otherwise
  // race with this load).
  const [recoveryDraft, setRecoveryDraft] = useState<Draft | null>(null);
  useEffect(() => {
    void window.api.loadDraft().then(setRecoveryDraft);
  }, []);

  const dirty = buffer !== savedContent;

  const basePath = useMemo(() => {
    if (!filePath) return null;
    const lastSep = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
    return lastSep >= 0 ? filePath.slice(0, lastSep) : null;
  }, [filePath]);

  const headings = useMemo<Heading[]>(() => {
    const state = EditorState.create({ doc: buffer, extensions: buildExtensions() });
    return extractHeadings(state);
  }, [buffer]);

  // Last heading at or before the given editor line - shared by the TOC's
  // "current heading" tracking and takeMeThere's editor->preview mapping.
  const headingIndexForLine = useCallback(
    (line: number): number => {
      let idx = 0;
      for (let i = 0; i < headings.length; i++) {
        if (headings[i]!.line <= line) idx = i;
        else break;
      }
      return idx;
    },
    [headings],
  );

  const [currentHeadingIndex, setCurrentHeadingIndex] = useState(0);

  useEffect(() => {
    const base = filePath ? filePath.split(/[\\/]/).pop() : 'Untitled';
    document.title = `${dirty ? '• ' : ''}${base} — MDitor`;
  }, [filePath, dirty]);

  useEffect(() => {
    setFormatMarkers({
      bold: settings.boldMarker,
      italic: settings.italicMarker,
      strike: settings.strikethroughMarker,
      underline: settings.underlineMarker,
    });
    applyTheme(settings.theme);
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    if (settings.theme !== 'auto') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyTheme('auto');
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [settings.theme]);

  // Crash-recovery snapshot. While there's unsaved content, debounce a
  // draft to a file via IPC (not localStorage - see ipc.ts's DraftSave
  // handler for why); once it's saved (dirty goes false, whichever way -
  // Save, discard, New) there's nothing to recover, so clear it
  // immediately rather than let a stale draft outlive its usefulness.
  useEffect(() => {
    if (!dirty) {
      void window.api.clearDraft();
      return;
    }
    const handle = window.setTimeout(() => {
      void window.api.saveDraft({ filePath, content: buffer, timestamp: Date.now() });
    }, 2000);
    return () => window.clearTimeout(handle);
  }, [buffer, dirty, filePath]);

  // Remember the current layout (view mode, TOC, file tree) so it's restored
  // on next launch instead of resetting to hardcoded defaults.
  useEffect(() => {
    setSettings((s) => (s.defaultView === viewMode ? s : { ...s, defaultView: viewMode }));
  }, [viewMode]);

  useEffect(() => {
    setSettings((s) => (s.tocVisible === tocVisible ? s : { ...s, tocVisible }));
  }, [tocVisible]);

  useEffect(() => {
    setSettings((s) => (s.fileTreeVisible === fileTreeVisible ? s : { ...s, fileTreeVisible }));
  }, [fileTreeVisible]);

  useEffect(() => {
    setSettings((s) => (s.activeTab === activeTab ? s : { ...s, activeTab }));
  }, [activeTab]);

  useEffect(() => {
    function onMove(e: MouseEvent) {
      if (!draggingRef.current || !workspaceRef.current) return;
      const rect = workspaceRef.current.getBoundingClientRect();
      const fraction = (e.clientX - rect.left) / rect.width;
      setLeftFraction(Math.min(0.85, Math.max(0.15, fraction)));
    }
    function onUp() {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const scrollSyncSourceRef = useRef<'editor' | 'preview' | null>(null);

  useEffect(() => {
    if (viewMode !== 'split') return;
    const editorEl = editorRef.current?.scrollElement();
    const previewEl = previewRef.current?.element();
    if (!editorEl || !previewEl) return;

    function syncFrom(source: 'editor' | 'preview') {
      if (scrollSyncSourceRef.current && scrollSyncSourceRef.current !== source) return;
      scrollSyncSourceRef.current = source;
      const from = source === 'editor' ? editorEl! : previewEl!;
      const to = source === 'editor' ? previewEl! : editorEl!;
      const fromMax = from.scrollHeight - from.clientHeight;
      const fraction = fromMax > 0 ? from.scrollTop / fromMax : 0;
      const toMax = to.scrollHeight - to.clientHeight;
      to.scrollTop = toMax > 0 ? fraction * toMax : 0;
      requestAnimationFrame(() => {
        if (scrollSyncSourceRef.current === source) scrollSyncSourceRef.current = null;
      });
    }

    const onEditorScroll = () => syncFrom('editor');
    const onPreviewScroll = () => syncFrom('preview');
    editorEl.addEventListener('scroll', onEditorScroll);
    previewEl.addEventListener('scroll', onPreviewScroll);
    return () => {
      editorEl.removeEventListener('scroll', onEditorScroll);
      previewEl.removeEventListener('scroll', onPreviewScroll);
    };
  }, [viewMode]);

  // Which heading is "current" for the TOC to highlight (aria-current +
  // visual marker). In tabs mode showing the editor with no preview on
  // screen, base it on the editor's line position instead of the (hidden,
  // possibly stale-scrolled) preview.
  useEffect(() => {
    const usingEditor = viewMode === 'tabs' && activeTab === 'editor';
    const el = usingEditor ? editorRef.current?.scrollElement() : previewRef.current?.element();
    if (!el) return;

    let rafId: number | null = null;
    function update() {
      rafId = null;
      const idx = usingEditor
        ? headingIndexForLine(editorRef.current?.currentLine() ?? 1)
        : (previewRef.current?.currentHeadingIndex() ?? 0);
      setCurrentHeadingIndex(idx);
    }
    function onScroll() {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(update);
    }
    update();
    el.addEventListener('scroll', onScroll);
    return () => {
      el.removeEventListener('scroll', onScroll);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [viewMode, activeTab, headings, headingIndexForLine]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== '?') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[contenteditable="true"], input, textarea')) return;
      e.preventDefault();
      setShortcutsOpen(true);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const startDrag = useCallback(() => {
    draggingRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  // role="separator" alone doesn't make a divider operable - it was
  // mouse-drag only before. Bounds match startDrag's mouse-move clamp
  // (0.15-0.85).
  const onDividerKeyDown = useCallback((e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        setLeftFraction((f) => Math.max(0.15, f - step));
        break;
      case 'ArrowRight':
        e.preventDefault();
        setLeftFraction((f) => Math.min(0.85, f + step));
        break;
      case 'Home':
        e.preventDefault();
        setLeftFraction(0.15);
        break;
      case 'End':
        e.preventDefault();
        setLeftFraction(0.85);
        break;
      default:
        break;
    }
  }, []);

  // Returns whether the buffer ended up saved (false on cancel or a failed
  // write - ipc.ts already shows a native error dialog in that case).
  const onSave = useCallback(async (): Promise<boolean> => {
    const content = editorRef.current?.getContent() ?? buffer;
    if (!filePath) {
      const result = await window.api.saveFileAs({ content });
      if (!result) return false;
      setFilePath(result.path);
      setSavedContent(content);
      return true;
    }
    const result = await window.api.saveFile({ path: filePath, content });
    if (!result) return false;
    setSavedContent(content);
    return true;
  }, [buffer, filePath]);

  // Single entry point for "about to blow away unsaved work": opening a
  // different file from the tree funnels through this instead of rolling its
  // own confirm. Mirrors the native Save/Don't Save/Cancel dialog used on
  // window close, rather than a bare OK/Cancel confirm() with no way to save
  // first. New/Open below don't need it - they open a new window instead of
  // ever discarding unsaved work in this one.
  const confirmDiscardIfDirty = useCallback(async (): Promise<boolean> => {
    if (!dirty) return true;
    const choice = await window.api.confirmDiscard();
    if (choice === 'cancel') return false;
    if (choice === 'discard') return true;
    return onSave();
  }, [dirty, onSave]);

  const onRestoreDraft = useCallback(() => {
    if (!recoveryDraft) return;
    setBuffer(recoveryDraft.content);
    // Deliberately NOT recoveryDraft.content - the whole point is that
    // this content was never actually saved, so it must load as dirty.
    setSavedContent('');
    setFilePath(recoveryDraft.filePath);
    editorRef.current?.setContent(recoveryDraft.content);
    editorRef.current?.focus();
    setRecoveryDraft(null);
  }, [recoveryDraft]);

  const onDiscardDraft = useCallback(() => {
    void window.api.clearDraft();
    setRecoveryDraft(null);
  }, []);

  // Latest reuse-relevant state, read at the moment New/Open fires so the
  // callbacks can stay stable (no re-subscribing the menu listener per keystroke).
  const reuseInfoRef = useRef({ buffer, savedContent, filePath });
  reuseInfoRef.current = { buffer, savedContent, filePath };

  // Reuse the current window only when it holds nothing worth preserving: no
  // file open, no unsaved changes, and either empty or the untouched welcome
  // doc. Otherwise spawn a new window.
  const canReuseCurrentWindow = useCallback(() => {
    const info = reuseInfoRef.current;
    if (info.filePath !== null) return false;
    if (info.buffer !== info.savedContent) return false;
    return info.buffer.trim() === '' || info.buffer === welcomeContent;
  }, []);

  const onNew = useCallback(() => {
    if (canReuseCurrentWindow()) {
      setBuffer('');
      setSavedContent('');
      setFilePath(null);
      editorRef.current?.setContent('');
      editorRef.current?.focus();
      return;
    }
    window.api.newWindow();
  }, [canReuseCurrentWindow]);

  const onOpen = useCallback(async () => {
    if (canReuseCurrentWindow()) {
      const result = await window.api.openFile();
      if (!result) return;
      setBuffer(result.content);
      setSavedContent(result.content);
      setFilePath(result.path);
      editorRef.current?.setContent(result.content);
      editorRef.current?.focus();
      return;
    }
    await window.api.openInNewWindow();
  }, [canReuseCurrentWindow]);


  const onOpenFolder = useCallback(async () => {
    setFolderLoading(true);
    try {
      const result = await window.api.openFolder(showHidden);
      if (!result) return;
      setFolder(result);
      saveLastFolder(result.root);
    } finally {
      setFolderLoading(false);
    }
  }, [showHidden]);

  const onToggleFileTree = useCallback(() => setFileTreeVisible((v) => !v), []);

  const onToggleShowHidden = useCallback(() => {
    setShowHidden((prev) => {
      const next = !prev;
      saveShowHiddenFiles(next);
      return next;
    });
  }, []);

  const openPath = useCallback(
    async (path: string) => {
      if (path === filePath) return;
      if (!(await confirmDiscardIfDirty())) return;
      const result = await window.api.readFile(path);
      if (!result) return;
      setBuffer(result.content);
      setSavedContent(result.content);
      setFilePath(result.path);
      editorRef.current?.setContent(result.content);
      editorRef.current?.focus();
    },
    [filePath, confirmDiscardIfDirty],
  );

  const onSaveAs = useCallback(async () => {
    const content = editorRef.current?.getContent() ?? buffer;
    const suggested = filePath ? filePath.split(/[\\/]/).pop() : 'Untitled.md';
    const result = await window.api.saveFileAs({ content, suggestedName: suggested });
    if (!result) return;
    setFilePath(result.path);
    setSavedContent(content);
  }, [buffer, filePath]);

  const onSaveAndQuit = useCallback(async () => {
    if (await onSave()) window.api.confirmQuit();
  }, [onSave]);

  const onExportPdf = useCallback(async () => {
    const previewHtml = previewRef.current?.getHTML() ?? '';
    if (!previewHtml.trim()) return;
    await exportPreviewToPdf(previewHtml, filePath);
  }, [filePath]);

  const onToggleViewMode = useCallback(() => {
    setViewMode((m) => (m === 'split' ? 'tabs' : 'split'));
  }, []);

  // From a split pane, jump straight to Tabs view with that pane's tab active.
  const onPopToTab = useCallback((tab: 'editor' | 'preview') => {
    setActiveTab(tab);
    setViewMode('tabs');
  }, []);

  const onToggleToc = useCallback(() => setTocVisible((v) => !v), []);
  const onToggleGh = useCallback(() => setGhMode((g) => !g), []);

  const onSelectHeading = useCallback((h: Heading, index: number) => {
    editorRef.current?.scrollToLine(h.line);
    previewRef.current?.scrollToHeading(index);
  }, []);

  const onShowShortcuts = useCallback(() => setShortcutsOpen(true), []);
  const onCloseShortcuts = useCallback(() => setShortcutsOpen(false), []);
  const onShowSettings = useCallback(() => setSettingsOpen(true), []);
  const onCloseSettings = useCallback(() => setSettingsOpen(false), []);

  const onFind = useCallback(() => {
    // The preview is read-only, so when it's the visible pane route Find to the
    // preview's own text search instead of the editor's search panel.
    if (viewMode === 'tabs' && activeTab === 'preview') {
      previewRef.current?.openSearch();
      return;
    }
    const view = editorRef.current?.view();
    if (!view) return;
    view.focus();
    openSearchPanel(view);
  }, [viewMode, activeTab]);

  const onTakeMeThere = useCallback(
    (coords?: { x: number; y: number }) => {
      if (!coords) return;
      const { x, y } = coords;
      const within = (el: HTMLElement | null | undefined): boolean => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        // A display:none pane (tabs mode) has a zero rect, so this never
        // matches the hidden pane.
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      };

      if (within(editorRef.current?.view()?.dom)) {
        const info = editorRef.current?.lineInfoAtCoords(x, y) ?? {
          line: 1,
          text: '',
        };
        let idx = 0;
        for (let i = 0; i < headings.length; i++) {
          if (headings[i]!.line <= info.line) idx = i;
          else break;
        }
        previewRef.current?.revealText({ snippet: info.text, headingIndex: idx });
        if (viewMode === 'tabs') setActiveTab('preview');
      } else if (within(previewRef.current?.element())) {
        const idx = previewRef.current?.headingIndexAtCoords(x, y) ?? 0;
        const snippet = previewRef.current?.textAtCoords(x, y) ?? '';
        const nearLine = headings[idx]?.line ?? 1;
        editorRef.current?.revealSource({ snippet, nearLine, fallbackLine: nearLine });
        if (viewMode === 'tabs') setActiveTab('editor');
      }
    },
    [headings, viewMode],
  );

  useEffect(() => {
    const off = window.api.onMenuAction((action, payload) => {
      switch (action) {
        case 'newFile':
          void onNew();
          break;
        case 'openFile':
          void onOpen();
          break;
        case 'openFolder':
          void onOpenFolder();
          break;
        case 'toggleFileTree':
          onToggleFileTree();
          break;
        case 'save':
          void onSave();
          break;
        case 'saveAs':
          void onSaveAs();
          break;
        case 'exportPdf':
          void onExportPdf();
          break;
        case 'saveAndQuit':
          void onSaveAndQuit();
          break;
        case 'toggleToc':
          onToggleToc();
          break;
        case 'toggleViewMode':
          onToggleViewMode();
          break;
        case 'toggleGh':
          onToggleGh();
          break;
        case 'formatBold':
          editorRef.current?.format('bold');
          break;
        case 'formatItalic':
          editorRef.current?.format('italic');
          break;
        case 'formatUnderline':
          editorRef.current?.format('underline');
          break;
        case 'formatStrike':
          editorRef.current?.format('strike');
          break;
        case 'find':
          onFind();
          break;
        case 'showShortcuts':
          onShowShortcuts();
          break;
        case 'showSettings':
          onShowSettings();
          break;
        case 'takeMeThere':
          onTakeMeThere(payload);
          break;
      }
    });
    return off;
  }, [
    onNew,
    onOpen,
    onOpenFolder,
    onToggleFileTree,
    onSave,
    onSaveAs,
    onExportPdf,
    onSaveAndQuit,
    onToggleToc,
    onToggleViewMode,
    onToggleGh,
    onFind,
    onShowShortcuts,
    onShowSettings,
    onTakeMeThere,
  ]);

  useEffect(() => {
    const off = window.api.onOpenFromOS((file) => {
      setBuffer(file.content);
      setSavedContent(file.content);
      setFilePath(file.path);
      editorRef.current?.setContent(file.content);
      editorRef.current?.focus();
    });
    return off;
  }, []);

  useEffect(() => {
    const off = window.api.onFolderChanged((updated) => {
      setFolder((current) =>
        current && current.root === updated.root ? updated : current,
      );
    });
    return off;
  }, []);

  useEffect(() => {
    const last = loadLastFolder();
    if (!last) return;
    setFolderLoading(true);
    void window.api
      .reopenFolder(last, loadShowHiddenFiles())
      .then((result) => {
        if (result) setFolder(result);
        else saveLastFolder(null);
      })
      .finally(() => setFolderLoading(false));
  }, []);

  const folderRootRef = useRef<string | null>(null);
  useEffect(() => {
    folderRootRef.current = folder?.root ?? null;
  }, [folder]);

  useEffect(() => {
    const root = folderRootRef.current;
    if (!root) return;
    setFolderLoading(true);
    void window.api
      .reopenFolder(root, showHidden)
      .then((result) => {
        if (result) setFolder(result);
      })
      .finally(() => setFolderLoading(false));
  }, [showHidden]);

  useEffect(() => {
    window.api.setDirty(dirty);
  }, [dirty]);

  const workspaceStyle: CSSProperties =
    viewMode === 'split'
      ? {
          gridTemplateColumns: `${leftFraction * 100}% 6px ${(1 - leftFraction) * 100}%`,
        }
      : {};

  return (
    <div className={`app ${tocVisible ? 'with-toc' : ''}`}>
      <Toolbar
        filePath={filePath}
        dirty={dirty}
        viewMode={viewMode}
        tocVisible={tocVisible}
        ghMode={ghMode}
        onNew={onNew}
        onOpen={() => void onOpen()}
        onOpenFolder={() => void onOpenFolder()}
        onToggleFileTree={onToggleFileTree}
        folderOpen={folder !== null}
        fileTreeVisible={fileTreeVisible}
        onSave={() => void onSave()}
        onSaveAs={() => void onSaveAs()}
        onToggleViewMode={onToggleViewMode}
        onToggleToc={onToggleToc}
        onToggleGh={onToggleGh}
        onShowShortcuts={onShowShortcuts}
        onShowSettings={onShowSettings}
      />
      {recoveryDraft && (
        <div className="recovery-banner" role="alert">
          <span>
            MDitor didn't close cleanly last time - restore your unsaved{' '}
            {recoveryDraft.filePath ? recoveryDraft.filePath.split(/[\\/]/).pop() : 'Untitled'}{' '}
            draft from {new Date(recoveryDraft.timestamp).toLocaleString()}?
          </span>
          <div className="recovery-banner-actions">
            <button type="button" onClick={onRestoreDraft}>
              Restore
            </button>
            <button type="button" onClick={onDiscardDraft}>
              Discard
            </button>
          </div>
        </div>
      )}
      <div className="main">
        {/* Before any folder has ever loaded there's no FileTree to show a
            "still scanning" state inside, so show a standalone placeholder -
            this is the only case where the user would otherwise see nothing
            happen between picking a folder (or launch, for the last-opened
            one) and the tree appearing. */}
        {folderLoading && !folder && (
          <aside className="filetree">
            <div className="filetree-empty-msg">Opening folder…</div>
          </aside>
        )}
        {folder && fileTreeVisible && (
          <FileTree
            folder={folder}
            activePath={filePath}
            onSelect={(p) => void openPath(p)}
            showHidden={showHidden}
            onToggleShowHidden={onToggleShowHidden}
            loading={folderLoading}
          />
        )}
        {tocVisible && (
          <Toc headings={headings} onSelect={onSelectHeading} currentIndex={currentHeadingIndex} />
        )}
        <div className="workspace-container">
          {viewMode === 'tabs' && (
            <div className="tab-strip" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'editor'}
                className={`tab-strip-tab ${activeTab === 'editor' ? 'active' : ''}`}
                onClick={() => setActiveTab('editor')}
              >
                Editor
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'preview'}
                className={`tab-strip-tab ${activeTab === 'preview' ? 'active' : ''}`}
                onClick={() => setActiveTab('preview')}
              >
                Preview
              </button>
            </div>
          )}
          <div
            ref={workspaceRef}
            className={`workspace mode-${viewMode} active-${activeTab}`}
            style={workspaceStyle}
          >
            <div className="workspace-pane workspace-editor">
              {viewMode === 'split' && (
                <PaneHeader label="Editor" onOpenInTab={() => onPopToTab('editor')} />
              )}
              <Editor ref={editorRef} initialDoc={INITIAL_DOC} onChange={setBuffer} />
            </div>
            <div
              className="workspace-divider"
              onMouseDown={startDrag}
              onKeyDown={onDividerKeyDown}
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize editor and preview panes"
              aria-valuenow={Math.round(leftFraction * 100)}
              aria-valuemin={15}
              aria-valuemax={85}
              tabIndex={0}
            />
            <div className="workspace-pane workspace-preview">
              {viewMode === 'split' && (
                <PaneHeader label="Preview" onOpenInTab={() => onPopToTab('preview')} />
              )}
              <Preview
                ref={previewRef}
                source={buffer}
                ghMode={ghMode}
                basePath={basePath}
                onEnableGhExt={onToggleGh}
              />
            </div>
          </div>
        </div>
      </div>
      <ShortcutsDialog open={shortcutsOpen} onClose={onCloseShortcuts} />
      <SettingsDialog
        open={settingsOpen}
        settings={settings}
        onChange={setSettings}
        onClose={onCloseSettings}
      />
    </div>
  );
}

function PaneHeader({
  label,
  onOpenInTab,
}: {
  label: string;
  onOpenInTab: () => void;
}): JSX.Element {
  return (
    <div className="pane-header">
      <span className="pane-header-label">{label}</span>
      <button
        type="button"
        className="pane-open-tab"
        onClick={onOpenInTab}
        title={`Open ${label} in Tabs view`}
        aria-label={`Open ${label} in Tabs view`}
      >
        <span className="pane-open-tab-arrow" aria-hidden="true">→</span>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="currentColor">
          <path d="M2 3.5A1.5 1.5 0 0 1 3.5 2h9A1.5 1.5 0 0 1 14 3.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12.5v-9Zm1.5-.5a.5.5 0 0 0-.5.5V6h10V3.5a.5.5 0 0 0-.5-.5h-9Z" />
        </svg>
      </button>
    </div>
  );
}
