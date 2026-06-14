import React, { useState, useCallback, useEffect, useRef } from 'react';
import { supabase } from '../supabase';
import Sidebar from './Sidebar';
import ChatPanel from './ChatPanel';
import FileExplorer from './FileExplorer';
import CodeEditor from './CodeEditor';
import Split from 'react-split';

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light') {
    root.classList.add('light');
  } else if (theme === 'dark') {
    root.classList.remove('light');
  } else {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.classList.toggle('light', !prefersDark);
  }
}

export default function MainLayout({ session }) {
  const [activeChatId, setActiveChatId] = useState(null);
  const [openFiles, setOpenFiles] = useState([]);
  const [activeFile, setActiveFile] = useState(null);
  const [projects, setProjects] = useState([]);
  const [activeProject, setActiveProject] = useState(() => {
    const saved = localStorage.getItem('activeProject');
    return saved ? JSON.parse(saved) : null;
  });
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef(null);
  const initRef = useRef(false);

  useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;

    async function init() {
      const savedChatId = localStorage.getItem('activeChatId');
      if (savedChatId) {
        const { data } = await supabase.from('chats').select('id').eq('id', savedChatId).single();
        if (data) {
          setActiveChatId(savedChatId);
          return;
        }
      }

      const { data: chats } = await supabase
        .from('chats')
        .select('id')
        .eq('user_id', session.user.id)
        .order('updated_at', { ascending: false })
        .limit(1);

      if (chats && chats.length > 0) {
        setActiveChatId(chats[0].id);
      } else {
        const folderName = `deepcoders-project-${Date.now()}`;
        const folderPath = await window.electronAPI.ensureProjectFolder(folderName);
        const { data } = await supabase
          .from('chats')
          .insert([{ user_id: session.user.id, title: 'New Chat', project_path: folderPath }])
          .select()
          .single();
        if (data) {
          setActiveChatId(data.id);
          setActiveProject({ name: folderName, path: folderPath });
        }
      }
    }
    init();
  }, [session]);

  useEffect(() => {
    applyTheme(theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  useEffect(() => {
    if (activeChatId) localStorage.setItem('activeChatId', activeChatId);
    else localStorage.removeItem('activeChatId');
  }, [activeChatId]);

  useEffect(() => {
    if (activeProject) localStorage.setItem('activeProject', JSON.stringify(activeProject));
    else localStorage.removeItem('activeProject');
  }, [activeProject]);

  useEffect(() => {
    function handleClick(e) {
      if (settingsRef.current && !settingsRef.current.contains(e.target)) {
        setSettingsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const handleNewChat = useCallback(async (folderPath) => {
    const { data } = await supabase
      .from('chats')
      .insert([{ user_id: session.user.id, title: 'New Chat', project_path: folderPath || null }])
      .select()
      .single();
    if (data) {
      setActiveChatId(data.id);
    }
  }, [session]);

  const handleSelectChat = useCallback((chatId) => {
    setActiveChatId(chatId);
  }, []);

  const handleOpenFile = useCallback((node) => {
    setOpenFiles((prev) => {
      if (prev.some((f) => f.path === node.path)) return prev;
      return [...prev, node];
    });
    setActiveFile(node);
  }, []);

  const handleSelectFile = useCallback((file) => {
    setActiveFile(file);
  }, []);

  const handleOpenFolder = useCallback(async () => {
    try {
      const result = await window.electronAPI.openFolder();
      if (result) {
        const exists = projects.some(p => p.path === result.path);
        if (!exists) {
          setProjects(prev => [...prev, result]);
        }
        setActiveProject(result);
      }
    } catch (_) {}
  }, [projects]);

  const handleCloseProject = useCallback((projectPath) => {
    setProjects(prev => prev.filter(p => p.path !== projectPath));
    setActiveProject(prev => {
      if (prev?.path === projectPath) {
        const remaining = projects.filter(p => p.path !== projectPath);
        return remaining.length > 0 ? remaining[remaining.length - 1] : null;
      }
      return prev;
    });
  }, [projects]);

  const handleCloseFile = useCallback((filePath) => {
    setOpenFiles((prev) => prev.filter((f) => f.path !== filePath));
    setActiveFile((prev) => {
      if (prev?.path === filePath) {
        const remaining = openFiles.filter((f) => f.path !== filePath);
        return remaining.length > 0 ? remaining[remaining.length - 1] : null;
      }
      return prev;
    });
  }, [openFiles]);

  async function handleSignOut() {
    await supabase.auth.signOut();
  }

  return (
    <div className="app">
      <header className="titlebar" style={{ WebkitAppRegion: 'drag' }}>
        <div className="titlebar-actions" style={{ width: 72, WebkitAppRegion: 'no-drag' }}>
          <button
            className="btn-titlebar"
            onClick={() => setSidebarOpen(v => !v)}
            title={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
            style={{ padding: '6px 8px' }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {sidebarOpen ? (
                <><rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><line x1="9" y1="3" x2="9" y2="21" /></>
              ) : (
                <><rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><line x1="15" y1="3" x2="15" y2="21" /></>
              )}
            </svg>
          </button>
        </div>
        <div className="titlebar-center">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>
          </svg>
          <span>Deepcoders</span>
        </div>
        <div className="titlebar-actions" style={{ WebkitAppRegion: 'no-drag' }}>
          <div className="settings-wrapper" ref={settingsRef}>
            <button
              className="btn-titlebar"
              onClick={() => setSettingsOpen(v => !v)}
              title="Settings"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="3"/>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
              </svg>
            </button>
            {settingsOpen && (
              <div className="settings-dropdown">
                <div className="settings-dropdown-header">Theme</div>
                {['dark', 'light', 'system'].map((t) => (
                  <div
                    key={t}
                    className={`settings-dropdown-item ${theme === t ? 'active' : ''}`}
                    onClick={() => { setTheme(t); setSettingsOpen(false); }}
                  >
                    <span className="settings-dropdown-label">{t.charAt(0).toUpperCase() + t.slice(1)}</span>
                    {theme === t && (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <polyline points="20 6 9 17 4 12"/>
                      </svg>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <button className="btn-titlebar" onClick={handleSignOut}>Sign out</button>
          <div className="window-controls">
            <button className="window-btn" onClick={() => window.electronAPI.minimizeWindow()} title="Minimize">
              <svg width="12" height="12" viewBox="0 0 12 12"><rect x="2" y="5.5" width="8" height="1" fill="currentColor" rx="0.5"/></svg>
            </button>
            <button className="window-btn" onClick={() => window.electronAPI.maximizeWindow()} title="Maximize">
              <svg width="12" height="12" viewBox="0 0 12 12"><rect x="2" y="2" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="1" rx="1"/></svg>
            </button>
            <button className="window-btn close-btn" onClick={() => window.electronAPI.closeWindow()} title="Close">
              <svg width="12" height="12" viewBox="0 0 12 12"><line x1="3" y1="3" x2="9" y2="9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/><line x1="9" y1="3" x2="3" y2="9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
            </button>
          </div>
        </div>
      </header>

      <div className="body">
        {sidebarOpen && (
          <Sidebar
            session={session}
            activeChatId={activeChatId}
            onSelectChat={handleSelectChat}
            onNewChat={handleNewChat}
            projects={projects}
            activeProject={activeProject}
            onSelectProject={setActiveProject}
            onCloseProject={handleCloseProject}
            onOpenFolder={handleOpenFolder}
          />
        )}

        <div className="main" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {openFiles.length > 0 ? (
            <Split
              sizes={[50, 50]}
              minSize={[250, 250]}
              gutterSize={3}
              direction="horizontal"
              className="split-panel"
            >
              <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' }}>
                <ChatPanel
                  chatId={activeChatId}
                  session={session}
                  projectPath={activeProject?.path || null}
                  onOpenFolder={handleOpenFolder}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' }}>
                <CodeEditor
                  openFiles={openFiles}
                  activeFile={activeFile}
                  onSelectFile={handleSelectFile}
                  onCloseFile={handleCloseFile}
                />
              </div>
            </Split>
          ) : (
            <ChatPanel
              chatId={activeChatId}
              session={session}
              projectPath={activeProject?.path || null}
              onOpenFolder={handleOpenFolder}
            />
          )}
        </div>

        {activeProject && (
          <FileExplorer
            onOpenFile={handleOpenFile}
            onFolderChange={(open) => { if (!open) setActiveProject(null); }}
            initialFolder={activeProject}
            onOpenFolder={handleOpenFolder}
          />
        )}
      </div>
    </div>
  );
}
