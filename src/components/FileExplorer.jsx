import React, { useState, useEffect } from 'react';

export default function FileExplorer({ onOpenFile, onFolderChange, initialFolder, onOpenFolder }) {
  const [rootDir, setRootDir] = useState(null);
  const [expanded, setExpanded] = useState({});
  const [selectedPath, setSelectedPath] = useState(null);

  useEffect(() => {
    if (initialFolder) {
      setRootDir(initialFolder);
      setExpanded({ [initialFolder.path]: true });
      window.electronAPI.readDir(initialFolder.path).then((result) => {
        if (result) {
          setRootDir(result);
        }
      });
      window.electronAPI.watchDir(initialFolder.path);
      window.electronAPI.onDirChanged((tree) => {
        setRootDir(tree);
      });
    }
    return () => {
      if (initialFolder) {
        window.electronAPI.unwatchDir(initialFolder.path);
        window.electronAPI.removeDirChangedListener();
      }
    };
  }, [initialFolder]);
  const [contextMenu, setContextMenu] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [creating, setCreating] = useState(null);
  const [error, setError] = useState('');

  async function handleOpenFolder() {
    if (onOpenFolder) {
      onOpenFolder();
      return;
    }
    setError('');
    try {
      const result = await window.electronAPI.openFolder();
      if (result) {
        setRootDir(result);
        setExpanded({ [result.path]: true });
        setSelectedPath(null);
        onFolderChange(true);
      }
    } catch (e) {
      setError('Could not open folder. Is Electron running?');
    }
  }

  function toggleExpand(path) {
    setExpanded((prev) => ({ ...prev, [path]: !prev[path] }));
  }

  function handleNodeClick(node) {
    if (node.type === 'directory') {
      toggleExpand(node.path);
    } else {
      setSelectedPath(node.path);
      onOpenFile(node);
    }
  }

  function handleContextMenu(e, node) {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, node });
  }

  async function handleDelete(node) {
    await window.electronAPI.deleteFile(node.path);
    const result = await window.electronAPI.openFolder();
    if (result) { setRootDir(result); setExpanded({ [result.path]: true }); }
    setContextMenu(null);
  }

  function startRename(node) {
    setRenaming(node.path);
    setRenameValue(node.name);
    setContextMenu(null);
  }

  async function finishRename(node) {
    if (renameValue.trim() && renameValue !== node.name) {
      const parts = node.path.split('\\');
      parts[parts.length - 1] = renameValue.trim();
      await window.electronAPI.renameFile(node.path, parts.join('\\'));
      const result = await window.electronAPI.openFolder();
      if (result) { setRootDir(result); setExpanded({ [result.path]: true }); }
    }
    setRenaming(null);
  }

  function startCreate(parentPath, type) {
    setCreating({ parentPath, type });
    setContextMenu(null);
  }

  async function finishCreate(name) {
    if (name.trim() && creating) {
      await window.electronAPI.createFile(creating.parentPath, name.trim(), creating.type === 'directory');
      const result = await window.electronAPI.openFolder();
      if (result) { setRootDir(result); setExpanded({ [result.path]: true }); }
    }
    setCreating(null);
  }

  useEffect(() => {
    function handleClick() { setContextMenu(null); }
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, []);

  function renderNode(node, depth = 0) {
    const isExpanded = expanded[node.path];
    const isSelected = selectedPath === node.path;
    const isRenaming = renaming === node.path;
    const isDir = node.type === 'directory';

    return (
      <div key={node.path}>
        <div
          className={`file-tree-node ${isSelected ? 'selected' : ''}`}
          style={{ paddingLeft: 6 + depth * 14 }}
          onClick={() => handleNodeClick(node)}
          onContextMenu={(e) => handleContextMenu(e, node)}
        >
          <span className="file-tree-icon">
            {isDir ? (isExpanded ? '▾' : '▸') : '○'}
          </span>
          {isRenaming ? (
            <input
              className="chat-item-input"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onBlur={() => finishRename(node)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') finishRename(node);
                if (e.key === 'Escape') setRenaming(null);
              }}
              onClick={(e) => e.stopPropagation()}
              autoFocus
              style={{ flex: 1, fontSize: 12 }}
            />
          ) : (
            <span className="file-tree-name">{node.name}</span>
          )}
          {!isRenaming && (
            <div className="file-tree-actions">
              {isDir && (
                <button
                  className="file-tree-action-btn"
                  onClick={(e) => { e.stopPropagation(); startCreate(node.path, 'file'); }}
                  title="New file"
                >+</button>
              )}
            </div>
          )}
        </div>
        {isDir && isExpanded && node.children && (
          <div className="file-tree-children">
            {creating && creating.parentPath === node.path && (
              <div className="file-tree-node" style={{ paddingLeft: 6 + (depth + 1) * 14 }}>
                <span className="file-tree-icon">{creating.type === 'directory' ? '▸' : '○'}</span>
                <input
                  className="chat-item-input"
                  placeholder={creating.type === 'directory' ? 'folder' : 'file.js'}
                  onBlur={(e) => finishCreate(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') finishCreate(e.target.value);
                    if (e.key === 'Escape') setCreating(null);
                  }}
                  autoFocus
                  style={{ flex: 1, fontSize: 12 }}
                />
              </div>
            )}
            {(node.children || []).map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="sidebar" style={{ borderLeft: 'none', width: 'auto', minWidth: 0, maxWidth: 'none' }}>
      <div className="sidebar-section">
        <h2>Files</h2>
        {!rootDir ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '12px 0' }}>
            <p style={{ color: 'var(--text-dim)', fontSize: 12, textAlign: 'center' }}>
              No folder open
            </p>
            <button className="btn-primary" style={{ padding: '10px 20px' }} onClick={handleOpenFolder}>
              Open project folder
            </button>
            {error && <p style={{ color: '#f66', fontSize: 11 }}>{error}</p>}
          </div>
        ) : (
          <>
            <div className="section-body" style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
              <div className="file-tree">
                {(rootDir.children || []).map((child) => renderNode(child))}
              </div>
            </div>
          </>
        )}
      </div>

      {contextMenu && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.node.type === 'directory' && (
            <>
              <div className="context-menu-item" onClick={() => startCreate(contextMenu.node.path, 'file')}>New File</div>
              <div className="context-menu-item" onClick={() => startCreate(contextMenu.node.path, 'directory')}>New Folder</div>
              <div className="context-menu-separator" />
            </>
          )}
          <div className="context-menu-item" onClick={() => startRename(contextMenu.node)}>Rename</div>
          <div className="context-menu-item danger" onClick={() => handleDelete(contextMenu.node)}>Delete</div>
        </div>
      )}
    </div>
  );
}
