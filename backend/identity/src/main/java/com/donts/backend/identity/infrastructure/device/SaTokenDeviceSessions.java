package com.donts.backend.identity.infrastructure.device;

import cn.dev33.satoken.stp.StpUtil;
import cn.dev33.satoken.stp.parameter.SaLoginParameter;
import com.donts.backend.identity.application.device.port.DeviceSessionGateway;
import com.donts.backend.identity.infrastructure.session.SaTokenDeviceTypes;
import org.springframework.stereotype.Component;

@Component
public class SaTokenDeviceSessions implements DeviceSessionGateway {
  @Override
  public String issue(String ownerId, String deviceId, long timeoutSeconds) {
    // 官方API创建服务端会话，不覆盖当前HTTP登录状态，也不自行实现令牌存储。
    SaLoginParameter parameters =
        new SaLoginParameter()
            .setDeviceType(SaTokenDeviceTypes.toSaDeviceType(deviceId))
            .setTimeout(timeoutSeconds);
    return StpUtil.createLoginSession(ownerId, parameters);
  }

  @Override
  public void revoke(String ownerId, String deviceId) {
    StpUtil.logout(ownerId, SaTokenDeviceTypes.toSaDeviceType(deviceId));
  }
}
