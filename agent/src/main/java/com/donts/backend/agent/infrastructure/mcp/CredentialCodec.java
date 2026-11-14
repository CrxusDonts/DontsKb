package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.infrastructure.mcp.credential.McpCredentialCipher;
import io.agentscope.core.message.*;
import java.net.http.HttpRequest;
import java.time.Duration;
import java.util.*;
import java.util.function.Consumer;
import lombok.RequiredArgsConstructor;

/**
 * SDK传输构建阶段的凭据解密和请求头配置；实际发送前授权由HTTP客户端逐次执行。
 */
@RequiredArgsConstructor
final class CredentialCodec {
  /**
   * 部署侧主密钥与版本配置，在SDK customizeRequest构建回调中读取。
   */
  private final McpProperties properties;

  Consumer<HttpRequest.Builder> headers(McpConnectionData connection) {
    return request -> {
      request.timeout(Duration.ofSeconds(20));
      String credential =
          new McpCredentialCipher(properties.getMasterKeys(), properties.getKeyVersion())
              .decrypt(connection.ownerId(), connection.id(), connection.credential());
      if (credential != null) {
        request.header("Authorization", "Bearer " + credential);
      }
    };
  }
}
