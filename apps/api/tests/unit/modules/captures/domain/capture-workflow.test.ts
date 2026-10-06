import { describe, expect, it } from 'vitest';
import { transitionCaptureOrganization } from '../../../../../src/modules/captures/domain/capture-workflow';
describe('capture organization workflow', () => {
  it('archives pending directly and restores its previous state', () => {
    const archived = transitionCaptureOrganization({ organizationState: 'pending', archivedFrom: null }, 'archive');
    expect(archived).toEqual({ organizationState: 'archived', archivedFrom: 'pending' });
    expect(transitionCaptureOrganization(archived, 'restore')).toEqual({
      organizationState: 'pending',
      archivedFrom: null,
    });
  });
  it('restores organized and rejects organizing archived cards', () => {
    const archived = transitionCaptureOrganization({ organizationState: 'organized', archivedFrom: null }, 'archive');
    expect(transitionCaptureOrganization(archived, 'restore').organizationState).toBe('organized');
    expect(() => transitionCaptureOrganization(archived, 'organize')).toThrow();
    expect(() =>
      transitionCaptureOrganization({ organizationState: 'pending', archivedFrom: null }, 'restore'),
    ).toThrow();
  });
});
