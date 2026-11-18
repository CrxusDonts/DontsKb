package com.donts.backend.identity.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.identity.api.OwnerLockApi;
import com.donts.backend.identity.infrastructure.device.DeviceAuthorizationMapper;
import com.donts.backend.identity.infrastructure.device.MybatisDeviceAuthorizations;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

class PostgresOwnerLocksTest {
  @Test
  void validatesArgumentsAndDelegatesAdvisoryLockToMapper() {
    OwnerLockMapper mapper = mock(OwnerLockMapper.class);
    PostgresOwnerLocks locks = new PostgresOwnerLocks(mapper);

    assertThatThrownBy(() -> locks.lockOwner(null, "owner"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> locks.lockOwner("   ", "owner"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> locks.lockOwner("identity.device", null))
        .isInstanceOf(IllegalArgumentException.class);
    verifyNoInteractions(mapper);

    when(mapper.lockOwner("identity.device", "owner-1")).thenReturn(true);
    when(mapper.lockOwner("identity.device", "missing")).thenReturn(false);

    assertThat(locks.lockOwner("identity.device", "owner-1")).isTrue();
    assertThat(locks.lockOwner("identity.device", "missing")).isFalse();
    verify(mapper).lockOwner("identity.device", "owner-1");
    verify(mapper).lockOwner("identity.device", "missing");
  }

  @Test
  void advisoryLockSqlUsesTransactionAdvisoryLockWithoutRowLockingIdentityAccounts() {
    Configuration configuration = new Configuration();
    configuration.addMapper(OwnerLockMapper.class);
    String sql =
        configuration
            .getMappedStatement(OwnerLockMapper.class.getName() + ".lockOwner")
            .getBoundSql(null)
            .getSql();
    assertThat(sql)
        .contains("pg_advisory_xact_lock")
        .contains("hashtext")
        .contains("identity_accounts")
        .doesNotContain("FOR UPDATE")
        .doesNotContain("FOR NO KEY UPDATE");
  }

  @Test
  void deviceRepositoryDelegatesOwnerLockToOwnerLockApiWithDeviceScope() {
    DeviceAuthorizationMapper mapper = mock(DeviceAuthorizationMapper.class);
    OwnerLockApi ownerLocks = mock(OwnerLockApi.class);
    MybatisDeviceAuthorizations repository = new MybatisDeviceAuthorizations(mapper, ownerLocks);
    when(ownerLocks.lockOwner("identity.device", "owner-1")).thenReturn(true);

    assertThat(repository.lockOwner("owner-1")).isTrue();
    verify(ownerLocks).lockOwner("identity.device", "owner-1");
    verifyNoInteractions(mapper);
  }
}
