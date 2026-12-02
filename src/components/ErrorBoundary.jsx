import React from 'react';
import {
  clearBrowserCachesSafe,
  clearChunkReloadGuards,
  isChunkLoadError,
  performCacheBustedReload,
  tryReserveChunkReload
} from '../utils/chunkRecovery';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, isChunkError: false };
    this.alertRef = React.createRef();
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error, isChunkError: isChunkLoadError(error) };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Uncaught React Error caught by ErrorBoundary:', error, errorInfo);
    if (isChunkLoadError(error)) {
      if (tryReserveChunkReload() && typeof window !== 'undefined') {
        Promise.race([
          clearBrowserCachesSafe(),
          new Promise((resolve) => setTimeout(resolve, 600))
        ]).finally(() => {
          performCacheBustedReload();
        });
      }
    }
  }

  componentDidUpdate(prevProps, prevState) {
    if (!prevState.hasError && this.state.hasError && this.alertRef.current) {
      try {
        this.alertRef.current.focus();
      } catch { }
    }
  }

  render() {
    if (this.state.hasError) {
      const isChunk = Boolean(this.state.isChunkError);
      const showDebugDetails = typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV);
      return (
        <div
          ref={this.alertRef}
          role="alert"
          aria-live="assertive"
          tabIndex={-1}
          style={{
            padding: '40px 20px',
            textAlign: 'center',
            background: '#0A2315',
            color: '#FFFFFF',
            minHeight: this.props.compact ? '220px' : '100vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            outline: 'none'
          }}
        >
          <h2 style={{ fontSize: '1.3rem', fontWeight: 800, marginBottom: '10px', color: '#D4AF37' }}>
            TouchQR Platform
          </h2>
          <p style={{ fontSize: '0.92rem', marginBottom: '14px', color: '#E2E8F0', maxWidth: '420px', lineHeight: 1.5 }}>
            {isChunk
              ? 'A newer version of TouchQR was deployed. Please refresh to load the latest update.'
              : 'Something went wrong while rendering this screen. You can retry or reload the page safely.'}
          </p>
          {this.state.error && showDebugDetails && (
            <pre style={{ fontSize: '0.72rem', color: '#FCA5A5', background: 'rgba(0,0,0,0.5)', padding: '8px 12px', borderRadius: '8px', marginBottom: '20px', maxWidth: '90%', overflowX: 'auto' }}>
              {this.state.error.toString()}
            </pre>
          )}
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
            {!isChunk && (
              <button
                type="button"
                onClick={() => {
                  if (typeof this.props.onReset === 'function') {
                    this.props.onReset();
                  }
                  this.setState({ hasError: false, error: null, isChunkError: false });
                }}
                style={{
                  background: 'rgba(255,255,255,0.12)',
                  color: '#FFFFFF',
                  padding: '12px 22px',
                  borderRadius: '9999px',
                  border: '1px solid rgba(255,255,255,0.25)',
                  fontWeight: 800,
                  fontSize: '0.88rem',
                  cursor: 'pointer'
                }}
              >
                Try Again
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                clearChunkReloadGuards();
                await performCacheBustedReload();
              }}
              style={{
                background: 'linear-gradient(135deg, #DFBA67 0%, #C5A059 100%)',
                color: '#0A2315',
                padding: '12px 24px',
                borderRadius: '9999px',
                border: 'none',
                fontWeight: 900,
                fontSize: '0.9rem',
                cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(223,186,103,0.4)'
              }}
            >
              <span aria-hidden="true">🔄</span> {isChunk ? 'Refresh & Load Updated Version' : 'Reload Page'}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
