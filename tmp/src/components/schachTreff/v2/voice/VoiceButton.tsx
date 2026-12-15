import { Mic } from 'lucide-react';
import { useVoiceCopy } from './copy';
export function VoiceButton({ onClick }: { onClick: () => void }) {
  const { title } = useVoiceCopy();
  return (
    <button
      className="st2-position-trigger vr-trigger"
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
    >
      <Mic size={20} />
      <span aria-hidden="true">▦</span>
    </button>
  );
}
