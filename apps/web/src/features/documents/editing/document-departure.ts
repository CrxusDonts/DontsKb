import { confirmAction } from '../../../ui/confirm-action';
import { pendingUploadNavigationMessage } from '../../assets/pending-upload-warning';
import type { SaveController } from './save-controller';

export interface DocumentDepartureOptions {
  waitForCheckpoint?: boolean;
}

export type DocumentDepartureGuard = (options?: DocumentDepartureOptions) => Promise<boolean>;
const unprotectedChangesMessage = '修改尚未安全保存到本地或服务器。离开将丢失这些修改，确定放弃并离开吗？';

export function confirmDocumentDeparture(message: string): Promise<boolean> {
  const uploading = message === pendingUploadNavigationMessage;
  return confirmAction(message, {
    title: uploading ? '文件还在上传' : '修改尚未安全保存',
    cancelLabel: uploading ? '继续等待' : '继续编辑',
    confirmLabel: '仍然离开',
  });
}

/** One decision shared by navigation, creation, history traversal and logout. */
export async function prepareDocumentDeparture({
  controller,
  checkpoint,
  hasPendingUploads,
  confirmDiscard,
  waitForCheckpoint = false,
}: {
  controller: Pick<SaveController, 'flush' | 'state' | 'hasUnprotectedChanges'>;
  checkpoint: () => Promise<unknown>;
  hasPendingUploads: () => boolean;
  confirmDiscard: (message: string) => boolean | Promise<boolean>;
  waitForCheckpoint?: boolean;
}): Promise<boolean> {
  const acceptedPendingUploads = hasPendingUploads();
  if (acceptedPendingUploads && !(await confirmDiscard(pendingUploadNavigationMessage))) return false;
  try {
    await controller.flush();
  } catch {
    // A failed server request is safe to leave only when the draft is durable.
  }
  if (!acceptedPendingUploads && hasPendingUploads() && !(await confirmDiscard(pendingUploadNavigationMessage))) {
    return false;
  }
  const hasUnprotectedChanges = controller.hasUnprotectedChanges();
  if (!hasUnprotectedChanges && controller.state().status === 'saved') {
    try {
      const pendingCheckpoint = checkpoint();
      if (waitForCheckpoint) {
        await pendingCheckpoint;
      } else {
        // The document body is already durable. Version metadata can finish in
        // the background instead of putting a network round trip in navigation.
        void pendingCheckpoint.catch(() => undefined);
      }
    } catch {
      // Checkpoint metadata failure alone must not trap a safely saved editor.
    }
  }
  return !hasUnprotectedChanges || confirmDiscard(unprotectedChangesMessage);
}
