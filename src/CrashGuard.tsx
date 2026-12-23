import { Component, type ReactNode } from 'react'

/** Shows a way back instead of a blank page. An old tab meeting a newer game can end up here. */
export class CrashGuard extends Component<{ children: ReactNode }> {
  state = { crashed: false }
  static getDerivedStateFromError() {
    return { crashed: true }
  }
  render() {
    if (!this.state.crashed) return this.props.children
    return (
      <main>
        <h1>Something broke</h1>
        <p className="muted">Your game is saved. Reloading usually fixes this.</p>
        <p><button className="primary" onClick={() => location.reload()}>Reload</button></p>
      </main>
    )
  }
}
