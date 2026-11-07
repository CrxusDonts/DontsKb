package com.donts.backend.identity.infrastructure.session;

import cn.dev33.satoken.stp.StpUtil;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.identity.application.SessionGateway;
import org.springframework.stereotype.Component;

@Component
public class SaTokenSessions implements SessionGateway, CurrentActor {
  @Override
  public String login(String userId) {
    StpUtil.login(userId);
    return StpUtil.getTokenValue();
  }

  @Override
  public String currentUserId() {
    return StpUtil.getLoginIdAsString();
  }

  @Override
  public String requireUserId() {
    return currentUserId();
  }

  @Override
  public long remainingSeconds() {
    return StpUtil.getTokenTimeout();
  }

  @Override
  public String currentDeviceId() {
    StpUtil.checkLogin();
    String deviceType = StpUtil.getLoginDeviceType();
    return deviceType != null && deviceType.startsWith("device:")
        ? deviceType.substring("device:".length())
        : null;
  }

  @Override
  public void logout() {
    StpUtil.checkLogin();
    StpUtil.logout();
  }
}
