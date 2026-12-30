import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  fallbackMessage?: string;
  resetLabel?: string;
  onReset?: () => void;
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Catches unexpected rendering errors without exposing internal stack traces,
 * paths, environment variables, or secrets to the user.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Intentionally omit raw error/stack dumps from browser console in production
    // and never expose internal diagnostics in the rendered UI.
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false });
    if (this.props.onReset) {
      this.props.onReset();
    } else if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const title = this.props.fallbackTitle ?? 'Something went wrong';
    const message =
      this.props.fallbackMessage ??
      'We ran into an unexpected display error. Your saved briefs in this browser are safe.';
    const resetLabel = this.props.resetLabel ?? 'Reload BriefReady';

    return (
      <main
        role="alert"
        className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-cream px-4 py-14 sm:px-8"
      >
        <div className="w-full max-w-[540px] rounded-xl border-2 border-espresso bg-cream-card p-8 text-center poster-shadow">
          <span className="inline-block rounded-full bg-poster-red px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-cream">
            Recovery Mode
          </span>
          <h1 className="mt-4 font-serif italic text-3xl font-bold text-cobalt">{title}</h1>
          <p className="mt-3 text-sm leading-relaxed text-espresso-muted">{message}</p>
          <button
            type="button"
            onClick={this.handleReset}
            className="mt-6 rounded-full border-2 border-espresso bg-cobalt px-6 py-2.5 text-sm font-bold text-cream poster-shadow-cobalt hover:bg-cobalt-dark transition-colors cursor-pointer"
          >
            {resetLabel}
          </button>
        </div>
      </main>
    );
  }
}
