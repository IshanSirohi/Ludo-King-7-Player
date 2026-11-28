import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(err: Error): ErrorBoundaryState {
    return { hasError: true, message: err?.message || 'Unexpected rendering error' };
  }

  private handleResetCache = () => {
    try {
      [
        'ludo_user_profile_v1',
        'ludo_auth_token_v1',
        'ludo_active_session',
        'ludo_saved_passnplay',
        'ludo_settings_v1',
      ].forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore storage errors
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-[100dvh] w-full bg-royal-backdrop flex items-center justify-center p-4">
        <div className="royal-panel w-full max-w-md rounded-3xl p-6 text-center space-y-4">
          <div className="text-4xl">👑</div>
          <h1 className="font-display text-2xl text-amber-200">Royal Table Recovered</h1>
          <p className="text-xs text-sky-200/90 break-words">{this.state.message}</p>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="flex-1 btn-3d btn-3d-gold rounded-xl py-2.5 text-sm font-black cursor-pointer"
            >
              Reload Game
            </button>
            <button
              type="button"
              onClick={this.handleResetCache}
              className="flex-1 btn-3d btn-3d-royal rounded-xl py-2.5 text-sm font-bold cursor-pointer"
            >
              Reset Local Cache
            </button>
          </div>
        </div>
      </div>
    );
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
