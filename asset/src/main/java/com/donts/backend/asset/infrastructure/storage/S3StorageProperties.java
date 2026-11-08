package com.donts.backend.asset.infrastructure.storage;

import java.net.InetAddress;
import java.net.URI;
import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;

@Getter
@Setter
@ConfigurationProperties(prefix = "backend.asset")
public class S3StorageProperties {
  /**
   * 运维显式配置的 S3 HTTP(S) 服务端点，不允许凭据、查询或路径。
   */
  private String endpoint;

  /**
   * 浏览器可达的独立上传端点，省略时沿用内部服务端点。
   */
  private String uploadEndpoint;

  /**
   * 签名使用的区域，本地 S3 兼容服务的默认值为 us-east-1。
   */
  private String region = "us-east-1";

  /**
   * 预先建立的私有存储桶，应用不会自动创建或改写桶策略。
   */
  private String bucket;

  /**
   * 显式配置的存储访问标识；SigV4能力URL按协议携带标识，能力URL不得记录。
   */
  private String accessKey;

  /**
   * 显式配置的存储访问密钥，不进入 URL、日志或自动生成的 toString。
   */
  private String secretKey;

  public URI validatedEndpoint() {
    requireStorageConfiguration();
    return parseEndpoint(endpoint, "backend.asset.endpoint");
  }

  public URI validatedUploadEndpoint() {
    requireStorageConfiguration();
    URI parsed =
        parseEndpoint(
            uploadEndpoint == null || uploadEndpoint.isBlank() ? endpoint : uploadEndpoint,
            "backend.asset.upload-endpoint");
    if ("http".equals(parsed.getScheme()) && !isLoopback(parsed.getHost())) {
      throw new IllegalStateException("附件浏览器上传端点必须使用 HTTPS，只有本机回环允许 HTTP");
    }
    return parsed;
  }

  private URI parseEndpoint(String value, String property) {
    URI parsed;
    try {
      parsed = URI.create(value);
    } catch (IllegalArgumentException _) {
      // 不传播 URI 解析异常中的原始配置，避免错误日志泄露用户误填的凭据。
      throw new IllegalStateException(property + " 必须是无凭据的 HTTP(S) 服务端点");
    }
    if ((!"http".equals(parsed.getScheme()) && !"https".equals(parsed.getScheme()))
        || parsed.getHost() == null
        || parsed.getUserInfo() != null
        || parsed.getQuery() != null
        || parsed.getFragment() != null
        || (parsed.getPath() != null
            && !parsed.getPath().isEmpty()
            && !parsed.getPath().equals("/"))) {
      throw new IllegalStateException(property + " 必须是无凭据、查询或业务路径的 HTTP(S) 服务端点");
    }
    return parsed;
  }

  private boolean isLoopback(String host) {
    if ("localhost".equalsIgnoreCase(host)) {
      return true;
    }
    try {
      // 字面地址解析不访问 DNS，不能因任意域名临时解析到回环而放宽公网 HTTP。
      return InetAddress.ofLiteral(host).isLoopbackAddress();
    } catch (IllegalArgumentException _) {
      return false;
    }
  }

  private void requireStorageConfiguration() {
    if (endpoint == null
        || endpoint.isBlank()
        || region == null
        || region.isBlank()
        || bucket == null
        || !bucket.matches("[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]")
        || bucket.contains("..")
        || accessKey == null
        || accessKey.isBlank()
        || secretKey == null
        || secretKey.isBlank()) {
      throw new IllegalStateException(
          "启用附件需完整配置 backend.asset 的 endpoint、region、bucket、access-key 和 secret-key");
    }
  }
}
