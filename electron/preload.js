const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  openFolder: () => ipcRenderer.invoke('dialog:openFolder'),
  readDir: (dirPath) => ipcRenderer.invoke('dir:read', dirPath),
  watchDir: (dirPath) => ipcRenderer.invoke('dir:watch', dirPath),
  unwatchDir: (dirPath) => ipcRenderer.invoke('dir:unwatch', dirPath),
  onDirChanged: (callback) => {
    ipcRenderer.on('dir:changed', (_event, data) => callback(data));
  },
  removeDirChangedListener: () => {
    ipcRenderer.removeAllListeners('dir:changed');
  },
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  readFile: (filePath) => ipcRenderer.invoke('file:read', filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke('file:write', filePath, content),
  renameFile: (oldPath, newPath) => ipcRenderer.invoke('file:rename', oldPath, newPath),
  deleteFile: (filePath) => ipcRenderer.invoke('file:delete', filePath),
  createFile: (dirPath, fileName, isDirectory) => ipcRenderer.invoke('file:create', dirPath, fileName, isDirectory),
  callOpenRouter: (apiKey, body) => ipcRenderer.invoke('api:openrouter', apiKey, body),
  callOpenRouterStream: (apiKey, body) => ipcRenderer.invoke('api:openrouter-stream', apiKey, body),
  callAgentLoop: (apiKey, messages, model, projectPath, hfToken, autopilot) => ipcRenderer.invoke('api:agent-loop', apiKey, messages, model, projectPath, hfToken, autopilot),
  getDocumentsPath: () => ipcRenderer.invoke('app:get-documents-path'),
  ensureProjectFolder: (folderName) => ipcRenderer.invoke('app:ensure-project-folder', folderName),
  onStreamChunk: (callback) => {
    ipcRenderer.on('stream-chunk', (_event, data) => callback(data));
  },
  removeStreamListener: () => {
    ipcRenderer.removeAllListeners('stream-chunk');
  },
  onAgentToolCall: (callback) => {
    ipcRenderer.on('agent:tool-call', (_event, data) => callback(data));
  },
  removeAgentToolCallListener: () => {
    ipcRenderer.removeAllListeners('agent:tool-call');
  },
  onAgentToolResult: (callback) => {
    ipcRenderer.on('agent:tool-result', (_event, data) => callback(data));
  },
  removeAgentToolResultListener: () => {
    ipcRenderer.removeAllListeners('agent:tool-result');
  },
  onPermissionAsk: (callback) => {
    ipcRenderer.on('tool:permission-ask', (_event, data) => callback(data));
  },
  removePermissionAskListener: () => {
    ipcRenderer.removeAllListeners('tool:permission-ask');
  },
  respondPermission: (requestId, approved, reason) => {
    ipcRenderer.send('tool:permission-response', { requestId, approved, reason });
  },
});
