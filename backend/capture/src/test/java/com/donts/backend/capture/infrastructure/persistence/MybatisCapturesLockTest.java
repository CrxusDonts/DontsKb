package com.donts.backend.capture.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.identity.api.OwnerLockApi;
import org.junit.jupiter.api.Test;

class MybatisCapturesLockTest {
  @Test
  void delegatesOwnerLockToOwnerLockApiWithCaptureScope() {
    CaptureMapper mapper = mock(CaptureMapper.class);
    OwnerLockApi ownerLocks = mock(OwnerLockApi.class);
    MybatisCaptures repository = new MybatisCaptures(mapper, ownerLocks);
    when(ownerLocks.lockOwner("capture", "owner-1")).thenReturn(true);
    when(ownerLocks.lockOwner("capture", "missing")).thenReturn(false);

    assertThat(repository.lockOwner("owner-1")).isTrue();
    assertThat(repository.lockOwner("missing")).isFalse();
    verify(ownerLocks).lockOwner("capture", "owner-1");
    verify(ownerLocks).lockOwner("capture", "missing");
    verifyNoInteractions(mapper);
  }
}
