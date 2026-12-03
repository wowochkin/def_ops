import { Component, type ReactNode } from 'react';

/** Ошибка отрисовки одного экрана не гасит всю комнату: экран показывает причину и кнопку повтора. */
export class ScreenGuard extends Component<
  Readonly<{ title: string; children: ReactNode }>,
  Readonly<{ error: Error | null }>
> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="command-room__broken" role="alert">
        <p>Экран «{this.props.title}» не отрисован: {this.state.error.message}</p>
        <button type="button" onClick={() => this.setState({ error: null })}>Показать снова</button>
      </div>
    );
  }
}
