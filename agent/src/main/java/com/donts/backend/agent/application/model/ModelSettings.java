package com.donts.backend.agent.application.model;

import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.model.port.*;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 个人模型设置用例；不可变旧版本供已受理任务和审批恢复继续使用。
 */
@Component
@RequiredArgsConstructor
public class ModelSettings {
  /**
   * 保存配置版本和操作回执。
   */
  private final ModelConfigurationStore store;

  /**
   * 独立主密钥保护的凭据。
   */
  private final ModelCredentials credentials;

  /**
   * 部署默认与本地HTTP部署策略。
   */
  private final ModelDefaults defaults;

  private static String hash(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  public ModelSettingsView get(String owner) {
    return store
        .current(owner)
        .map(this::view)
        .orElseGet(
            () ->
                defaults.settings().toBuilder()
                    .credentialStorageReady(credentials.available())
                    .build());
  }

  @Transactional
  public ModelSettingsView save(String owner, ModelSettingsCommand command) {
    String operation;
    try {
      operation = UUID.fromString(command.operationId()).toString();
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String hash = hash(owner + ":" + operation + ":" + JsonUtils.toCanonicalJson(command));
    long revision = store.lock(owner);
    Optional<ModelSettingsReceipt> replay = store.operation(owner, operation);
    if (replay.isPresent()) {
      if (!replay.get().requestHash().equals(hash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return replay.get().result();
    }
    validate(command);
    if (command.baseRevision() != revision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    if (!credentials.available()) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    String id = UUID.randomUUID().toString();
    String plain = command.apiKey();
    if (plain == null) {
      ModelConfiguration previous =
          store.current(owner).orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
      plain = key(previous);
    }
    ModelConfiguration configured =
        ModelConfiguration.builder()
            .id(id)
            .ownerId(owner)
            .revision(revision + 1)
            .baseUrl(command.baseUrl().strip().replaceAll("/+$", ""))
            .modelName(command.modelName().strip())
            .enabled(command.enabled())
            .reasoningSummary(command.reasoningSummary())
            .credential(credentials.encrypt(owner, id, plain))
            .build();
    store.save(configured);
    ModelSettingsView result = view(configured);
    store.record(owner, operation, new ModelSettingsReceipt(hash, result));
    return result;
  }

  public boolean storageAvailable() {
    return credentials.available();
  }

  public Optional<ModelConfiguration> current(String owner) {
    return store.current(owner);
  }

  public Optional<ModelConfiguration> pinned(String owner, String version) {
    return store.find(owner, version);
  }

  public String key(ModelConfiguration value) {
    return credentials.decrypt(value.ownerId(), value.id(), value.credential());
  }

  private ModelSettingsView view(ModelConfiguration value) {
    return ModelSettingsView.builder()
        .revision(value.revision())
        .baseUrl(value.baseUrl())
        .modelName(value.modelName())
        .enabled(value.enabled())
        .reasoningSummary(value.reasoningSummary())
        .hasApiKey(value.credential() != null)
        .source(ModelConfigurationSource.PERSONAL.getCode())
        .credentialStorageReady(credentials.available())
        .apiStyle(ModelConfiguration.API_STYLE_RESPONSES)
        .build();
  }

  private void validate(ModelSettingsCommand input) {
    if (input.baseRevision() == null
        || input.baseRevision() < 0
        || input.enabled() == null
        || input.baseUrl() == null
        || input.baseUrl().length() > 2048
        || input.baseUrl().codePoints().anyMatch(Character::isISOControl)
        || input.modelName() == null
        || input.modelName().isBlank()
        || input.modelName().length() > 200
        || input.modelName().codePoints().anyMatch(Character::isISOControl)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    endpoint(input.baseUrl());
    if (input.apiKey() != null
        && (input.apiKey().isBlank()
            || input.apiKey().length() > 4096
            || input
                .apiKey()
                .codePoints()
                .anyMatch(c -> Character.isISOControl(c) || Character.isWhitespace(c)))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private void endpoint(String baseUrl) {
    try {
      URI endpoint = URI.create(baseUrl);
      boolean loopback =
          defaults.allowsLoopbackHttp()
              && "http".equals(endpoint.getScheme())
              && Set.of("127.0.0.1", "localhost", "[::1]").contains(endpoint.getHost());
      if (!("https".equals(endpoint.getScheme()) || loopback)
          || endpoint.getHost() == null
          || endpoint.getRawUserInfo() != null
          || endpoint.getRawQuery() != null
          || endpoint.getRawFragment() != null
          || endpoint.getPort() > 65535
          || endpoint.getPath().replaceAll("/+$", "").endsWith("/responses")) {
        throw new IllegalArgumentException();
      }
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
