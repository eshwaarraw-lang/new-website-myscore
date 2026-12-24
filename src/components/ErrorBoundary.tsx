import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './ui/primitives.tsx';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  details: string | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', details: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error.message || 'An unexpected error occurred.';
    let details: string | null = null;
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && parsed.operationType && parsed.error) {
        message = `Database access check (${parsed.operationType} on ${parsed.path || 'record'}): ${parsed.error}`;
        details = JSON.stringify(parsed, null, 2);
      }
    } catch {
      // Standard error string
    }
    return { hasError: true, message, details };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-md bg-red-50 text-red-700 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Workspace Access or Session Error
                </h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">{this.state.message}</p>
              </div>
            </div>
            {this.state.details && (
              <pre className="text-[11px] font-mono bg-slate-50 border border-slate-200 rounded p-3 overflow-x-auto max-h-48 text-slate-700">
                {this.state.details}
              </pre>
            )}
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  this.setState({ hasError: false, message: '', details: null });
                }}
              >
                Dismiss
              </Button>
              <Button onClick={() => window.location.reload()}>
                <RotateCcw className="w-3.5 h-3.5" /> Reload CRM
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
