import { Component, type ErrorInfo, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import i18n from '@/i18n';

interface State {
  error: Error | null;
}

/**
 * The app never shows a blank screen (PLAN.md F9). Local data lives in
 * browser storage, so a reload restores everything the user entered.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI crashed', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <ErrorScreen onRetry={() => this.setState({ error: null })} />;
  }
}

export function ErrorScreen({ onRetry }: { onRetry?: () => void }) {
  const t = i18n.t.bind(i18n);
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-5 bg-bg p-6 text-center text-fg">
      <TriangleAlert aria-hidden size={64} className="text-warn-fg" />
      <h1 className="text-2xl font-bold">{t('error.title')}</h1>
      <p className="max-w-sm text-muted">{t('error.body')}</p>
      <div className="flex w-full max-w-sm flex-col gap-3">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="min-h-touch rounded-2xl bg-accent px-4 text-xl font-bold text-on-accent"
          >
            {t('error.retry')}
          </button>
        )}
        <button
          type="button"
          onClick={() => window.location.assign('/')}
          className="min-h-touch rounded-2xl border-2 border-line bg-surface-2 px-4 text-xl font-bold"
        >
          {t('error.home')}
        </button>
      </div>
    </div>
  );
}
