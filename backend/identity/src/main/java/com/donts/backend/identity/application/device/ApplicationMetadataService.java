package com.donts.backend.identity.application.device;

import com.donts.backend.identity.api.ApplicationMetadataApi;
import com.donts.backend.identity.application.device.dto.DeviceIdentityProperties;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/**
 * 基于身份部署配置提供可信应用元数据的内部实现。
 */
@Service
@RequiredArgsConstructor
public class ApplicationMetadataService implements ApplicationMetadataApi {
  /**
   * 受校验的身份部署属性。
   */
  private final DeviceIdentityProperties properties;

  @Override
  public String appOrigin() {
    return properties.appOrigin();
  }
}
