import { Mic } from 'lucide-react';
import { useVoiceCopy } from './copy';
export function VoiceButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  const { title } = useVoiceCopy();
  return (
    <button
      className="st2-position-trigger vr-trigger"
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
    >
      <Mic size={20} />
      <span aria-hidden="true">▦</span>
    </button>
  );
}
