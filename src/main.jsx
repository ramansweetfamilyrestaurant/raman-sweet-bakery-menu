import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import {
  tryReserveChunkReload,
  clearBrowserCachesSafe,
  isChunkLoadError,
  performCacheBustedReload
} from './utils/chunkRecovery';
import './styles/fonts.css';
import './styles/designTokens.css';
import './styles/theme.css';

function recoverFromChunkFailure() {
  if (tryReserveChunkReload() && typeof window !== 'undefined') {
    Promise.race([
      clearBrowserCachesSafe(),
      new Promise((resolve) => setTimeout(resolve, 600))
    ]).finally(() => {
      performCacheBustedReload();
    });
  }
}

// Automatically handle chunk updates when a new version is deployed.
// Do NOT call event.preventDefault() here: doing so makes Vite's __vitePreload resolve to undefined,
// which triggers TypeError: Cannot read properties of undefined (reading 'default') inside React.lazy.
window.addEventListener('vite:preloadError', () => {
  recoverFromChunkFailure();
});

window.addEventListener('unhandledrejection', (event) => {
  if (isChunkLoadError(event?.reason)) {
    recoverFromChunkFailure();
  }
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
