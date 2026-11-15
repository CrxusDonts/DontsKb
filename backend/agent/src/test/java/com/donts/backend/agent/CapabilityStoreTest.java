package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.persistence.task.CapabilityMapper;
import com.donts.backend.agent.infrastructure.persistence.task.MybatisCapabilityStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

class CapabilityStoreTest {
  @Test
  void immutableSnapshotAllowsIdenticalReplayAndRejectsChangesAndOtherOwners() {
    CapabilityMapper mapper = mock(CapabilityMapper.class);
    MybatisCapabilityStore store = new MybatisCapabilityStore(mapper);
    CapabilitySnapshot snapshot = snapshot("task");
    when(mapper.find("owner", "task")).thenReturn(JsonUtils.toJson(snapshot));
    assertThatCode(() -> store.insert("owner", snapshot)).doesNotThrowAnyException();
    assertThat(store.find("other", "task")).isEmpty();
    CapabilitySnapshot different = snapshot("task2");
    when(mapper.find("owner", "task2")).thenReturn(JsonUtils.toJson(snapshot));
    assertThatThrownBy(() -> store.insert("owner", different))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void onlyCurrentToolContractIsAccepted() {
    CapabilitySnapshot current = snapshot("task");
    assertThat(current.toolContractVersion()).isEqualTo(2);
    assertThatThrownBy(() -> current.toBuilder().toolContractVersion(null).build())
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> current.toBuilder().toolContractVersion(1).build())
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(JsonUtils.fromJson(JsonUtils.toJson(current), CapabilitySnapshot.class))
        .isEqualTo(current);
  }

  private CapabilitySnapshot snapshot(String task) {
    return new CapabilitySnapshot(
        1,
        task,
        1,
        TaskKind.AGENT,
        Set.of("search_knowledge"),
        Set.of(),
        Set.of(),
        List.of(),
        List.of(),
        false,
        ExecutionInputs.empty(),
        2);
  }
}
