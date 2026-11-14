package com.donts.backend.agent.application.model.port;

import com.donts.backend.agent.application.model.dto.*;
import java.util.Optional;

/**
 * 保存配置版本和操作回执；调用方负责事务与账号锁。
 */
public interface ModelConfigurationStore {
  Optional<ModelConfiguration> current(String owner);

  Optional<ModelConfiguration> find(String owner, String id);

  long lock(String owner);

  Optional<ModelSettingsReceipt> operation(String owner, String operation);

  void save(ModelConfiguration value);

  void record(String owner, String operation, ModelSettingsReceipt receipt);
}
