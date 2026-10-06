import type { CaptureOrganizationState } from './capture';
export type CaptureWorkflowState = {
  organizationState: CaptureOrganizationState;
  archivedFrom: 'pending' | 'organized' | null;
};
export class InvalidCaptureTransitionError extends Error {}
export function transitionCaptureOrganization(
  state: CaptureWorkflowState,
  action: 'archive' | 'restore' | 'organize',
): CaptureWorkflowState {
  if (action === 'archive' && state.organizationState !== 'archived')
    return { organizationState: 'archived', archivedFrom: state.organizationState };
  if (action === 'restore' && state.organizationState === 'archived' && state.archivedFrom)
    return { organizationState: state.archivedFrom, archivedFrom: null };
  if (action === 'organize' && state.organizationState !== 'archived')
    return { organizationState: 'organized', archivedFrom: null };
  throw new InvalidCaptureTransitionError('Invalid capture organization transition.');
}
