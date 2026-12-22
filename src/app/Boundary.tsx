import { Component, type ReactNode } from "react";

/** Keeps one broken view from taking the whole app down. */
export class Boundary extends Component<{ children: ReactNode; quiet?: boolean }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.quiet) return null;
    return (
      <div className="grid h-full place-items-center p-8 text-center">
        <div>
          <p className="text-base font-medium">This view failed to load</p>
          <p className="mt-1 max-w-md text-sm text-t3">{this.state.error.message}</p>
          <button
            onClick={() => this.setState({ error: null })}
            className="mt-4 h-8 rounded-md bg-fill px-3 text-sm font-medium hover:bg-fill-2"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }
}
