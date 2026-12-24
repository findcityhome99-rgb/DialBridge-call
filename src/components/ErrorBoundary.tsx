import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('DialBridge ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#f4f6f9] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#e2e8f0] rounded-xl p-6 space-y-4">
            <h1 className="text-base font-semibold text-[#0f172a]">
              Something went wrong
            </h1>
            <p className="text-xs text-[#64748b] break-words leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-[#182235] hover:bg-[#0f172a] text-white text-xs font-semibold"
            >
              Reload DialBridge
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
