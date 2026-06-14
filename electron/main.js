const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');
const os = require('os');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    icon: path.join(__dirname, '..', 'logo.ico'),
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0b0b0b',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,
    },
  });

  const isDev = process.argv.includes('--dev') || process.env.NODE_ENV === 'development';

  if (isDev) {
    mainWindow.loadURL('http://localhost:9000');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

const DANGEROUS_TOOLS = ['delete_file', 'run_command'];
const AUTOPILOT_MODEL = 'google/gemma-4-31b-it:free';
const permissionPending = new Map();

function callOpenRouterDirect(apiKey, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = https.request({
      hostname: 'openrouter.ai',
      path: '/api/v1/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Content-Length': Buffer.byteLength(data),
      },
    }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve(parsed.choices?.[0]?.message?.content || '');
        } catch (e) {
          resolve('');
        }
      });
    });
    req.on('error', (err) => reject(err.message));
    req.write(data);
    req.end();
  });
}

ipcMain.handle('tool:permission-request', async (event, data) => {
  return new Promise((resolve) => {
    const requestId = 'perm-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    permissionPending.set(requestId, { resolve });
    webContents = event.sender;
    webContents.send('tool:permission-ask', { requestId, ...data });
    setTimeout(() => {
      if (permissionPending.has(requestId)) {
        permissionPending.get(requestId).resolve({ approved: false, reason: 'Timed out' });
        permissionPending.delete(requestId);
      }
    }, 120000);
  });
});

ipcMain.on('tool:permission-response', (event, { requestId, approved, reason }) => {
  const pending = permissionPending.get(requestId);
  if (pending) {
    pending.resolve({ approved, reason: reason || '' });
    permissionPending.delete(requestId);
  }
});

async function checkAutopilot(apiKey, toolName, args) {
  try {
    const description = toolName === 'delete_file'
      ? `Delete file: ${args.file_name}`
      : `Run command: ${args.command}`;

    const reply = await callOpenRouterDirect(apiKey, {
      model: AUTOPILOT_MODEL,
      messages: [
        {
          role: 'system',
          content: 'You are a safety checker. Analyze if the following action is safe to execute automatically. A delete_file is safe if it is NOT a critical system file (like package.json, main.js, App.jsx, etc). A run_command is safe if it does NOT contain: rm -rf, del /s, format, shutdown, restart, kill, apt install, npm install -g, sudo. Reply ONLY with "SAFE" or "UNSAFE" followed by a one-line reason.'
        },
        { role: 'user', content: description }
      ],
    });
    const text = (reply || '').trim().toUpperCase();
    return text.startsWith('SAFE');
  } catch (e) {
    console.log('[Autopilot] Check failed, defaulting to ask user:', e.message);
    return false;
  }
}

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

function getFileTree(dirPath) {
  const items = fs.readdirSync(dirPath, { withFileTypes: true });
  const tree = [];
  for (const item of items) {
    const itemPath = path.join(dirPath, item.name);
    tree.push({
      name: item.name,
      path: itemPath,
      type: item.isDirectory() ? 'directory' : 'file',
      children: item.isDirectory() ? getFileTree(itemPath) : [],
    });
  }
  return tree;
}

const MAX_LOOPS = 5;

