import React from 'react';
import { Phone, RefreshCw, Wrench } from 'lucide-react';
import { Button, Card } from '@/components/ui';

interface State {
  hasError: boolean;
}

const CHUNK_RELOAD_KEY = 'srhm_chunk_reload_at';

function isChunkLoadError(error: Error): boolean {
  const msg = `${error.name} ${error.message}`.toLowerCase();
  return (
    msg.includes('dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('chunkloaderror') ||
    msg.includes('importing a module script failed')
  );
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  override state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary]', error, info);
    // Right after a new deployment, an open tab may reference an old lazy-loaded chunk hash.
    // Perform a single automatic reload (with a 15s cooldown guard) before showing the fallback.
    if (isChunkLoadError(error)) {
      try {
        const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
        if (!lastReload || Date.now() - lastReload > 15_000) {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
          window.location.reload();
        }
      } catch {
        // Ignore storage errors and show the maintenance screen
      }
    }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6 dark:bg-[#0B1120]">
          <Card className="w-full max-w-md border-[#C6A75E]/30 p-6 text-center shadow-lg">
            <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-full border border-[#C6A75E]/40 bg-[#C6A75E]/15 text-[#9A7B32] dark:text-[#F5D76E]">
              <Wrench className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">
              Server is in maintenance
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Please wait for some time and reload the application, or contact{' '}
              <strong className="font-semibold text-slate-900 dark:text-white">
                Developer Subham (9641119198)
              </strong>
              .
            </p>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <Button onClick={() => window.location.reload()}>
                <RefreshCw className="h-4 w-4" /> Reload Application
              </Button>
              <a
                href="tel:9641119198"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[#C6A75E]/50 bg-[#C6A75E]/10 px-4 text-sm font-semibold text-[#8A6D29] transition hover:bg-[#C6A75E]/20 dark:text-[#F5D76E]"
              >
                <Phone className="h-4 w-4" /> Call Subham
              </a>
            </div>
          </Card>
        </div>
      );
    }
    return this.props.children;
  }
}
