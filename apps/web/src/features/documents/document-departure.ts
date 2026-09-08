import { pendingUploadNavigationMessage } from '../assets/pending-upload-warning';
import type { SaveController } from './save-controller';

export type DocumentDepartureGuard = () => Promise<boolean>;
const unprotectedChangesMessage = '修改尚未安全保存到本地或服务器。离开将丢失这些修改，确定放弃并离开吗？';

/** One decision shared by navigation, creation, history traversal and logout. */
export async function prepareDocumentDeparture({
  controller, checkpoint, hasPendingUploads, confirmDiscard,
}: {
  controller: Pick<SaveController, 'flush' | 'state' | 'hasUnprotectedChanges'>;
  checkpoint: () => Promise<unknown>;
  hasPendingUploads: () => boolean;
  confirmDiscard: (message: string) => boolean | Promise<boolean>;
}): Promise<boolean> {
  const acceptedPendingUploads = hasPendingUploads();
  if (acceptedPendingUploads && !await confirmDiscard(pendingUploadNavigationMessage)) return false;
  try {
    await controller.flush();
  } catch {
    // A failed server request is safe to leave only when the draft is durable.
  }
  if (!controller.hasUnprotectedChanges() && controller.state().status === 'saved') {
    try {
      await checkpoint();
    } catch {
      // Checkpoint metadata failure alone must not trap a safely saved editor.
    }
  }
  if (!acceptedPendingUploads && hasPendingUploads() && !await confirmDiscard(pendingUploadNavigationMessage)) {
    return false;
  }
  // Editing can continue while the asynchronous checkpoint is in flight.
  return !controller.hasUnprotectedChanges() || confirmDiscard(unprotectedChangesMessage);
}