const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Use this when you need to view the contents of an existing file before editing it or to understand the project structure.',
      parameters: {
        type: 'object',
        properties: {
          file_name: { type: 'string', description: 'The name of the file to read.' },
        },
        required: ['file_name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_or_update_file',
      description: 'Use this to create a new file or completely overwrite an existing file with new/updated code.',
      parameters: {
        type: 'object',
        properties: {
          file_name: { type: 'string', description: 'The full name of the file including extension.' },
          code: { type: 'string', description: 'The complete code content to write into the file.' },
        },
        required: ['file_name', 'code'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_file',
      description: 'Use this when the user explicitly asks to delete a file from the project.',
      parameters: {
        type: 'object',
        properties: {
          file_name: { type: 'string', description: 'The name of the file to delete.' },
        },
        required: ['file_name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Use this when the user requests to execute a terminal or shell command.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'The exact command script to run.' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'generate_image_prompt',
      description: 'Use this to output a structured prompt for our external image generator when a photo is requested.',
      parameters: {
        type: 'object',
        properties: {
          photo_filename: { type: 'string', description: 'Desired name for the output image file.' },
          image_prompt: { type: 'string', description: 'Detailed description of how the image should look.' },
        },
        required: ['photo_filename', 'image_prompt'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'explore_directory',
      description: 'Use this tool to list all files and folders inside the user\'s workspace directory. Use this at the start of a chat or when you need to understand the project structure before reading or modifying files.',
      parameters: {
        type: 'object',
        properties: {},
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search',
      description: 'Search for a text pattern inside all files in the project folder. Returns matching lines with file names and line numbers. Use this to find where a function, variable, or text is used across the codebase.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'The text or regex pattern to search for.' },
        },
        required: ['query'],
      },
    },
  },
];

function sanitizeContent(text) {
  if (!text) return '';
  let cleaned = text;

  cleaned = cleaned.replace(/```json\s*\{[\s\S]*?"name"\s*:\s*"[^"]+"\s*,\s*"arguments"[\s\S]*?\}\s*```/g, '');
  cleaned = cleaned.replace(/\{"name"\s*:\s*"[^"]+"\s*,\s*"arguments"\s*:\s*(?:\{[^}]*\}|"[^"]*")\}/g, '');
  cleaned = cleaned.replace(/\{"type"\s*:\s*"function"\s*,\s*"function"\s*:\s*\{[\s\S]*?\}\}/g, '');
  cleaned = cleaned.replace(/\{"function"\s*:\s*\{"name"\s*:\s*"[^"]+"\s*,\s*"arguments"[\s\S]*?\}\}/g, '');
  cleaned = cleaned.replace(/\{"tool_calls"\s*:\s*\[[\s\S]*?\]\}/g, '');
  cleaned = cleaned.replace(/"name"\s*:\s*"(read_file|create_or_update_file|delete_file|run_command|generate_image_prompt|explore_directory|search)"\s*,\s*"arguments"\s*:\s*\{[\s\S]*?\}/g, '');
  cleaned = cleaned.replace(/<function_calls>[\s\S]*?<\/function_calls>/g, '');
  cleaned = cleaned.replace(/<tool_call>[\s\S]*?<\/tool_call>/g, '');
  cleaned = cleaned.replace(/\["(read_file|create_or_update_file|delete_file|run_command|generate_image_prompt|explore_directory|search)"\s*,\s*\{[\s\S]*?\}\]/g, '');

  cleaned = cleaned.replace(/\n{3,}/g, '\n\n');

  return cleaned;
}

function generateImage(prompt, apiKey, projectPath, filename) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ inputs: prompt });
    const req = https.request({
      hostname: 'api-inference.huggingface.co',
      path: '/models/black-forest-labs/FLUX.1-schnell',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Content-Length': Buffer.byteLength(data),
      },
    }, (res) => {
      if (res.statusCode === 503) {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            const info = JSON.parse(body);
            resolve({ success: false, loading: true, estimated_time: info.estimated_time || 30 });
          } catch (e) {
            resolve({ success: false, error: 'Model is loading, try again later.' });
          }
        });
        return;
      }
      if (!res.statusCode.toString().startsWith('2')) {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          resolve({ success: false, error: `Hugging Face API error (${res.statusCode}): ${body.slice(0, 200)}` });
        });
        return;
      }
      const chunks = [];
      res.on('data', (chunk) => { chunks.push(chunk); });
      res.on('end', () => {
        const imageBuffer = Buffer.concat(chunks);
        const filePath = path.join(projectPath, filename);
        try {
          const dir = path.dirname(filePath);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(filePath, imageBuffer);
          resolve({ success: true, content: `Image saved to ${filename}`, filePath });
        } catch (err) {
          resolve({ success: false, error: `Failed to save image: ${err.message}` });
        }
      });
    });
    req.on('error', (err) => resolve({ success: false, error: `Request failed: ${err.message}` }));
    req.setTimeout(60000, () => { req.destroy(); resolve({ success: false, error: 'Image generation timed out (60s)' }); });
    req.write(data);
    req.end();
  });
}

