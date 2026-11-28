import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { signOutFirebase } from '../lib/firebase.ts';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  operation?: string;
  path?: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error?.message || 'An unexpected application error occurred.';
    let operation: string | undefined;
    let path: string | undefined;

    try {
      const parsed = JSON.parse(message) as {
        error?: string;
        operationType?: string;
        path?: string | null;
      };
      if (parsed && typeof parsed.error === 'string') {
        message = parsed.error;
        operation = parsed.operationType;
        path = parsed.path ?? undefined;
      }
    } catch {
      // Plain non-JSON error message
    }

    return {
      hasError: true,
      message,
      operation,
      path,
    };
  }

  componentDidCatch(error: Error): void {
    console.error('RollCall ErrorBoundary caught error:', error);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  handleResetSession = async (): Promise<void> => {
    try {
      await signOutFirebase();
    } catch {
      // Ignore sign-out errors during recovery
    }
    window.location.href = '/';
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      const isPermissionDenied =
        this.state.message.toLowerCase().includes('permission') ||
        this.state.message.toLowerCase().includes('insufficient');

      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
              <div>
                <h1 className="font-display text-lg font-bold text-slate-900">
                  {isPermissionDenied
                    ? 'Firestore Permission Check Triggered'
                    : 'Something went wrong'}
                </h1>
                <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                  {isPermissionDenied
                    ? 'Your account does not have permission to perform this Firestore action, or your sign-in session needs to be refreshed.'
                    : this.state.message}
                </p>
              </div>
            </div>

            {(this.state.operation || this.state.path) && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-700 break-all">
                {this.state.operation ? `Operation: ${this.state.operation}` : ''}
                {this.state.operation && this.state.path ? ' · ' : ''}
                {this.state.path ? `Path: ${this.state.path}` : ''}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={this.handleResetSession}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              >
                Sign Out &amp; Restart
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reload Portal</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
