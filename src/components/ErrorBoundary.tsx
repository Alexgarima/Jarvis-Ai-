import React from 'react';
import { RefreshCw, ShieldAlert, Wrench } from 'lucide-react';
import { selfHealingManager } from '../modules/SelfHealingManager';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  autoRetryCount: number;
  fixesApplied: string[];
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  private lastRecoveryTs = 0;
  private syncAutoRetryCount = 0;
  private isRecovering = false;

  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      autoRetryCount: 0,
      fixesApplied: [],
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected UI error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (this.isRecovering) return;
    const now = Date.now();
    const canAutoRecover =
      this.syncAutoRetryCount < 1 && now - this.lastRecoveryTs > 5000;
    if (canAutoRecover) {
      this.syncAutoRetryCount += 1;
      this.lastRecoveryTs = now;
      this.isRecovering = true;
    }

    void selfHealingManager
      .reportAndAutoFix('ReactErrorBoundary', error, info?.componentStack || undefined)
      .then((healEvent) => {
        if (canAutoRecover) {
          this.setState((prev) => ({
            hasError: false,
            errorMessage: '',
            autoRetryCount: prev.autoRetryCount + 1,
            fixesApplied: healEvent.fixesApplied,
          }));
        } else {
          this.setState({ fixesApplied: healEvent.fixesApplied });
        }
      })
      .finally(() => {
        this.isRecovering = false;
      });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#050b09] text-emerald-50 flex items-center justify-center p-5 font-sans">
          <div className="w-full max-w-md rounded-3xl border border-emerald-500/35 bg-[#07110e] p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-400">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">JARVIS Auto-Recovery</h2>
                <p className="text-xs text-emerald-400 font-mono">Self-Healing Shield Active</p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#050b09] border border-white/10 text-xs text-slate-300 font-mono break-words">
              {this.state.errorMessage}
            </div>

            {this.state.fixesApplied.length > 0 && (
              <div className="p-3 rounded-2xl bg-emerald-950/50 border border-emerald-500/30 text-xs text-emerald-200 space-y-1">
                <div className="font-semibold flex items-center gap-1.5 text-emerald-300">
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Auto-Applied Fixes:</span>
                </div>
                {this.state.fixesApplied.map((f, idx) => (
                  <p key={idx}>• {f}</p>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  await selfHealingManager.scanAndAutoFixAll();
                  this.setState({ hasError: false, errorMessage: '' });
                }}
                className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Wrench className="w-4 h-4" />
                <span>Auto-Fix & Restore UI</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-[44px] py-2.5 px-4 rounded-xl border border-white/15 text-slate-200 hover:bg-white/5 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Reload</span>
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
