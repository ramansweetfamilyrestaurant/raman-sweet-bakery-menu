import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import { tryReserveChunkReload, clearBrowserCachesSafe, clearChunkReloadGuards } from './utils/chunkRecovery';
import './styles/theme.css';

// Automatically handle chunk updates when a new version is deployed.
// Do NOT call event.preventDefault() here: doing so makes Vite's __vitePreload resolve to undefined,
// which triggers TypeError: Cannot read properties of undefined (reading 'default') inside React.lazy.
window.addEventListener('vite:preloadError', () => {
  if (tryReserveChunkReload() && typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
    Promise.race([
      clearBrowserCachesSafe(),
      new Promise((resolve) => setTimeout(resolve, 600))
    ]).finally(() => {
      try {
        window.location.reload();
      } catch { }
    });
  }
});

// Reset retry count once the initial app stays mounted cleanly
if (typeof window !== 'undefined') {
  window.setTimeout(() => {
    clearChunkReloadGuards();
  }, 15000);
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
