package com.donts.backend.identity.application.device.dto;

import java.net.URI;
import java.util.Objects;
import org.apache.commons.lang3.StringUtils;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 可信配置的应用入口，不根据调用方Host头拼授权跳转。
 *
 * @param appOrigin 前端公开origin，开发默认localhost:5173
 */
@ConfigurationProperties("backend.identity")
public record DeviceIdentityProperties(String appOrigin) {
  public DeviceIdentityProperties {
    appOrigin = Objects.requireNonNullElse(appOrigin, "http://localhost:5173");
    URI uri = URI.create(appOrigin);
    boolean localHttp =
        "http".equals(uri.getScheme())
            && ("localhost".equals(uri.getHost())
                || "127.0.0.1".equals(uri.getHost())
                || "[::1]".equals(uri.getHost()));
    if ((!"https".equals(uri.getScheme()) && !localHttp)
        || uri.getHost() == null
        || uri.getRawUserInfo() != null
        || uri.getRawQuery() != null
        || uri.getRawFragment() != null
        || uri.getPort() > 65535
        || !(uri.getPath().isEmpty() || uri.getPath().equals("/"))) {
      throw new IllegalArgumentException(
          "backend.identity.app-origin must be a trusted HTTPS or loopback origin");
    }
    appOrigin = StringUtils.removeEnd(appOrigin, "/");
  }
}
