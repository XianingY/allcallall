import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children?: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("[ErrorBoundary] Uncaught error:", error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }
      return (
        <main className="grid min-h-screen place-items-center bg-canvas p-6">
          <section className="w-full max-w-lg rounded-lg border border-line bg-panel p-6 shadow-panel">
            <h1 className="text-xl font-semibold text-ink">页面加载失败</h1>
            {this.state.error && (
              <p className="mt-2 text-sm text-muted">{this.state.error.message}</p>
            )}
            <button
              type="button"
              className="button-primary mt-5"
              onClick={() => window.location.reload()}
            >
              重新加载
            </button>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}
