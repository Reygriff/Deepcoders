import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../supabase';

export default function Sidebar({ session, activeChatId, onSelectChat, onNewChat, projects, activeProject, onSelectProject, onCloseProject, onOpenFolder }) {
  const [chats, setChats] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const editRef = useRef(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    loadChats();
  }, [activeChatId, refreshKey]);

  async function loadChats() {
    const { data } = await supabase
      .from('chats')
      .select('*')
      .eq('user_id', session.user.id)
      .order('updated_at', { ascending: false });
    if (data) setChats(data);
  }

  function refreshChats() {
    setRefreshKey(k => k + 1);
  }

  function getChatsForProject(projectPath) {
    return chats.filter(chat => chat.project_path === projectPath);
  }

  function getOrphanChats() {
    const projectPaths = projects.map(p => p.path);
    return chats.filter(chat => !chat.project_path || !projectPaths.includes(chat.project_path));
  }

  async function handleDelete(chatId, e) {
    e.stopPropagation();
    await supabase.from('chats').delete().eq('id', chatId);
    refreshChats();
  }

  function startRename(chat, e) {
    e.stopPropagation();
    setEditingId(chat.id);
    setEditTitle(chat.title);
    setTimeout(() => editRef.current?.select(), 50);
  }

  async function finishRename(chatId) {
    if (editTitle.trim()) {
      await supabase.from('chats').update({ title: editTitle.trim() }).eq('id', chatId);
      refreshChats();
    }
    setEditingId(null);
  }

  function renderChatItem(chat) {
    return (
      <div
        key={chat.id}
        className={`chat-item ${activeChatId === chat.id ? 'active' : ''}`}
        onClick={() => onSelectChat(chat.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          startRename(chat, e);
        }}
      >
        {editingId === chat.id ? (
          <input
            ref={editRef}
            className="chat-item-input"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            onBlur={() => finishRename(chat.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') finishRename(chat.id);
              if (e.key === 'Escape') setEditingId(null);
            }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <span className="chat-item-title">{chat.title}</span>
        )}
        <button
          className="chat-item-btn danger"
          onClick={(e) => handleDelete(chat.id, e)}
          title="Delete"
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    );
  }

  function renderProjectSection(project, isActive) {
    const projectChats = getChatsForProject(project.path);
    return (
      <div
        key={project.path}
        className={`project-item ${isActive ? 'active' : ''}`}
      >
        <div className="project-item-header" onClick={() => onSelectProject(project)}>
          <span className="project-item-icon">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
            </svg>
          </span>
          <span className="project-item-name">{project.name}</span>
          <button
            className="project-item-close"
            onClick={(e) => { e.stopPropagation(); onCloseProject(project.path); }}
            title="Close project"
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>
        {isActive && (
          <div className="project-chats">
            <button className="btn-new-chat" onClick={(e) => { e.stopPropagation(); onNewChat(project.path); }}>+ New chat</button>
            <div className="chat-rail-inner">
              {projectChats.map((chat) => renderChatItem(chat))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const hasProjects = projects.length > 0;
  const orphanChats = getOrphanChats();

  return (
    <div className="chat-rail">
      {hasProjects && (
        <div className="sidebar-section-group">
          <div className="sidebar-section-header">
            <div className="section-header-row">
              <h3>Chats</h3>
              <button className="btn-icon-small" onClick={() => onNewChat(null)} title="New chat without project">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                </svg>
              </button>
            </div>
          </div>
          <div className="sidebar-section-content">
            {orphanChats.length > 0 ? (
              <div className="chat-rail-inner">
                {orphanChats.map((chat) => renderChatItem(chat))}
              </div>
            ) : (
              <div className="sidebar-empty">No chats yet</div>
            )}
          </div>
        </div>
      )}

      <div className="sidebar-section-group">
        <div className="sidebar-section-header">
          <div className="section-header-row">
            <h3>Projects</h3>
            <button className="btn-icon-small" onClick={onOpenFolder} title="Open another project">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
              </svg>
            </button>
          </div>
        </div>
        <div className="sidebar-section-content projects-list">
          {projects.map((project) => renderProjectSection(project, activeProject?.path === project.path))}
        </div>
      </div>

      {!hasProjects && (
        <div className="sidebar-section-group">
          <div className="sidebar-section-header">
            <h3>Chats</h3>
          </div>
          <div className="sidebar-section-content">
            <button className="btn-new-chat" onClick={() => onNewChat(null)}>+ New chat</button>
            <div className="chat-rail-inner">
              {chats.map((chat) => renderChatItem(chat))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
