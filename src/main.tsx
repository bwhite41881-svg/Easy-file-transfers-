import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  errorMessage: string | null;
}

class ErrorBoundary extends React.Component<
  {children: React.ReactNode},
  ErrorBoundaryState
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {errorMessage: null};
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      errorMessage: error instanceof Error ? error.message : 'Unexpected page error.',
    };
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#FAFAFA] px-6 text-zinc-900">
          <div className="max-w-md rounded-2xl border border-zinc-200 bg-white p-8 text-center">
            <h1 className="text-xl font-semibold text-zinc-900">
              Unable to load Easy File Transfer
            </h1>
            <p className="mt-2 text-sm text-zinc-600">{this.state.errorMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