function handleToolCall(functionCall, projectPath, hfToken) {
  const name = functionCall.name;
  let args = {};
  try {
    args = typeof functionCall.arguments === 'string'
      ? JSON.parse(functionCall.arguments)
      : functionCall.arguments;
  } catch (e) {
    return { success: false, content: `Failed to parse arguments: ${e.message}` };
  }

  const filePath = args.file_name ? path.join(projectPath, args.file_name) : null;

  switch (name) {
    case 'read_file': {
      try {
        if (!fs.existsSync(filePath)) {
          return { success: false, content: `File not found: ${args.file_name}` };
        }
        const content = fs.readFileSync(filePath, 'utf-8');
        return { success: true, content: content || '(This file is empty)' };
      } catch (err) {
        return { success: false, content: `Error reading file: ${err.message}` };
      }
    }

    case 'create_or_update_file': {
      try {
        const dir = path.dirname(filePath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(filePath, args.code, 'utf-8');
        return { success: true, content: `File "${args.file_name}" has been written successfully.` };
      } catch (err) {
        return { success: false, content: `Error writing file: ${err.message}` };
      }
    }

    case 'delete_file': {
      try {
        if (!fs.existsSync(filePath)) {
          return { success: false, content: `File not found: ${args.file_name}` };
        }
        fs.rmSync(filePath, { recursive: true, force: true });
        return { success: true, content: `File "${args.file_name}" has been deleted.` };
      } catch (err) {
        return { success: false, content: `Error deleting file: ${err.message}` };
      }
    }

    case 'run_command': {
      try {
        const { execSync } = require('child_process');
        const output = execSync(args.command, { cwd: projectPath, encoding: 'utf-8', timeout: 30000 });
        return { success: true, content: output || 'Command executed successfully (no output).' };
      } catch (err) {
        return { success: false, content: `Command failed: ${err.message}` };
      }
    }

    case 'generate_image_prompt': {
      if (!hfToken) {
        return { success: false, content: 'No Hugging Face API token configured. Please add your HF_TOKEN to the Settings.' };
      }
      const ext = args.photo_filename.includes('.') ? '' : '.png';
      const filename = args.photo_filename + ext;
      return generateImage(args.image_prompt, hfToken, projectPath, filename);
    }

    case 'explore_directory': {
      try {
        if (!projectPath) {
          return { success: false, content: 'No project folder is open. Ask the user to open a folder first.' };
        }
        function buildTree(dirPath, indent, depth) {
          if (depth > 6) return '';
          const items = fs.readdirSync(dirPath, { withFileTypes: true });
          const lines = [];
          for (const item of items) {
            if (item.name === 'node_modules' || item.name === '.git' || item.name === '.next' || item.name === 'dist' || item.name === '__pycache__') continue;
            const prefix = item.isDirectory() ? '[DIR] ' : '[FILE] ';
            lines.push(indent + prefix + item.name);
            if (item.isDirectory()) {
              const subLines = buildTree(path.join(dirPath, item.name), indent + '  ', depth + 1);
              if (subLines) lines.push(subLines);
            }
          }
          return lines.join('\n');
        }
        const tree = buildTree(projectPath, '', 0);
        return { success: true, content: tree || 'The folder is empty. There are no files or subdirectories in this project.' };
      } catch (err) {
        return { success: false, content: `Error exploring directory: ${err.message}` };
      }
    }

    case 'search': {
      try {
        if (!projectPath) {
          return { success: false, content: 'No project folder is open. Ask the user to open a folder first.' };
        }
        const SKIP_DIRS = ['node_modules', '.git', '.next', 'dist', '__pycache__', '.vscode', '.idea'];
        const results = [];
        let matchCount = 0;
        const MAX_RESULTS = 50;

        function searchDir(dirPath) {
          if (matchCount >= MAX_RESULTS) return;
          const items = fs.readdirSync(dirPath, { withFileTypes: true });
          for (const item of items) {
            if (matchCount >= MAX_RESULTS) return;
            if (item.isDirectory()) {
              if (!SKIP_DIRS.includes(item.name)) {
                searchDir(path.join(dirPath, item.name));
              }
            } else {
              const filePath = path.join(dirPath, item.name);
              try {
                const ext = path.extname(item.name).toLowerCase();
                const skipExts = ['.png', '.jpg', '.jpeg', '.gif', '.ico', '.woff', '.woff2', '.ttf', '.exe', '.dll', '.so', '.dylib', '.zip', '.tar', '.gz'];
                if (skipExts.includes(ext)) continue;

                const content = fs.readFileSync(filePath, 'utf-8');
                const lines = content.split('\n');
                for (let i = 0; i < lines.length; i++) {
                  if (matchCount >= MAX_RESULTS) return;
                  if (lines[i].includes(args.query)) {
                    const relPath = path.relative(projectPath, filePath);
                    results.push(`${relPath}:${i + 1}: ${lines[i].trim()}`);
                    matchCount++;
                  }
                }
              } catch (_) {}
            }
          }
        }

        searchDir(projectPath);
        if (results.length === 0) {
          return { success: true, content: `No matches found for "${args.query}"` };
        }
        const output = results.join('\n');
        const suffix = matchCount >= MAX_RESULTS ? `\n\n(Showing first ${MAX_RESULTS} matches)` : '';
        return { success: true, content: output + suffix };
      } catch (err) {
        return { success: false, content: `Error searching: ${err.message}` };
      }
    }

    default:
      return { success: false, content: `Unknown tool: ${name}` };
  }
}

const SYSTEM_PROMPT = `You are a coding assistant integrated into a custom software application. You have access to the user's project folder and can read, create, update, and delete files, run terminal commands, explore the directory structure, and search across all files.

IMPORTANT RULES:
1. At the start of a new chat or when you need to understand the project structure, use the explore_directory tool first to see all files and folders.
2. When the user asks you to edit or modify an existing file, you MUST first use the read_file tool to read its contents, then use create_or_update_file with the complete updated code.
3. When you need to find where something is used, defined, or referenced, use the search tool to search across all files in the project.
4. Always confirm what you did after completing an action (e.g., "I've created the file" or "I've updated the file").
5. Write clean, production-quality code.
6. Always respond to the user with a text message after performing any action.

CRITICAL: NEVER write function execution blocks, JSON schemas, tool call structures, or any programmatic trigger syntax as standard markdown text in your chat response. If you need to call a tool, you MUST use the native API function-calling feature exclusively. Your visible text responses must be plain conversational language only — no JSON, no function schemas, no code-like trigger patterns.`;

ipcMain.handle('dialog:openFolder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
  });
  if (result.canceled) return null;
  const dirPath = result.filePaths[0];
  return {
    name: path.basename(dirPath),
    path: dirPath,
    type: 'directory',
    children: getFileTree(dirPath),
  };
});

