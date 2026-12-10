import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || '页面渲染出现意外异常',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Workbench render error:', error, info);
  }

  handleReload = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-t-shell flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-t-surface border border-t-border rounded-xl p-6 text-center space-y-4 shadow-sm">
            <AlertTriangle className="w-8 h-8 text-t-danger mx-auto" />
            <div className="text-base font-semibold text-t-text">工作台组件渲染异常</div>
            <p className="text-xs text-t-text-3">{this.state.errorMessage}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-t-cta hover:bg-t-cta-hover rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>恢复工作台</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
