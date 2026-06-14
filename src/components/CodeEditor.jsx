import React, { useState, useEffect, useRef, useCallback } from 'react';

const Reader = React.lazy(() => import('@monaco-editor/react'));

const EXT_TO_LANG = {
  js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
  py: 'python', rb: 'ruby', java: 'java', cs: 'csharp', go: 'go',
  rs: 'rust', cpp: 'cpp', c: 'c', h: 'c', hpp: 'cpp',
  html: 'html', css: 'css', scss: 'scss', less: 'less',
  json: 'json', xml: 'xml', yaml: 'yaml', yml: 'yaml',
  md: 'markdown', sql: 'sql', sh: 'shell', bash: 'shell',
  php: 'php', swift: 'swift', kt: 'kotlin', dart: 'dart',
};

function getLang(filename) {
  const ext = filename.split('.').pop()?.toLowerCase();
  return EXT_TO_LANG[ext] || 'plaintext';
}

export default function CodeEditor({ openFiles, activeFile, onSelectFile, onCloseFile, onFileContentChange }) {
  const [contents, setContents] = useState({});
  const [loading, setLoading] = useState({});
  const monacoRef = useRef(null);

  useEffect(() => {
    openFiles.forEach((f) => {
      if (!(f.path in contents) && !loading[f.path]) {
        setLoading((prev) => ({ ...prev, [f.path]: true }));
        window.electronAPI.readFile(f.path).then((content) => {
          setContents((prev) => ({ ...prev, [f.path]: content }));
          setLoading((prev) => ({ ...prev, [f.path]: false }));
        });
      }
    });
  }, [openFiles]);

  function handleEditorChange(value) {
    if (activeFile) {
      setContents((prev) => ({ ...prev, [activeFile.path]: value }));
    }
  }

  async function handleSave() {
    if (!activeFile) return;
    const content = contents[activeFile.path];
    if (content !== undefined) {
      await window.electronAPI.writeFile(activeFile.path, content);
    }
  }

  function handleEditorDidMount(editor, monaco) {
    monacoRef.current = monaco;
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, handleSave);
  }

  if (openFiles.length === 0) {
    return null;
  }

  const activeContent = activeFile ? contents[activeFile.path] : '';
  const isLoading = activeFile ? loading[activeFile.path] : false;

  return (
    <div className="code-editor-area" style={{ flex: 1 }}>
      <div className="editor-tabs">
        {openFiles.map((f) => (
          <div
            key={f.path}
            className={`editor-tab ${activeFile?.path === f.path ? 'active' : ''}`}
            onClick={() => onSelectFile(f)}
          >
            <span>{f.name}</span>
            <button
              className="editor-tab-close"
              onClick={(e) => { e.stopPropagation(); onCloseFile(f.path); }}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
      <div className="editor-container">
        {isLoading ? (
          <div className="empty-chat" style={{ height: '100%' }}>
            <p>Loading...</p>
          </div>
        ) : (
          <React.Suspense fallback={<div className="empty-chat" style={{ height: '100%' }}><p>Loading editor...</p></div>}>
            <Reader
              key={activeFile?.path}
              height="100%"
              language={activeFile ? getLang(activeFile.name) : 'plaintext'}
              value={activeContent || ''}
              onChange={handleEditorChange}
              theme="vs-dark"
              onMount={handleEditorDidMount}
              options={{
                minimap: { enabled: false },
                fontSize: 14,
                fontFamily: 'Consolas, "Courier New", monospace',
                scrollBeyondLastLine: false,
                automaticLayout: true,
                tabSize: 2,
                wordWrap: 'on',
              }}
            />
          </React.Suspense>
        )}
      </div>
    </div>
  );
}