ipcMain.handle('dir:read', async (_event, dirPath) => {
  try {
    return {
      name: path.basename(dirPath),
      path: dirPath,
      type: 'directory',
      children: getFileTree(dirPath),
    };
  } catch (e) {
    return null;
  }
});

const dirWatchers = new Map();

ipcMain.handle('dir:watch', async (event, dirPath) => {
  const webContents = event.sender;
  const id = dirPath;

  if (dirWatchers.has(id)) {
    dirWatchers.get(id).close();
  }

  try {
    const watcher = fs.watch(dirPath, { recursive: true }, () => {
      if (!webContents.isDestroyed()) {
        try {
          const tree = {
            name: path.basename(dirPath),
            path: dirPath,
            type: 'directory',
            children: getFileTree(dirPath),
          };
          webContents.send('dir:changed', tree);
        } catch (_) {}
      }
    });
    dirWatchers.set(id, watcher);
    return true;
  } catch (e) {
    return false;
  }
});

ipcMain.handle('dir:unwatch', async (_event, dirPath) => {
  const watcher = dirWatchers.get(dirPath);
  if (watcher) {
    watcher.close();
    dirWatchers.delete(dirPath);
  }
  return true;
});

ipcMain.handle('file:read', async (_event, filePath) => {
  return fs.readFileSync(filePath, 'utf-8');
});

ipcMain.handle('file:write', async (_event, filePath, content) => {
  fs.writeFileSync(filePath, content, 'utf-8');
  return true;
});

ipcMain.handle('file:rename', async (_event, oldPath, newPath) => {
  fs.renameSync(oldPath, newPath);
  return true;
});

ipcMain.handle('file:delete', async (_event, filePath) => {
  fs.rmSync(filePath, { recursive: true });
  return true;
});

ipcMain.handle('file:create', async (_event, dirPath, fileName, isDirectory) => {
  const fullPath = path.join(dirPath, fileName);
  if (isDirectory) {
    fs.mkdirSync(fullPath);
  } else {
    fs.writeFileSync(fullPath, '', 'utf-8');
  }
  return fullPath;
});

