import React, { Suspense, lazy, type ComponentType, type ReactNode } from 'react';

interface LazyLoadProps {
  loader?: () => Promise<{ default: ComponentType }>;
  component?: ComponentType;
  fallback?: ReactNode;
  errorFallback?: ReactNode;
  onError?: (error: Error) => void;
}

interface LazyLoadState {
  hasError: boolean;
  error?: Error;
}

export class LazyLoad extends React.Component<LazyLoadProps, LazyLoadState> {
  private cachedLoader?: () => Promise<{ default: ComponentType }>;
  private cachedLazyComponent?: ComponentType;

  constructor(props: LazyLoadProps) {
    super(props);
    this.state = { hasError: false };
    if (props.loader) {
      this.cachedLoader = props.loader;
      this.cachedLazyComponent = lazy(props.loader);
    }
  }

  static getDerivedStateFromError(error: Error): LazyLoadState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('LazyLoad error:', error, errorInfo);
    this.props.onError?.(error);
  }

  private resolveComponent(): ComponentType | null {
    if (this.props.component) {
      return this.props.component;
    }
    if (!this.props.loader) {
      return null;
    }
    if (this.cachedLoader !== this.props.loader || !this.cachedLazyComponent) {
      this.cachedLoader = this.props.loader;
      this.cachedLazyComponent = lazy(this.props.loader);
    }
    return this.cachedLazyComponent;
  }

  render() {
    if (this.state.hasError) {
      return this.props.errorFallback || (
        <div className="p-4 text-center">
          <p className="text-red-500 mb-2">Failed to load module.</p>
          <button
            className="px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600"
            onClick={() => window.location.reload()}
          >
            Refresh Page
          </button>
        </div>
      );
    }

    const LazyComponent = this.resolveComponent();
    if (!LazyComponent) {
      return null;
    }

    return (
      <Suspense fallback={this.props.fallback || <div>Loading...</div>}>
        <LazyComponent />
      </Suspense>
    );
  }
}
