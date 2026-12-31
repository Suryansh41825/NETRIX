const { app, BrowserWindow, shell } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');

let backend = null;
let mainWindow = null;

function startBackend() {
  const dist = path.join(__dirname, '..', 'backend', 'dist', 'index.js');
  backend = spawn(process.execPath, [dist], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', HOST: '127.0.0.1', PORT: process.env.NETRIX_BACKEND_PORT || '25841' },
    stdio: 'inherit',
  });
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 640,
    backgroundColor: '#050a16', title: 'NETRIX',
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  });
  const devUrl = process.env.NETRIX_DEV_URL;
  if (devUrl) mainWindow.loadURL(devUrl);
  else mainWindow.loadURL('http://127.0.0.1:25841'); // backend serves the built frontend in production
  mainWindow.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

app.whenReady().then(() => {
  if (!process.env.NETRIX_DEV_URL) startBackend();
  setTimeout(createWindow, process.env.NETRIX_DEV_URL ? 0 : 1200);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (backend) backend.kill(); if (process.platform !== 'darwin') app.quit(); });