ipcMain.handle('window:minimize', () => mainWindow.minimize());
ipcMain.handle('window:maximize', () => {
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.handle('window:close', () => mainWindow.close());

ipcMain.handle('app:get-documents-path', async () => {
  return path.join(os.homedir(), 'Documents');
});

ipcMain.handle('app:ensure-project-folder', async (_event, folderName) => {
  const docsPath = path.join(os.homedir(), 'Documents');
  const projectPath = path.join(docsPath, folderName);
  if (!fs.existsSync(projectPath)) {
    fs.mkdirSync(projectPath, { recursive: true });
  }
  return projectPath;
});

ipcMain.handle('api:openrouter', async (_event, apiKey, body) => {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = https.request({
      hostname: 'openrouter.ai',
      path: '/api/v1/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Content-Length': Buffer.byteLength(data),
      },
    }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, data: null, error: body.slice(0, 200) });
        }
      });
    });
    req.on('error', (err) => reject(err.message));
    req.write(data);
    req.end();
  });
});

ipcMain.handle('api:openrouter-stream', async (event, apiKey, body) => {
  const webContents = event.sender;
  const streamId = 'stream-' + Date.now();
  console.log('[Main] Stream request starting, streamId:', streamId);
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ ...body, stream: true });
    const req = https.request({
      hostname: 'openrouter.ai',
      path: '/api/v1/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Content-Length': Buffer.byteLength(data),
      },
    }, (res) => {
      console.log('[Main] Stream response status:', res.statusCode);
      if (res.statusCode === 429 || res.statusCode === 502 || res.statusCode === 503) {
        let errBody = '';
        res.on('data', (chunk) => { errBody += chunk; });
        res.on('end', () => {
          console.log('[Main] Stream error body:', errBody.slice(0, 200));
          webContents.send('stream-chunk', { id: streamId, done: true, error: `Server busy (${res.statusCode})` });
          resolve({ status: res.statusCode });
        });
        return;
      }
      if (!res.statusCode.toString().startsWith('2')) {
        let errBody = '';
        res.on('data', (chunk) => { errBody += chunk; });
        res.on('end', () => {
          console.log('[Main] Stream error body:', errBody.slice(0, 200));
          webContents.send('stream-chunk', { id: streamId, done: true, error: `API ${res.statusCode}` });
          resolve({ status: res.statusCode });
        });
        return;
      }
      let buffer = '';
      let resolved = false;
      res.on('data', (chunk) => {
        buffer += chunk.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;
          const payload = trimmed.slice(6);
          if (payload === '[DONE]') {
            console.log('[Main] Stream done');
            if (!resolved) {
              resolved = true;
              webContents.send('stream-chunk', { id: streamId, done: true });
              resolve({ status: res.statusCode });
            }
            return;
          }
          try {
            const parsed = JSON.parse(payload);
            const content = parsed.choices?.[0]?.delta?.content || '';
            if (content) {
              console.log('[Main] Stream chunk:', content.slice(0, 30));
              webContents.send('stream-chunk', { id: streamId, content, done: false });
            }
          } catch (_) {}
        }
      });
      res.on('end', () => {
        console.log('[Main] Stream response ended');
        if (!resolved) {
          resolved = true;
          webContents.send('stream-chunk', { id: streamId, done: true });
          resolve({ status: res.statusCode });
        }
      });
    });
    req.on('error', (err) => {
      console.error('[Main] Stream request error:', err.message);
      webContents.send('stream-chunk', { id: streamId, done: true, error: err.message });
      reject(err.message);
    });
    req.write(data);
    req.end();
  });
});

