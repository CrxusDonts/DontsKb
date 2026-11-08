import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface CollectionPanelRequest {
  label: string;
  onClose: () => void;
}
export const CollectionPanelSlotContext = createContext<{
  container: HTMLElement | null;
  open: (request: CollectionPanelRequest) => void;
  close: () => void;
} | null>(null);
export function CollectionPanelPortal({
  request,
  children,
}: {
  request: CollectionPanelRequest | null;
  children: ReactNode;
}): ReactNode {
  const slot = useContext(CollectionPanelSlotContext);
  const [ready, setReady] = useState(false);
  const open = slot?.open;
  const close = slot?.close;
  const onClose = useRef(request?.onClose);
  onClose.current = request?.onClose;
  const label = request?.label;
  useEffect(() => {
    if (label !== undefined && open) {
      open({ label, onClose: () => onClose.current?.() });
    } else {
      close?.();
    }
    return () => close?.();
  }, [open, close, label]);
  // Mount the form after the host is connected so initial focus works. Keep it
  // mounted through later temporary detachment (responsive panels and drawers).
  useEffect(() => {
    if (!request && ready) setReady(false);
    else if (request && !ready && slot?.container?.isConnected) setReady(true);
  });
  return request && ready && slot?.container ? createPortal(children, slot.container) : null;
}
