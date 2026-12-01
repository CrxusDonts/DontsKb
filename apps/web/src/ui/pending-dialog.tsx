import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { LoadingPlaceholder } from './loading-placeholder';

export function PendingDialog({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="md" aria-describedby={undefined}>
        <DialogTitle>{title}</DialogTitle>
        <LoadingPlaceholder compact label={title} />
      </DialogContent>
    </Dialog>
  );
}