ipcMain.handle('api:agent-stream', async (event, apiKey, body) => {
  const webContents = event.sender;
  const streamId = 'stream-' + Date.now();
  console.log('[AgentStream] Starting, streamId:', streamId);
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ ...body, stream: true });
    const req = https.request({
      hostname: 'openrouter.ai',
      path: '/api/v1/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Content-Length': Buffer.byteLength(data),
      },
    }, (res) => {
      console.log('[AgentStream] Stream response status:', res.statusCode);
      if (res.statusCode === 429 || res.statusCode === 502 || res.statusCode === 503) {
        let errBody = '';
        res.on('data', (chunk) => { errBody += chunk; });
        res.on('end', () => {
          console.log('[AgentStream] Stream error body:', errBody.slice(0, 200));
          webContents.send('stream-chunk', { id: streamId, done: true, error: `Server busy (${res.statusCode})` });
          resolve({ status: res.statusCode, data: null, error: errBody.slice(0, 300) });
        });
        return;
      }
      if (!res.statusCode.toString().startsWith('2')) {
        let errBody = '';
        res.on('data', (chunk) => { errBody += chunk; });
        res.on('end', () => {
          console.log('[AgentStream] Stream error body:', errBody.slice(0, 200));
          webContents.send('stream-chunk', { id: streamId, done: true, error: `API ${res.statusCode}` });
          resolve({ status: res.statusCode, data: null, error: errBody.slice(0, 300) });
        });
        return;
      }
      let buffer = '';
      let resolved = false;
      let fullContent = '';
      let fullToolCalls = null;
      res.on('data', (chunk) => {
        buffer += chunk.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;
          const payload = trimmed.slice(6);
          if (payload === '[DONE]') {
            console.log('[AgentStream] Stream done');
            if (!resolved) {
              resolved = true;
              webContents.send('stream-chunk', { id: streamId, done: true });
              resolve({
                status: res.statusCode,
                data: {
                  choices: [{
                    message: {
                      content: fullContent,
                      tool_calls: fullToolCalls,
                    }
                  }]
                }
              });
            }
            return;
          }
          try {
            const parsed = JSON.parse(payload);
            const delta = parsed.choices?.[0]?.delta;
            if (delta) {
              if (delta.content) {
                fullContent += delta.content;
                const cleanChunk = sanitizeContent(delta.content);
                if (cleanChunk) {
                  webContents.send('stream-chunk', { id: streamId, content: cleanChunk, done: false });
                }
              }
              if (delta.tool_calls) {
                if (!fullToolCalls) fullToolCalls = [];
                for (const tc of delta.tool_calls) {
                  if (fullToolCalls.length <= tc.index) fullToolCalls.push({ id: '', type: 'function', function: { name: '', arguments: '' } });
                  if (tc.id) fullToolCalls[tc.index].id = tc.id;
                  if (tc.function?.name) fullToolCalls[tc.index].function.name = tc.function.name;
                  if (tc.function?.arguments) fullToolCalls[tc.index].function.arguments += tc.function.arguments;
                }
              }
            }
          } catch (_) {}
        }
      });
      res.on('end', () => {
        console.log('[AgentStream] Stream response ended');
        if (!resolved) {
          resolved = true;
          webContents.send('stream-chunk', { id: streamId, done: true });
          resolve({
            status: res.statusCode,
            data: {
              choices: [{
                message: {
                  content: fullContent,
                  tool_calls: fullToolCalls,
                }
              }]
            }
          });
        }
      });
    });
    req.on('error', (err) => {
      console.error('[AgentStream] Stream request error:', err.message);
      webContents.send('stream-chunk', { id: streamId, done: true, error: err.message });
      reject(err.message);
    });
    req.write(data);
    req.end();
  });
});

function callOpenRouterWithTools(apiKey, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = https.request({
      hostname: 'openrouter.ai',
      path: '/api/v1/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Content-Length': Buffer.byteLength(data),
      },
    }, (res) => {
      let resBody = '';
      res.on('data', (chunk) => { resBody += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(resBody) });
        } catch (e) {
          resolve({ status: res.statusCode, data: null, error: resBody.slice(0, 300) });
        }
      });
    });
    req.on('error', (err) => reject(err.message));
    req.write(data);
    req.end();
  });
}

