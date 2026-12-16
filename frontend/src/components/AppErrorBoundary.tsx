import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = { children: ReactNode }
type State = { failed: boolean }

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('StockApp no pudo mostrar la pantalla', error, info)
  }

  render() {
    if (!this.state.failed) return this.props.children

    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 p-6">
        <section className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-quiet">
          <h1 className="text-xl font-bold text-slate-900">No pudimos abrir esta pantalla</h1>
          <p className="mt-2 text-sm text-slate-600">Recargá la aplicación para volver a intentarlo.</p>
          <button className="btn-primary mt-5" type="button" onClick={() => window.location.reload()}>
            Recargar StockApp
          </button>
        </section>
      </main>
    )
  }
}
