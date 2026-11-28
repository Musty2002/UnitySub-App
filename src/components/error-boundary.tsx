import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error.message || "An unexpected error occurred.";
    try {
      const parsed = JSON.parse(error.message) as { error?: string; path?: string };
      if (parsed && typeof parsed.error === "string") {
        message = parsed.path
          ? `Firestore access error on ${parsed.path}: ${parsed.error}`
          : parsed.error;
      }
    } catch {
      // Keep raw error message when not JSON.
    }
    return { hasError: true, message };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[Admin ErrorBoundary]", error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: "" });
  };

  override render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-12 max-w-lg rounded-lg border border-border bg-card p-6 text-card-foreground">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
            <div className="min-w-0 space-y-2">
              <h2 className="text-base font-semibold">Something went wrong</h2>
              <p className="text-sm text-muted-foreground">{this.state.message}</p>
              <div className="pt-2">
                <Button size="sm" variant="outline" onClick={this.handleReset}>
                  <RotateCcw className="size-4" />
                  Try again
                </Button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
