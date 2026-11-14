package com.donts.backend.agent.infrastructure.persistence.model;

import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.model.port.ModelConfigurationStore;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/**
 * 单事务配置存储与现有任务模型外键登记。
 */
@Repository
@RequiredArgsConstructor
public class MybatisModelConfigurationStore implements ModelConfigurationStore {
  /**
   * 只持久化密文/非秘密元数据的SQL。
   */
  private final ModelSettingsMapper mapper;

  @Override
  public Optional<ModelConfiguration> current(String owner) {
    return Optional.ofNullable(mapper.current(owner));
  }

  @Override
  public Optional<ModelConfiguration> find(String owner, String id) {
    return Optional.ofNullable(mapper.find(owner, id));
  }

  @Override
  public long lock(String owner) {
    mapper.initialize(owner);
    return mapper.lock(owner);
  }

  @Override
  public Optional<ModelSettingsReceipt> operation(String owner, String operation) {
    return Optional.ofNullable(mapper.operation(owner, operation))
        .map(json -> JsonUtils.fromJson(json, ModelSettingsReceipt.class));
  }

  @Override
  public void save(ModelConfiguration value) {
    mapper.connection(value);
    mapper.model(value);
    mapper.insert(value);
    if (mapper.publish(value) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  @Override
  public void record(String owner, String operation, ModelSettingsReceipt receipt) {
    mapper.record(owner, operation, JsonUtils.toJson(receipt));
  }
}
