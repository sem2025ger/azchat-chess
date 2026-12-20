import { Clock3, X } from 'lucide-react';
import './MobileOpponentSearchOverlay.css';

interface MobileOpponentSearchOverlayProps {
  title: string;
  hint?: string;
  elapsed: string;
  cancelLabel: string;
  onCancel: () => void;
}

export default function MobileOpponentSearchOverlay({
  title, hint, elapsed, cancelLabel, onCancel,
}: MobileOpponentSearchOverlayProps) {
  return (
    <div className="chessaz-search-mobile" role="dialog" aria-modal="true" aria-label={title}>
      <div className="chessaz-search-mobile__backdrop" aria-hidden="true" />
      <section className="chessaz-search-mobile__panel">
        <div className="chessaz-search-mobile__emblem" aria-hidden="true">
          <img src="/brand/mobile-matchmaking-scene.webp" alt="" />
        </div>
        <div className="chessaz-search-mobile__eyebrow">chessaz.de</div>
        <h2 className="chessaz-search-mobile__title">{title}</h2>
        <div role="status">
          {hint && <p className="chessaz-search-mobile__description">{hint}</p>}
        </div>

        <div className="chessaz-search-mobile__clock" aria-label={elapsed}>
          <Clock3 size={18} strokeWidth={1.7} aria-hidden="true" />
          <span className="chessaz-search-mobile__elapsed">{elapsed}</span>
        </div>

        <button type="button" className="chessaz-search-mobile__cancel" onClick={onCancel}>
          <X size={19} strokeWidth={1.8} aria-hidden="true" />
          <span>{cancelLabel}</span>
        </button>
      </section>
    </div>
  );
}