function streamOpenRouterWithTools(apiKey, body, webContents) {
  const streamId = 'stream-' + Date.now();
  console.log('[AgentStream] Starting stream, streamId:', streamId);
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ ...body, stream: true });
    const req = https.request({
      hostname: 'openrouter.ai',
      path: '/api/v1/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Content-Length': Buffer.byteLength(data),
      },
    }, (res) => {
      console.log('[AgentStream] Stream response status:', res.statusCode);
      if (res.statusCode === 429 || res.statusCode === 502 || res.statusCode === 503) {
        let errBody = '';
        res.on('data', (chunk) => { errBody += chunk; });
        res.on('end', () => {
          console.log('[AgentStream] Rate limited or server busy:', res.statusCode);
          resolve({ status: res.statusCode, data: null, error: errBody.slice(0, 300) });
        });
        return;
      }
      if (!res.statusCode.toString().startsWith('2')) {
        let errBody = '';
        res.on('data', (chunk) => { errBody += chunk; });
        res.on('end', () => {
          console.log('[AgentStream] API error:', res.statusCode);
          resolve({ status: res.statusCode, data: null, error: errBody.slice(0, 300) });
        });
        return;
      }
      let buffer = '';
      let resolved = false;
      let fullContent = '';
      let fullToolCalls = null;
      res.on('data', (chunk) => {
        buffer += chunk.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;
          const payload = trimmed.slice(6);
          if (payload === '[DONE]') {
            console.log('[AgentStream] Stream done');
            if (!resolved) {
              resolved = true;
              resolve({
                status: res.statusCode,
                data: {
                  choices: [{
                    message: {
                      content: fullContent,
                      tool_calls: fullToolCalls,
                    }
                  }]
                }
              });
            }
            return;
          }
          try {
            const parsed = JSON.parse(payload);
            const delta = parsed.choices?.[0]?.delta;
            if (delta) {
              if (delta.content) {
                fullContent += delta.content;
                const cleanChunk = sanitizeContent(delta.content);
                if (cleanChunk) {
                  webContents.send('stream-chunk', { id: streamId, content: cleanChunk, done: false });
                }
              }
              if (delta.tool_calls) {
                if (!fullToolCalls) fullToolCalls = [];
                for (const tc of delta.tool_calls) {
                  if (fullToolCalls.length <= tc.index) fullToolCalls.push({ id: '', type: 'function', function: { name: '', arguments: '' } });
                  if (tc.id) fullToolCalls[tc.index].id = tc.id;
                  if (tc.function?.name) fullToolCalls[tc.index].function.name = tc.function.name;
                  if (tc.function?.arguments) fullToolCalls[tc.index].function.arguments += tc.function.arguments;
                }
              }
            }
          } catch (_) {}
        }
      });
      res.on('end', () => {
        console.log('[AgentStream] Stream response ended');
        if (!resolved) {
          resolved = true;
          resolve({
            status: res.statusCode,
            data: {
              choices: [{
                message: {
                  content: fullContent,
                  tool_calls: fullToolCalls,
                }
              }]
            }
          });
        }
      });
    });
    req.on('error', (err) => {
      console.error('[AgentStream] Stream request error:', err.message);
      reject(err.message);
    });
    req.write(data);
    req.end();
  });
}

