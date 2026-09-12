import type { Capture } from './capture';

export interface CaptureRepository {
  findById(workspaceId: string, id: string): Promise<Capture | null>;
  findByClientOperationId(workspaceId: string, actorId: string, clientOperationId: string): Promise<Capture | null>;
  save(capture: Capture, requestHash: string): Promise<void>;
}
