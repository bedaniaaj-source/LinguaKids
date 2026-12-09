import './word-game-feedback.css';

export function WordGameFeedback({kind, round, children}) {
  return <p className="word-game-feedback" data-feedback={kind || undefined} role="status" aria-atomic="true">
    {kind && <span key={round} className="word-game-feedback-icon" aria-hidden="true">
      {kind === 'correct' ? '✓' : '↻'}
    </span>}
    {children && <span>{children}</span>}
  </p>;
}
