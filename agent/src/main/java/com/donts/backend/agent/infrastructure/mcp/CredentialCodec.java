package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.infrastructure.mcp.credential.McpCredentialCipher;
import io.agentscope.core.message.*;
import java.net.http.HttpRequest;
import java.time.Duration;
import java.util.*;
import java.util.function.Consumer;
import lombok.RequiredArgsConstructor;

/** 请求头内的延迟凭据解密；不改变原请求时限、AAD或Bearer附加时机。 */
@RequiredArgsConstructor
final class CredentialCodec {
  /** 部署侧主密钥与版本配置，按原请求时机读取。 */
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
