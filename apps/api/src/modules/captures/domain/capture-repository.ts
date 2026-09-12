import type { Capture } from './capture';

export interface CaptureRepository {
  findById(workspaceId: string, id: string): Promise<Capture | null>;
  findByClientOperationId(
    workspaceId: string,
    actorId: string,
    clientOperationId: string,
  ): Promise<{ capture: Capture; requestHash: string } | null>;
  save(capture: Capture, requestHash: string): Promise<void>;
}
