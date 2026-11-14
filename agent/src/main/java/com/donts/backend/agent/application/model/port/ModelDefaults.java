package com.donts.backend.agent.application.model.port;

import com.donts.backend.agent.application.model.dto.ModelSettingsView;

/**
 * 部署默认的非秘密元数据，不能把部署Key复制到个人设置。
 */
public interface ModelDefaults {
  ModelSettingsView settings();

  default boolean allowsLoopbackHttp() {
    return false;
  }
}
