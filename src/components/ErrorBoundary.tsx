import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isPermissionError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    isPermissionError: false,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const rawMsg = error?.message || 'Unexpected rendering error occurred.';
    let friendly = rawMsg;
    let isPerm = false;

    try {
      const parsed = JSON.parse(rawMsg);
      if (parsed && parsed.error && parsed.operationType) {
        isPerm = String(parsed.error).toLowerCase().includes('permission');
        friendly = isPerm
          ? `Cloud Firestore permission blocked during ${parsed.operationType} on ${parsed.path || 'database'}. Verify Google Sign-In or security rules.`
          : `Cloud Sync error (${parsed.operationType} ${parsed.path || ''}): ${parsed.error}`;
      }
    } catch {
      isPerm = rawMsg.toLowerCase().includes('permission');
    }

    return {
      hasError: true,
      errorMessage: friendly,
      isPermissionError: isPerm,
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[ErrorBoundary] Uncaught error:', error, errorInfo);
  }

  private handleReload = () => {
    this.setState({ hasError: false, errorMessage: '', isPermissionError: false });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F4EDE0] flex items-center justify-center p-4">
          <div className="dossier-card max-w-lg w-full p-6 bg-[#FFFDF8] space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#FCE5DF] border-2 border-[#CB382D] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6 text-[#CB382D]" />
              </div>
              <div>
                <span className="micro-label text-[#CB382D] block">
                  {this.state.isPermissionError ? 'CLOUD PERMISSION GUARD' : 'LEDGER RECOVERY NOTICE'}
                </span>
                <h2 className="font-display text-lg font-black text-[#19231F] mt-0.5">
                  Application Recovery Triggered
                </h2>
                <p className="text-xs sm:text-sm text-[#526057] font-medium mt-1.5 leading-relaxed">
                  {this.state.errorMessage}
                </p>
              </div>
            </div>

            <div className="p-3 bg-[#F4EDE0] border border-[#D8CCB9] rounded-xl text-xs font-medium text-[#19231F]">
              Your offline IndexedDB ledger and local replica records remain intact on this device.
            </div>

            <button
              type="button"
              onClick={this.handleReload}
              className="civic-btn-primary w-full py-2.5 px-4 text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4 text-[#E8C547]" />
              <span>Reload Shramik Sakshi Ledger</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
