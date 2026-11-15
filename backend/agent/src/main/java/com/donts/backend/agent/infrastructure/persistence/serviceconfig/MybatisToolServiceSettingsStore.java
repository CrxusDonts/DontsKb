package com.donts.backend.agent.infrastructure.persistence.serviceconfig;

import com.donts.backend.agent.application.serviceconfig.dto.*;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceSettingsStore;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisToolServiceSettingsStore implements ToolServiceSettingsStore {
  /** 配置SQL映射。 */
  private final ToolServiceSettingsMapper mapper;

  public long lock(String owner, ToolServiceProvider provider) {
    mapper.initialize(owner, provider.getCode());
    return mapper.lock(owner, provider.getCode());
  }

  public Optional<ToolServiceVersion> current(String owner, ToolServiceProvider provider) {
    return Optional.ofNullable(mapper.current(owner, provider.getCode()));
  }

  public Optional<ToolServiceVersion> version(
      String owner, ToolServiceProvider provider, String version) {
    return Optional.ofNullable(mapper.version(owner, provider.getCode(), version));
  }

  public Optional<ToolServiceReceipt> operation(
      String owner, ToolServiceProvider provider, String operation) {
    return Optional.ofNullable(mapper.operation(owner, provider.getCode(), operation))
        .map(value -> JsonUtils.fromJson(value, ToolServiceReceipt.class));
  }

  public void save(ToolServiceVersion version, long baseRevision) {
    mapper.insert(version);
    if (mapper.advance(version, baseRevision) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  public void record(
      String owner, ToolServiceProvider provider, String operation, ToolServiceReceipt receipt) {
    mapper.record(owner, provider.getCode(), operation, JsonUtils.toJson(receipt));
  }

  public Optional<String> taskVersion(String owner, String task, ToolServiceProvider provider) {
    return Optional.ofNullable(mapper.taskVersion(owner, task, provider.getCode()));
  }

  public void bind(String owner, String task, ToolServiceProvider provider, String version) {
    mapper.bind(owner, task, provider.getCode(), version);
  }
}
