package com.donts.backend.agent.application.serviceconfig;

import com.donts.backend.agent.application.serviceconfig.dto.*;
import com.donts.backend.agent.application.serviceconfig.port.*;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 本人服务配置、不可变凭据版本与任务绑定。 */
@Component
@RequiredArgsConstructor
public class ToolServiceSettings implements ToolServiceConnections {
  /** 配置仓储。 */
  private final ToolServiceSettingsStore store;

  /** 服务凭据加解密。 */
  private final ToolServiceCredentials credentials;

  /** 认证会话校验。 */
  private final ExecutionIdentity identity;

  @Transactional
  public ToolServiceSettingsView read(ExecutionIdentity.SessionReference session, String code) {
    ToolServiceProvider provider = ToolServiceProvider.fromCode(code);
    verify(session, provider);
    return view(
        session.ownerId(), provider, store.current(session.ownerId(), provider).orElse(null));
  }

  @Transactional
  public ToolServiceSettingsView save(
      ExecutionIdentity.SessionReference session, String code, ToolServiceSettingsCommand command) {
    ToolServiceProvider provider = ToolServiceProvider.fromCode(code);
    if (command == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String operation;
    try {
      operation = UUID.fromString(command.operationId()).toString();
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String owner = session.ownerId();
    long revision = verify(session, provider);
    String hash = hash(owner + ":" + code + ":" + JsonUtils.toCanonicalJson(command));
    Optional<ToolServiceReceipt> previous = store.operation(owner, provider, operation);
    if (previous.isPresent()) {
      if (!previous.get().requestHash().equals(hash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return previous.get().view();
    }
    if (command.baseRevision() < 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (revision != command.baseRevision()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    String template = validateTemplate(provider, command);
    boolean allowInternet = validateAllowInternet(provider, command);
    String plain = validateKey(command);
    ToolServiceVersion current = store.current(owner, provider).orElse(null);
    if (plain == null
        && !command.clearCredential()
        && current != null
        && current.credential() != null) {
      plain = credentials.decrypt(owner, provider, current.id(), current.credential());
    }
    if (command.enabled() && plain == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (plain != null && !credentials.available()) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    String versionId = UUID.randomUUID().toString();
    String encrypted =
        plain == null ? null : credentials.encrypt(owner, provider, versionId, plain);
    ToolServiceVersion version =
        ToolServiceVersion.builder()
            .id(versionId)
            .ownerId(owner)
            .provider(provider.getCode())
            .revision(revision + 1)
            .enabled(command.enabled())
            .credential(encrypted)
            .templateId(template)
            .allowInternet(allowInternet)
            .build();
    ToolServiceSettingsView result = view(owner, provider, version);
    store.save(version, revision);
    store.record(owner, provider, operation, new ToolServiceReceipt(hash, result));
    return result;
  }

  private String validateTemplate(
      ToolServiceProvider provider, ToolServiceSettingsCommand command) {
    String template =
        command.templateId() == null || command.templateId().isBlank()
            ? null
            : command.templateId().strip();
    if ((provider == ToolServiceProvider.TAVILY && template != null)
        || (template != null && !template.matches("[a-zA-Z0-9_-]{1,100}"))
        || (provider == ToolServiceProvider.E2B && command.enabled() && template == null)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return template;
  }

  private boolean validateAllowInternet(
      ToolServiceProvider provider, ToolServiceSettingsCommand command) {
    if (provider == ToolServiceProvider.TAVILY && command.allowInternet()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return provider == ToolServiceProvider.E2B && command.allowInternet();
  }

  private String validateKey(ToolServiceSettingsCommand command) {
    String plain = command.apiKey();
    if (plain != null
        && (plain.isBlank()
            || plain.length() > 4096
            || plain.contains("\r")
            || plain.contains("\n")
            || command.clearCredential())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return plain == null ? null : plain.strip();
  }

  private long verify(ExecutionIdentity.SessionReference session, ToolServiceProvider provider) {
    long revision = store.lock(session.ownerId(), provider);
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    return revision;
  }

  private ToolServiceSettingsView view(
      String owner, ToolServiceProvider provider, ToolServiceVersion version) {
    boolean available = false;
    if (version != null
        && version.enabled()
        && version.credential() != null
        && credentials.available()) {
      try {
        connection(owner, provider, version);
        available = true;
      } catch (BusinessException unavailable) {
        available = false;
      }
    }
    return ToolServiceSettingsView.builder()
        .provider(provider.getCode())
        .revision(version == null ? 0 : version.revision())
        .enabled(version != null && version.enabled())
        .credentialConfigured(version != null && version.credential() != null)
        .templateId(version == null ? null : version.templateId())
        .credentialStorageReady(credentials.available())
        .available(available)
        .allowInternet(version != null && version.allowInternet())
        .build();
  }

  @Override
  public Optional<ToolServiceConnection> current(String owner, ToolServiceProvider provider) {
    if (!credentials.available()) {
      return Optional.empty();
    }
    return store
        .current(owner, provider)
        .filter(ToolServiceVersion::enabled)
        .filter(v -> v.credential() != null)
        .map(v -> connection(owner, provider, v));
  }

  @Override
  @Transactional
  public Optional<ToolServiceConnection> freeze(
      String owner, String taskId, ToolServiceProvider provider) {
    store.lock(owner, provider);
    Optional<String> bound = store.taskVersion(owner, taskId, provider);
    if (bound.isPresent()) {
      return forTask(owner, taskId, provider);
    }
    Optional<ToolServiceConnection> current = current(owner, provider);
    current.ifPresent(value -> store.bind(owner, taskId, provider, value.version()));
    return current;
  }

  @Override
  public Optional<ToolServiceConnection> forTask(
      String owner, String taskId, ToolServiceProvider provider) {
    if (store.current(owner, provider).filter(ToolServiceVersion::enabled).isEmpty()) {
      return Optional.empty();
    }
    return store
        .taskVersion(owner, taskId, provider)
        .map(version -> pinned(owner, provider, version));
  }

  @Override
  public ToolServiceConnection pinned(String owner, ToolServiceProvider provider, String version) {
    ToolServiceVersion selected = owned(owner, provider, version);
    if (!selected.enabled()
        || store.current(owner, provider).filter(ToolServiceVersion::enabled).isEmpty()) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return connection(owner, provider, selected);
  }

  @Override
  public ToolServiceConnection forCleanup(
      String owner, ToolServiceProvider provider, String version) {
    return connection(owner, provider, owned(owner, provider, version));
  }

  private ToolServiceVersion owned(String owner, ToolServiceProvider provider, String version) {
    return store
        .version(owner, provider, version)
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  private ToolServiceConnection connection(
      String owner, ToolServiceProvider provider, ToolServiceVersion version) {
    if (version.credential() == null
        || (provider == ToolServiceProvider.E2B && version.templateId() == null)) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    String plain = credentials.decrypt(owner, provider, version.id(), version.credential());
    return new ToolServiceConnection(
        owner, provider, version.id(), plain, version.templateId(), version.allowInternet());
  }

  private static String hash(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }
}
