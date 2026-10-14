import { PlusIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { Button } from '../../ui/button';
import { CaptureComposer } from './capture-composer';

/** One host per collection workspace, outside panels that layout can hide. */
export function CaptureComposerHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const compose = () => setOpen(true);
    window.addEventListener('dontskb:capture-compose', compose);
    return () => window.removeEventListener('dontskb:capture-compose', compose);
  }, []);
  return <CaptureComposer open={open} onClose={() => setOpen(false)} />;
}

export function CaptureMobileCollectButton({
  disabled = false,
  onCollect,
}: {
  disabled?: boolean | undefined;
  onCollect?: (() => void) | undefined;
}) {
  return (
    <Button
      className="capture-mobile-collect"
      variant="primary"
      aria-label="新建收集"
      disabled={disabled}
      onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        window.dispatchEvent(new Event('dontskb:capture-compose'));
        onCollect?.();
      }}
    >
      <PlusIcon size={22} aria-hidden="true" />
      快捷收集
    </Button>
  );
}
