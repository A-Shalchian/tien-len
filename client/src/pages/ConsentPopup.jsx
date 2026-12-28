import { useEffect, useRef } from 'react';
import ConsentGate from './ConsentGate.jsx';

export default function ConsentPopup({ onClose }) {
  const ref = useRef(null);

  useEffect(() => {
    const popup = ref.current;
    popup.showModal();
    return () => popup.close();
  }, []);

  return (
    <dialog ref={ref} className="st-popup" aria-labelledby="consent-title" onCancel={onClose}>
      <ConsentGate onAccepted={() => window.location.reload()} onLater={onClose} />
    </dialog>
  );
}
