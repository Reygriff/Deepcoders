import React, { useState, useEffect, useRef } from 'react';

const QUICK_ACCESS_KEY = 'deepcoders_quick_access_models';

function loadQuickAccess() {
  try {
    return JSON.parse(localStorage.getItem(QUICK_ACCESS_KEY)) || [
      'opencode/mimo-v2.5-free',
      'opencode/deepseek-v4-flash-free',
      'opencode/qwen-3.6-plus-free',
    ];
  } catch {
    return [
      'opencode/mimo-v2.5-free',
      'opencode/deepseek-v4-flash-free',
      'opencode/qwen-3.6-plus-free',
    ];
  }
}

function saveQuickAccess(ids) {
  localStorage.setItem(QUICK_ACCESS_KEY, JSON.stringify(ids));
}

export default function ModelChooser({ models, selectedId, onSelect }) {
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quickAccess, setQuickAccess] = useState(loadQuickAccess);
  const [search, setSearch] = useState('');
  const panelRef = useRef(null);
  const btnRef = useRef(null);

  useEffect(() => {
    saveQuickAccess(quickAccess);
  }, [quickAccess]);

  useEffect(() => {
    if (!open) return;
    function handleClick(e) {
      if (panelRef.current && !panelRef.current.contains(e.target) && btnRef.current && !btnRef.current.contains(e.target)) {
        setOpen(false);
        setSettingsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  const selectedModel = models.find(m => m.id === selectedId);
  const quickModels = models.filter(m => quickAccess.includes(m.id));
  const otherModels = models.filter(m => !quickAccess.includes(m.id));
  const filtered = search
    ? models.filter(m => m.name.toLowerCase().includes(search.toLowerCase()) || m.id.toLowerCase().includes(search.toLowerCase()))
    : null;

  function toggleQuickAccess(modelId) {
    setQuickAccess(prev =>
      prev.includes(modelId) ? prev.filter(id => id !== modelId) : [...prev, modelId]
    );
  }

  return (
    <div className="model-chooser-wrap">
      <button
        ref={btnRef}
        className="model-chooser-btn"
        onClick={() => { setOpen(!open); setSettingsOpen(false); setSearch(''); }}
      >
        <span className="model-chooser-label">{selectedModel?.name || 'Select model'}</span>
        {selectedModel?.provider === 'opencode' && <span className="provider-badge oc">OC</span>}
        {selectedModel?.provider === 'openrouter' && <span className="provider-badge or">OR</span>}
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="model-chooser-panel" ref={panelRef}>
          <div className="model-chooser-header">
            <input
              className="model-search"
              type="text"
              placeholder="Search models..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              autoFocus
            />
            <button
              className={`model-settings-btn ${settingsOpen ? 'active' : ''}`}
              onClick={() => setSettingsOpen(!settingsOpen)}
              title={settingsOpen ? 'Done' : 'Configure quick access'}
            >
              {settingsOpen ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <polyline points="20 6 9 17 4 12"/>
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
                </svg>
              )}
            </button>
          </div>

          {settingsOpen && (
            <div className="model-settings-header-label">
              Toggle models for quick access
            </div>
          )}

          {settingsOpen ? (
            <div className="model-chooser-list">
              {models.map(m => (
                <div
                  key={m.id}
                  className="model-chooser-item settings-item"
                  onClick={() => toggleQuickAccess(m.id)}
                >
                  <div className="settings-item-left">
                    <span className="model-name">{m.name}</span>
                    <span className={`provider-badge ${m.provider === 'opencode' ? 'oc' : 'or'}`}>
                      {m.provider === 'opencode' ? 'OC' : 'OR'}
                    </span>
                  </div>
                  <div className={`toggle-switch ${quickAccess.includes(m.id) ? 'on' : ''}`}>
                    <div className="toggle-knob" />
                  </div>
                </div>
              ))}
            </div>
          ) : filtered ? (
            <div className="model-chooser-list">
              {filtered.length === 0 && <div className="model-empty">No models found</div>}
              {filtered.map(m => (
                <div
                  key={m.id}
                  className={`model-chooser-item ${m.id === selectedId ? 'active' : ''}`}
                  onClick={() => { onSelect(m.id); setOpen(false); }}
                >
                  <span className="model-name">{m.name}</span>
                  <span className={`provider-badge ${m.provider === 'opencode' ? 'oc' : 'or'}`}>
                    {m.provider === 'opencode' ? 'OC' : 'OR'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="model-chooser-list">
              {quickModels.length > 0 && (
                <>
                  <div className="model-section-label">Quick Access</div>
                  {quickModels.map(m => (
                    <div
                      key={m.id}
                      className={`model-chooser-item ${m.id === selectedId ? 'active' : ''}`}
                      onClick={() => { onSelect(m.id); setOpen(false); }}
                    >
                      <span className="model-star">★</span>
                      <span className="model-name">{m.name}</span>
                      <span className={`provider-badge ${m.provider === 'opencode' ? 'oc' : 'or'}`}>
                        {m.provider === 'opencode' ? 'OC' : 'OR'}
                      </span>
                    </div>
                  ))}
                </>
              )}
              {otherModels.length > 0 && (
                <>
                  <div className="model-section-label">All Models</div>
                  {otherModels.map(m => (
                    <div
                      key={m.id}
                      className={`model-chooser-item ${m.id === selectedId ? 'active' : ''}`}
                      onClick={() => { onSelect(m.id); setOpen(false); }}
                    >
                      <span className="model-name">{m.name}</span>
                      <span className={`provider-badge ${m.provider === 'opencode' ? 'oc' : 'or'}`}>
                        {m.provider === 'opencode' ? 'OC' : 'OR'}
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
