import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../supabase';
import ModelChooser from './ModelChooser';

const MODELS = [
  { id: 'opencode/mimo-v2.5-free', name: 'Mimo V2.5 Free', provider: 'opencode' },
  { id: 'opencode/deepseek-v4-flash-free', name: 'DeepSeek V4 Flash Free', provider: 'opencode' },
  { id: 'opencode/qwen-3.6-plus-free', name: 'Qwen 3.6 Plus Free', provider: 'opencode' },
  { id: 'opencode/big-pickle-free', name: 'Big Pickle Free', provider: 'opencode' },
  { id: 'opencode/north-mini-code-free', name: 'North Mini Code Free', provider: 'opencode' },
  { id: 'opencode/minimax-m3-free', name: 'MiniMax M3 Free', provider: 'opencode' },
  { id: 'deepseek/deepseek-chat-v3-0324:free', name: 'DeepSeek V3', provider: 'openrouter' },
  { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', name: 'Nemotron 3 Ultra', provider: 'openrouter' },
  { id: 'openai/gpt-oss-120b:free', name: 'GPT-OSS 120B', provider: 'openrouter' },
  { id: 'google/gemma-4-31b-it:free', name: 'Gemma 4 31B', provider: 'openrouter' },
  { id: 'qwen/qwen3-coder:free', name: 'Qwen3 Coder', provider: 'openrouter' },
  { id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B', provider: 'openrouter' },
  { id: 'nousresearch/hermes-3-llama-3.1-405b:free', name: 'Hermes 3 405B', provider: 'openrouter' },
];

const GATEKEEPER_MODEL = 'google/gemma-4-31b-it:free';
const HISTORY_LIMIT = 20;
const CONTEXT_SEARCH_LIMIT = 5;

const GATEKEEPER_SYSTEM_PROMPT = `You are a keyword extraction assistant. Analyze the user's message and determine if they are trying to remember, recall, or reference something from an earlier conversation or past interaction.

If they ARE referencing something from the past, extract 2-3 specific keyword search terms that would help find relevant past messages. Return ONLY the keywords separated by commas.

If they are NOT referencing anything from the past (it's a new question or topic), respond with exactly: NONE

Examples:
User: "What did we discuss about the login feature?"
Output: login, authentication, login feature

User: "Can you fix the bug we talked about yesterday?"
Output: bug, fix, yesterday

User: "How do I center a div?"
Output: NONE

User: "Remember when I asked about Supabase RLS?"
Output: Supabase, RLS, Row Level Security

User: "Write a function to sort an array"
Output: NONE

Return ONLY the keywords or NONE. No explanations.`;

async function fetchApiKeys() {
  const { data } = await supabase
    .from('api_keys')
    .select('api_key')
    .eq('service', 'openrouter')
    .eq('is_active', true);
  return data?.map((r) => r.api_key).filter(Boolean) || [];
}

async function fetchHfToken() {
  const { data } = await supabase
    .from('api_keys')
    .select('api_key')
    .eq('service', 'huggingface')
    .eq('is_active', true)
    .limit(1);
  return data?.[0]?.api_key || null;
}

async function callOpenRouterNonStreaming(key, model, messages) {
  const result = await window.electronAPI.callOpenRouter(key, { model, messages });
  if (result.error) throw new Error(result.error);
  return result.data?.choices?.[0]?.message?.content || '';
}

async function extractSearchKeywords(keys, userMessage) {
  try {
    const key = keys[0];
    const response = await callOpenRouterNonStreaming(key, GATEKEEPER_MODEL, [
      { role: 'system', content: GATEKEEPER_SYSTEM_PROMPT },
      { role: 'user', content: userMessage },
    ]);
    const trimmed = response.trim();
    console.log('[Context] Gatekeeper response:', trimmed);
    if (trimmed === 'NONE' || trimmed.includes('NONE')) return null;
    return trimmed.split(',').map((k) => k.trim()).filter(Boolean);
  } catch (err) {
    console.error('[Context] Gatekeeper error:', err.message);
    return null;
  }
}

async function searchPastMessages(keywords, userId, currentChatId) {
  try {
    let allResults = [];
    for (const keyword of keywords) {
      const { data } = await supabase
        .from('messages')
        .select('id, content, role, chat_id, created_at')
        .eq('role', 'assistant')
        .ilike('content', `%${keyword}%`)
        .order('created_at', { ascending: false })
        .limit(5);
      if (data) allResults.push(...data);
    }
    const unique = [];
    const seen = new Set();
    for (const msg of allResults) {
      if (!seen.has(msg.id)) {
        seen.add(msg.id);
        unique.push(msg);
      }
    }
    return unique.slice(0, CONTEXT_SEARCH_LIMIT);
  } catch (err) {
    console.error('[Context] Search error:', err.message);
    return [];
  }
}

function buildPastContextBlock(pastMessages) {
  if (!pastMessages.length) return null;
  const lines = pastMessages.map((m) => {
    const role = m.role === 'assistant' ? 'AI' : 'User';
    const snippet = m.content.slice(0, 200) + (m.content.length > 200 ? '...' : '');
    return `[${role}]: ${snippet}`;
  });
  return `Past Context (from earlier conversations — use if relevant):\n${lines.join('\n\n')}`;
}

function sanitizeDisplayedText(text) {
  if (!text) return '';
  let cleaned = text;
  cleaned = cleaned.replace(/```json\s*\{[\s\S]*?"name"\s*:\s*"[^"]+"\s*,\s*"arguments"[\s\S]*?\}\s*```/g, '');
  cleaned = cleaned.replace(/\{"name"\s*:\s*"[^"]+"\s*,\s*"arguments"\s*:\s*(?:\{[^}]*\}|"[^"]*")\}/g, '');
  cleaned = cleaned.replace(/\{"type"\s*:\s*"function"\s*,\s*"function"\s*:\s*\{[\s\S]*?\}\}/g, '');
  cleaned = cleaned.replace(/\{"function"\s*:\s*\{"name"\s*:\s*"[^"]+"\s*,\s*"arguments"[\s\S]*?\}\}/g, '');
  cleaned = cleaned.replace(/\{"tool_calls"\s*:\s*\[[\s\S]*?\]\}/g, '');
  cleaned = cleaned.replace(/"name"\s*:\s*"(read_file|create_or_update_file|delete_file|run_command|generate_image_prompt|explore_directory)"\s*,\s*"arguments"\s*:\s*\{[\s\S]*?\}/g, '');
  cleaned = cleaned.replace(/<function_calls>[\s\S]*?<\/function_calls>/g, '');
  cleaned = cleaned.replace(/<tool_call>[\s\S]*?<\/tool_call>/g, '');
  cleaned = cleaned.replace(/\["(read_file|create_or_update_file|delete_file|run_command|generate_image_prompt|explore_directory)"\s*,\s*\{[\s\S]*?\}\]/g, '');
  cleaned = cleaned.replace(/\n{3,}/g, '\n\n');
  cleaned = cleaned.trim();
  return cleaned;
}

function RenderMessage({ text }) {
  if (!text) return null;
  const cleanText = sanitizeDisplayedText(text);
  if (!cleanText) return null;
  const parts = cleanText.split(/(```[\s\S]*?```)/g);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('```') && part.endsWith('```')) {
          const lines = part.slice(3, -3);
          const firstNewline = lines.indexOf('\n');
          const lang = firstNewline > -1 ? lines.slice(0, firstNewline).trim() : '';
          const code = firstNewline > -1 ? lines.slice(firstNewline + 1) : lines;
          return (
            <div key={i} className="code-block">
              <div className="code-block-header">
                <span className="code-block-lang">{lang || 'code'}</span>
                <button
                  className="code-block-copy"
                  onClick={() => {
                    navigator.clipboard.writeText(code);
                    const btn = document.querySelectorAll('.code-block-copy')[Math.floor(i / 2)];
                    if (btn) { btn.textContent = 'Copied!'; setTimeout(() => { btn.textContent = 'Copy'; }, 1500); }
                  }}
                >
                  Copy
                </button>
              </div>
              <pre className="code-block-pre"><code>{code}</code></pre>
            </div>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

export default function ChatPanel({ chatId, session, projectPath, onOpenFolder }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [model, setModel] = useState('openai/gpt-oss-120b:free');
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const replyRef = useRef('');
  const [resolvedProjectPath, setResolvedProjectPath] = useState(null);
  const [autopilot, setAutopilot] = useState(() => localStorage.getItem('autopilot') === 'true');
  const [permissionModal, setPermissionModal] = useState(null);
  const pendingPermRef = useRef(null);

  useEffect(() => {
    if (projectPath) {
      setResolvedProjectPath(projectPath);
    } else if (chatId) {
      supabase.from('chats').select('project_path').eq('id', chatId).single().then(({ data }) => {
        if (data?.project_path) {
          setResolvedProjectPath(data.project_path);
        } else {
          const folderName = `deepcoders-project-${Date.now()}`;
          window.electronAPI.ensureProjectFolder(folderName).then((p) => {
            setResolvedProjectPath(p);
          });
        }
      });
    } else {
      const folderName = `deepcoders-project-${Date.now()}`;
      window.electronAPI.ensureProjectFolder(folderName).then((p) => {
        setResolvedProjectPath(p);
      });
    }
  }, [projectPath, chatId]);

  useEffect(() => {
    if (!chatId) { setMessages([]); return; }
    loadMessages();
  }, [chatId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    localStorage.setItem('autopilot', autopilot);
  }, [autopilot]);

  useEffect(() => {
    window.electronAPI.onPermissionAsk((data) => {
      pendingPermRef.current = data.requestId;
      setPermissionModal(data);
    });
    return () => window.electronAPI.removePermissionAskListener();
  }, []);

  async function loadMessages() {
    const { data } = await supabase
      .from('messages')
      .select('*')
      .eq('chat_id', chatId)
      .order('created_at', { ascending: true });
    if (data) setMessages(data);
  }

  function handlePermissionResponse(approved, reason) {
    if (pendingPermRef.current) {
      window.electronAPI.respondPermission(pendingPermRef.current, approved, reason);
      pendingPermRef.current = null;
      setPermissionModal(null);
    }
  }

  async function handleSend() {
    if (!input.trim() || sending || !chatId || !resolvedProjectPath) return;
    const userMsg = input.trim();
    setInput('');
    setSending(true);

    const { error: userMsgError } = await supabase.from('messages').insert([
      { chat_id: chatId, role: 'user', content: userMsg },
    ]);
    if (userMsgError) console.error('[Chat] Failed to save user message:', userMsgError.message);

    const msgId = 'msg-' + Date.now();
    const loadingId = 'loading-' + Date.now();
    const currentToolActions = [];
    setMessages((prev) => [...prev, { id: msgId, role: 'user', content: userMsg }]);
    setMessages((prev) => [...prev, { id: loadingId, role: 'assistant', content: '', streaming: true, toolActions: [] }]);

    const allMsgs = [...messages, { role: 'user', content: userMsg }].map((m) => ({
      role: m.role,
      content: m.content,
    }));
    const conv = allMsgs.slice(-HISTORY_LIMIT);

    let completed = false;
    let fullReply = '';
    replyRef.current = '';

    const safetyTimer = setTimeout(() => {
      if (!completed) {
        completed = true;
        window.electronAPI.removeStreamListener();
        window.electronAPI.removeAgentToolCallListener(); window.electronAPI.removeAgentToolResultListener();
        setMessages((prev) => prev.filter((m) => m.id !== loadingId));
        setMessages((prev) => [...prev, { id: Date.now().toString(), role: 'assistant', content: 'Error: Request timed out after 90s', toolActions: [...currentToolActions] }]);
        setSending(false);
      }
    }, 90000);

    window.electronAPI.onAgentToolResult((data) => {
      if (completed) return;
      console.log('[Agent] Tool result:', data.label, data.success ? '✓' : '✗');
      currentToolActions.push(`${data.success ? '✓' : '✗'} ${data.label}`);
      setMessages((prev) => prev.map((m) =>
        m.id === loadingId ? { ...m, toolActions: [...currentToolActions] } : m
      ));
    });

    window.electronAPI.onStreamChunk((data) => {
      if (data.done) {
        if (completed) return;
        completed = true;
        clearTimeout(safetyTimer);
        window.electronAPI.removeStreamListener();
        window.electronAPI.removeAgentToolCallListener();
        window.electronAPI.removeAgentToolResultListener();
        const finalContent = replyRef.current || 'No response.';
        setMessages((prev) => prev.filter((m) => m.id !== loadingId));
        setMessages((prev) => [...prev, { id: Date.now().toString(), role: 'assistant', content: finalContent, toolActions: [...currentToolActions] }]);
        supabase.from('messages').insert([
          { chat_id: chatId, role: 'assistant', content: finalContent },
        ]).then(({ error }) => {
          if (error) console.error('[Chat] Failed to save assistant message:', error.message);
        });
        setSending(false);
        return;
      }
      if (data.error) {
        if (completed) return;
        completed = true;
        clearTimeout(safetyTimer);
        window.electronAPI.removeStreamListener();
        window.electronAPI.removeAgentToolCallListener(); window.electronAPI.removeAgentToolResultListener();
        setMessages((prev) => prev.filter((m) => m.id !== loadingId));
        const errMsg = `Error: ${data.error}`;
        setMessages((prev) => [...prev, { id: Date.now().toString(), role: 'assistant', content: errMsg }]);
        setSending(false);
        return;
      }
      if (data.content) {
        replyRef.current += data.content;
        fullReply = replyRef.current;
        setMessages((prev) => prev.map((m) =>
          m.id === loadingId ? { ...m, content: fullReply } : m
        ));
      }
    });

    try {
      const keys = await fetchApiKeys();
      if (keys.length === 0) throw new Error('No API keys configured.');

      console.log('[Context] Step 1: Running gatekeeper analysis...');
      const keywords = await extractSearchKeywords(keys, userMsg);

      let finalConv = [...conv];

      if (keywords && keywords.length > 0) {
        console.log('[Context] Step 2: Keywords extracted:', keywords);
        console.log('[Context] Step 3: Searching past messages...');
        const pastMessages = await searchPastMessages(keywords, session.user.id, chatId);
        console.log('[Context] Step 3: Found', pastMessages.length, 'past messages');

        if (pastMessages.length > 0) {
          const contextBlock = buildPastContextBlock(pastMessages);
          console.log('[Context] Step 4: Injecting past context into payload');
          finalConv = [
            { role: 'system', content: contextBlock },
            ...conv,
          ];
        }
      } else {
        console.log('[Context] No past context needed');
      }

      console.log('[Agent] Step 5: Sending to agent loop with', finalConv.length, 'messages');

      const hfToken = await fetchHfToken();
      console.log('[Agent] HF token:', hfToken ? 'found' : 'not found');

      let started = false;
      for (const key of keys) {
        try {
          await window.electronAPI.callAgentLoop(key, finalConv, model, resolvedProjectPath, hfToken, autopilot);
          started = true;
          break;
        } catch (e) {
          continue;
        }
      }

      if (!started && !completed) {
        completed = true;
        clearTimeout(safetyTimer);
        window.electronAPI.removeStreamListener();
        window.electronAPI.removeAgentToolCallListener(); window.electronAPI.removeAgentToolResultListener();
        setMessages((prev) => prev.filter((m) => m.id !== loadingId));
        setMessages((prev) => [...prev, { id: Date.now().toString(), role: 'assistant', content: 'Error: All API keys failed', toolActions: [...currentToolActions] }]);
        setSending(false);
      }
    } catch (err) {
      if (completed) return;
      completed = true;
      clearTimeout(safetyTimer);
      window.electronAPI.removeStreamListener();
      window.electronAPI.removeAgentToolCallListener(); window.electronAPI.removeAgentToolResultListener();
      setMessages((prev) => prev.filter((m) => m.id !== loadingId));
      const errMsg = `Error: ${err.message}`;
      supabase.from('messages').insert([{ chat_id: chatId, role: 'assistant', content: errMsg }]).then(({ error }) => {
        if (error) console.error('[Chat] Failed to save error message:', error.message);
      });
      setMessages((prev) => [...prev, { id: Date.now().toString(), role: 'assistant', content: errMsg }]);
      setSending(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function adjustHeight() {
    const ta = textareaRef.current;
    if (ta) {
      ta.style.height = 'auto';
      ta.style.height = Math.min(ta.scrollHeight, 200) + 'px';
    }
  }

  const showWelcome = !chatId && !projectPath;
  const showEmptyChat = chatId && messages.length === 0;

  return (
    <>
      {showWelcome ? (
        <div className="welcome">
          <h1>Open a project</h1>
          <p>Open a folder to start working with your code.</p>
          <button className="btn-secondary" onClick={onOpenFolder}>
            Open folder
          </button>
        </div>
      ) : (
        <>
          <div className="chat-scroll">
            {showEmptyChat && (
              <div className="welcome" style={{ padding: '20px', flex: 0 }}>
                <h1 style={{ fontSize: 18, fontWeight: 500 }}>New Chat</h1>
                <p>Ask anything about your code.</p>
              </div>
            )}
            {messages.map((msg) => (
              <div key={msg.id} className={`msg ${msg.role}`}>
                <div className="msg-label">{msg.role === 'user' ? 'You' : 'Assistant'}</div>
                <div>
                  {msg.toolActions && msg.toolActions.length > 0 && (
                    <div className="tool-actions">
                      {msg.toolActions.map((action, i) => (
                        <div key={i} className="tool-action">{action}</div>
                      ))}
                    </div>
                  )}
                  {msg.content
                    ? <RenderMessage text={msg.content} />
                    : (msg.streaming ? (msg.toolActions?.length > 0 ? '' : 'Thinking\u2026') : '')}
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          <div className="composer-wrap">
            <div className="composer">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => { setInput(e.target.value); adjustHeight(); }}
                onKeyDown={handleKeyDown}
                placeholder="Plan, build, ask — Enter to send, Shift+Enter newline"
                spellCheck={false}
                rows={1}
              />
              <div className="composer-toolbar">
                <div className="composer-left">
                  <ModelChooser
                    models={MODELS}
                    selectedId={model}
                    onSelect={setModel}
                  />
                  <button
                    className={`autopilot-btn ${autopilot ? 'on' : ''}`}
                    onClick={() => setAutopilot(v => !v)}
                    title={autopilot ? 'Autopilot: ON (Gemini auto-approves safe actions)' : 'Autopilot: OFF (you approve each action)'}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      {autopilot ? (
                        <><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></>
                      ) : (
                        <><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></>
                      )}
                    </svg>
                    <span>{autopilot ? 'Autopilot' : 'Manual'}</span>
                  </button>
                </div>
                <button className="btn-send" onClick={handleSend} disabled={sending || !input.trim() || !chatId}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M12 19V5M5 12l7-7 7 7"/>
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {permissionModal && (
        <div className="permission-overlay">
          <div className="permission-modal">
            <div className="permission-icon">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2">
                <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
                <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
              </svg>
            </div>
            <h3>Action Requires Approval</h3>
            <p className="permission-label">{permissionModal.label}</p>
            <p className="permission-hint">The AI wants to perform this action. Allow it?</p>
            <div className="permission-actions">
              <button className="permission-deny" onClick={() => handlePermissionResponse(false, 'Denied by user')}>Deny</button>
              <button className="permission-allow" onClick={() => handlePermissionResponse(true, 'Approved by user')}>Allow</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
