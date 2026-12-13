import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMsg: string;
  isDynamicImportError: boolean;
  isWakingServer: boolean;
}

function isDynamicModuleError(error: Error | null | undefined): boolean {
  const msg = String(error?.message || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('loading chunk') ||
    msg.includes('chunkloaderror')
  );
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMsg: '',
      isDynamicImportError: false,
      isWakingServer: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMsg: error?.message || 'Runtime Error',
      isDynamicImportError: isDynamicModuleError(error),
    };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('App crashed:', error, info);
  }

  private handleSafeReload = async () => {
    if (this.state.isWakingServer) return;
    this.setState({ isWakingServer: true });
    let readyToReload = false;
    try {
      for (let i = 0; i < 8; i++) {
        try {
          const res = await fetch(`/health?__eb=${Date.now()}`, {
            cache: 'no-store',
            credentials: 'same-origin',
          });
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (res.ok && ct.includes('application/json')) {
            const htmlRes = await fetch(`/index.html?__eb=${Date.now()}`, {
              cache: 'no-store',
              credentials: 'same-origin',
            });
            const html = htmlRes.ok ? await htmlRes.text() : '';
            if (
              html.includes('id="root"') &&
              !html.includes('Please wait while your application starts') &&
              !html.includes('issue during the build process')
            ) {
              readyToReload = true;
              break;
            }
          }
        } catch {
          // still waking
        }
        await new Promise((r) => window.setTimeout(r, 1400));
      }
    } finally {
      if (readyToReload) {
        window.location.reload();
      } else {
        this.setState({
          isWakingServer: false,
          errorMsg:
            'সার্ভার এখনো স্লিপ মোড থেকে চালু হচ্ছে (অথবা ais-dev লিংকটি AI Studio বন্ধ থাকায় ঘুমিয়ে আছে)। অনুগ্রহ করে Published App লিংক ব্যবহার করুন অথবা একটু পর আবার চেষ্টা করুন।',
        });
      }
    }
  };

  private handleRepairAndReload = () => {
    const win = window as unknown as { __oltRepairAndReload?: () => void };
    if (typeof win.__oltRepairAndReload === 'function') {
      win.__oltRepairAndReload();
      return;
    }
    void this.handleSafeReload();
  };

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0C0926] text-slate-100 flex items-center justify-center p-6 font-sans">
          <div className="max-w-md w-full rounded-2xl bg-[#181242] border border-rose-500/40 p-6 text-center space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-white">
              {this.state.isWakingServer
                ? 'সার্ভার স্লিপ মোড থেকে চালু হচ্ছে...'
                : this.state.isDynamicImportError
                ? 'নতুন আপডেটের মডিউল লোড হচ্ছে না'
                : 'অ্যাপ লোড হতে সমস্যা হয়েছে'}
            </h3>
            <p className="text-xs text-rose-200 font-mono break-words">{this.state.errorMsg}</p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={this.state.isWakingServer}
                onClick={() => void this.handleSafeReload()}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                {this.state.isWakingServer ? 'Waking Server...' : 'Reload App'}
              </button>
              <button
                type="button"
                disabled={this.state.isWakingServer}
                onClick={this.handleRepairAndReload}
                className="px-4 py-2 rounded-lg bg-[#251E5D] hover:bg-[#32297D] disabled:opacity-60 border border-cyan-400/45 text-cyan-200 text-xs font-semibold cursor-pointer transition-colors"
              >
                Repair Cache &amp; Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