ipcMain.handle('api:agent-loop', async (event, apiKey, messages, model, projectPath, hfToken, autopilot) => {
  const webContents = event.sender;

  const history = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...messages.map(m => ({ role: m.role, content: m.content })),
  ];
  let loopCount = 0;

  console.log('[AgentLoop] Starting, max loops:', MAX_LOOPS, 'project:', projectPath);

  while (loopCount < MAX_LOOPS) {
    loopCount++;
    console.log(`[AgentLoop] Loop ${loopCount}/${MAX_LOOPS}, history length: ${history.length}`);

    const response = await streamOpenRouterWithTools(apiKey, {
      model,
      messages: history,
      tools: TOOL_DEFINITIONS,
      tool_choice: 'auto',
    }, webContents);

    if (response.status === 429 || response.status === 502 || response.status === 503) {
      console.log('[AgentLoop] Rate limited or server busy:', response.status);
      webContents.send('stream-chunk', { done: true, error: `Server busy (${response.status}). Try again.` });
      return { status: response.status };
    }

    if (!response.data) {
      console.log('[AgentLoop] No response data:', response.error);
      const errMsg = response.error || 'API returned empty response. The model may not support this feature. Try a different model.';
      webContents.send('stream-chunk', { done: true, error: errMsg });
      return { status: response.status };
    }

    const choice = response.data.choices?.[0];
    if (!choice) {
      console.log('[AgentLoop] No choices in response');
      webContents.send('stream-chunk', { done: true, error: 'Model returned no choices. Try a different model.' });
      return { status: response.status };
    }

    const message = choice.message;
    const toolCalls = message.tool_calls;

    if (!message.content && (!toolCalls || toolCalls.length === 0)) {
      console.log('[AgentLoop] Empty response - no content and no tool calls');
      webContents.send('stream-chunk', { content: 'I received an empty response from the model. This can happen with some models. Please try sending your message again or switch to a different model.', done: false });
      webContents.send('stream-chunk', { done: true });
      return { status: response.status };
    }

    if (toolCalls && toolCalls.length > 0) {
      console.log(`[AgentLoop] Got ${toolCalls.length} tool call(s):`, toolCalls.map(tc => tc.function.name).join(', '));

      const assistantMsg = {
        role: 'assistant',
        content: message.content || null,
        tool_calls: toolCalls.map(tc => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.function.name, arguments: tc.function.arguments },
        })),
      };
      history.push(assistantMsg);

      for (const tc of toolCalls) {
        const args = typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments) : tc.function.arguments;
        const isDangerous = DANGEROUS_TOOLS.includes(tc.function.name);

        if (isDangerous) {
          let approved = false;
          if (autopilot) {
            console.log(`[AgentLoop] Autopilot checking: ${tc.function.name}`);
            webContents.send('agent:tool-result', {
              id: tc.id, name: tc.function.name, label: `Checking: ${tc.function.name}...`,
              success: true, preview: 'Autopilot is evaluating safety', pending: true,
            });
            approved = await checkAutopilot(apiKey, tc.function.name, args);
          } else {
            console.log(`[AgentLoop] Requesting permission: ${tc.function.name}`);
            webContents.send('agent:tool-result', {
              id: tc.id, name: tc.function.name,
              label: tc.function.name === 'delete_file' ? `Delete ${args.file_name}?` : `Run: ${args.command}`,
              success: true, preview: 'Waiting for your approval', pending: true,
            });
            const permResult = await new Promise((resolve) => {
              const requestId = 'perm-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
              permissionPending.set(requestId, { resolve });
              webContents.send('tool:permission-ask', {
                requestId,
                toolName: tc.function.name,
                args,
                label: tc.function.name === 'delete_file' ? `Delete file: ${args.file_name}` : `Run command: ${args.command}`,
              });
              setTimeout(() => {
                if (permissionPending.has(requestId)) {
                  permissionPending.get(requestId).resolve({ approved: false, reason: 'Timed out' });
                  permissionPending.delete(requestId);
                }
              }, 120000);
            });
            approved = permResult.approved;
          }

          if (!approved) {
            console.log(`[AgentLoop] Permission denied for: ${tc.function.name}`);
            webContents.send('agent:tool-result', {
              id: tc.id, name: tc.function.name, label: `Denied: ${tc.function.name}`,
              success: false, preview: 'Permission denied', pending: false,
            });
            history.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: `Permission denied by user. The user chose not to execute this action. Do NOT try again. Respond to the user explaining what you wanted to do.`,
            });
            continue;
          }
        }

        console.log(`[AgentLoop] Executing: ${tc.function.name}`);
        const result = handleToolCall(tc.function, projectPath, hfToken);

        let toolLabel = tc.function.name;
        if (tc.function.name === 'read_file') toolLabel = `Read ${args.file_name || 'file'}`;
        else if (tc.function.name === 'create_or_update_file') toolLabel = `Wrote ${args.file_name || 'file'}`;
        else if (tc.function.name === 'delete_file') toolLabel = `Deleted ${args.file_name || 'file'}`;
        else if (tc.function.name === 'run_command') toolLabel = `Ran: ${args.command || 'command'}`;
        else if (tc.function.name === 'generate_image_prompt') toolLabel = `Generated image: ${args.photo_filename || 'photo'}`;
        else if (tc.function.name === 'explore_directory') toolLabel = 'Explored directory structure';
        else if (tc.function.name === 'search') toolLabel = `Searched: ${args.query || 'query'}`;

        webContents.send('agent:tool-result', {
          id: tc.id,
          name: tc.function.name,
          label: toolLabel,
          success: result.success,
          preview: result.content?.slice(0, 150) || '',
          pending: false,
        });

        history.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: result.content,
        });
      }

      continue;
    }

    console.log('[AgentLoop] No tool calls, final response received');
    if (!webContents.isDestroyed()) {
      webContents.send('stream-chunk', { done: true });
    }
    return { status: response.status };
  }

  console.log('[AgentLoop] Max loops reached');
  webContents.send('stream-chunk', {
    done: true,
    error: `Reached max tool loops (${MAX_LOOPS}). Stopping to prevent infinite loop.`,
  });
  return { status: 200 };
});
