package com.donts.backend.agent.infrastructure.persistence.mcp;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpConnectionOptions;
import com.donts.backend.agent.application.mcp.dto.McpConnectionView;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.mcp.dto.McpToolCatalog;
import com.donts.backend.agent.application.mcp.dto.McpToolRisk;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.application.mcp.port.McpBusinessAccessStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.agent.infrastructure.mcp.McpProperties;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.Profile;
import com.donts.backend.agent.infrastructure.mcp.RemoteMcpAuthenticationException;
import com.donts.backend.agent.infrastructure.mcp.credential.McpCredentialCipher;
import com.donts.backend.agent.infrastructure.mcp.oauth.McpOAuthAuthorization;
import com.donts.backend.agent.infrastructure.mcp.oauth.McpOAuthDiscovery;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.OwnerLockApi;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 基于 MyBatis 的 MCP 连接配置、设备授权与工具调用审计持久化适配器。
 */
@Repository
@RequiredArgsConstructor
public class MybatisMcpConnectionStore implements McpConnectionStore {
  /**
   * 跨模块账号串行化咨询锁作用域。
   */
  private static final String LOCK_SCOPE = "agent.mcp";

  /** No credential required. */
  private static final String AUTH_NONE = "none";

  /** OAuth lifecycle. */
  private static final String AUTH_OAUTH = "oauth";

  /** Explicit bearer token. */
  private static final String AUTH_BEARER = "bearer";

  /**
   * 当前功能的持久化访问入口，参与调用方事务。
   */
  private final McpMapper mapper;

  /**
   * 执行 MCP 协议调用与受控工具定义校验的入口。
   */
  private final McpGateway gateway;

  /**
   * 当前运行所需的模型或 MCP 配置。
   */
  private final McpProperties properties;

  /**
   * 可信设备会话身份与撤销状态查询入口。
   */
  private final ExecutionIdentity identity;

  /**
   * 账号存在性与事务级咨询锁契约。
   */
  private final OwnerLockApi ownerLocks;

  /** Durable resource-level access rules. */
  private final McpBusinessAccessStore businessAccess;

  /** Bounded token renewal on an OAuth connection. */
  private final McpOAuthAuthorization oauth;

  private static List<McpToolView> tools(McpConnectionData c) {
    return List.of(JsonUtils.fromJson(c.catalog(), McpToolView[].class));
  }

  private static String uuid(String value) {
    return UuidStrings.require(value);
  }

  public static String hash(String value) {
    return ContentDigests.sha256(value);
  }

  private List<String> profiles() {
    return Stream.concat(
            Stream.of(McpGateway.CUSTOM, McpGateway.GITHUB),
            properties.getProfiles().keySet().stream())
        .distinct()
        .sorted()
        .toList();
  }

  @Override
  public List<McpConnectionView> list(String owner) {
    List<McpConnectionData> connections = mapper.list(owner);
    return connections.stream().map(this::view).toList();
  }

  @Override
  @Transactional
  public McpConnectionView create(
      SessionReference s,
      String operation,
      String name,
      String profile,
      String endpoint,
      String authMode,
      String credential) {
    active(s);
    String id = uuid(operation);
    boolean supplied = credential != null && !credential.isBlank();
    if (authMode == null
        || !List.of(AUTH_NONE, AUTH_BEARER, AUTH_OAUTH).contains(authMode)
        || AUTH_BEARER.equals(authMode) != supplied
        || supplied
            && (credential.length() > 4096
                || credential.chars().anyMatch(c -> c < 33 || c > 126))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (name == null || name.isBlank() || name.codePointCount(0, name.length()) > 80) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (!ownerLocks.lockOwner(LOCK_SCOPE, s.ownerId())) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    String target =
        McpGateway.CUSTOM.equals(profile)
            ? McpGateway.customEndpoint(endpoint)
            : configuredEndpoint(profile, endpoint);
    McpCredentialCipher cipher =
        new McpCredentialCipher(properties.getMasterKeys(), properties.getKeyVersion());
    String payload =
        JsonUtils.toJson(
            Arrays.asList(name.strip(), profile, target, authMode, supplied ? credential : null));
    String fingerprint = supplied ? cipher.fingerprint(s.ownerId(), payload) : hash(payload);
    McpConnectionData original = mapper.get(s.ownerId(), id);
    if (original != null) {
      if (!original.fingerprint().equals(fingerprint)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return view(original);
    }
    if (mapper.list(s.ownerId()).size() >= 20) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    // 2. 凭据按账号和连接标识绑定加密，持久化后只返回不含明文凭据的视图。
    String encrypted = cipher.encrypt(s.ownerId(), id, supplied ? credential : null);
    McpConnectionData connection =
        McpConnectionData.builder()
            .id(id)
            .ownerId(s.ownerId())
            .name(name.strip())
            .profile(profile)
            .endpoint(target)
            .authMode(authMode)
            .credential(encrypted)
            .catalog("[]")
            .revision(1)
            .testedAt(null)
            .errorCode(null)
            .revokedAt(null)
            .fingerprint(fingerprint)
            .build();
    mapper.insert(connection);
    McpConnectionData saved = require(s.ownerId(), id);
    return view(saved);
  }

  @Override
  public McpConnectionView probe(SessionReference session, String id) {
    active(session);
    McpConnectionData c = oauth.refreshIfNeeded(require(session.ownerId(), id));
    if (c.revokedAt() != null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    ensureAuthorized(c);
    try {
      // 远程探测不占数据库事务；探测前后检查会话，保存时以连接修订进行 CAS。
      List<McpToolView> catalog = gateway.catalog(c, () -> active(session));
      active(session);
      String catalogJson = JsonUtils.toJson(catalog);
      if (mapper.catalog(c.ownerId(), id, c.revision(), catalogJson) != 1) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
    } catch (RemoteMcpAuthenticationException e) {
      mapper.failed(c.ownerId(), id, c.revision(), "remote_authentication_failed");
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    } catch (BusinessException e) {
      String error =
          e.getCode() == ErrorCode.PAYLOAD_TOO_LARGE
              ? "catalog_too_large"
              : "connection_unavailable";
      mapper.failed(c.ownerId(), id, c.revision(), error);
      throw e;
    } catch (RuntimeException e) {
      mapper.failed(c.ownerId(), id, c.revision(), "connection_unavailable");
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    McpConnectionData saved = require(c.ownerId(), id);
    return view(saved);
  }

  @Override
  @Transactional
  public void revoke(SessionReference s, String id) {
    active(s);
    if (mapper.lock(s.ownerId(), id) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    mapper.revoke(s.ownerId(), id);
    mapper.clearOAuth(s.ownerId(), id);
  }

  @Override
  public void freeze(String owner, String task, String session) {
    businessAccess.freeze(owner, task);
  }

  @Override
  public List<McpScope> scopes(RunLease l) {
    return mapper.scopes(l.ownerId(), l.taskId(), l.sessionDigest());
  }

  @Override
  public List<McpToolCatalog> discover(RunLease lease, String connectionId) {
    active(new SessionReference(lease.ownerId(), lease.sessionDigest()));
    Map<String, List<McpScope>> grants =
        scopes(lease).stream().collect(Collectors.groupingBy(McpScope::connectionId));
    List<McpToolCatalog> result = new ArrayList<>();
    for (McpConnectionData connection : mapper.list(lease.ownerId())) {
      if (connection.revokedAt() != null
          || (connectionId != null && !connectionId.equals(connection.id()))) {
        continue;
      }
      boolean ready =
          connection.testedAt() != null && connection.errorCode() == null && authorized(connection);
      List<McpScope> allowed = grants.getOrDefault(connection.id(), List.of());
      List<McpToolView> visible =
          ready && !allowed.isEmpty() ? authorizedTools(connection, allowed) : List.of();
      result.add(
          new McpToolCatalog(
              connection.id(), connection.name(), connection.profile(), ready, visible));
    }
    return List.copyOf(result);
  }

  private static List<McpToolView> authorizedTools(
      McpConnectionData connection, List<McpScope> scopes) {
    String digest = hash(connection.catalog());
    Set<String> allowed =
        scopes.stream()
            .filter(scope -> digest.equals(scope.catalogHash()))
            .map(McpScope::toolName)
            .collect(Collectors.toSet());
    if (allowed.isEmpty()) {
      return List.of();
    }
    return tools(connection).stream()
        .filter(tool -> allowed.contains(tool.name()))
        .filter(
            tool ->
                McpToolRisk.findByCode(tool.risk()).orElse(McpToolRisk.DENIED)
                    != McpToolRisk.DENIED)
        .toList();
  }

  @Override
  public McpConnectionData resolve(RunLease l, String connection, String tool) {
    active(new SessionReference(l.ownerId(), l.sessionDigest()));
    // 先核对准入冻结范围，再比对当前目录摘要，防止工具定义变化扩大授权。
    List<McpScope> frozenScopes = scopes(l);
    McpScope scope =
        frozenScopes.stream()
            .filter(s -> s.connectionId().equals(connection) && s.toolName().equals(tool))
            .findFirst()
            .orElseThrow(() -> new BusinessException(ErrorCode.OPERATION_CONFLICT));
    McpConnectionData c = require(l.ownerId(), connection);
    ensureAuthorized(c);
    if (!scope.catalogHash().equals(hash(c.catalog())) || !catalogRead(c, tool)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return c;
  }

  @Override
  public McpConnectionData resolveAction(RunLease l, String connection, String tool) {
    active(new SessionReference(l.ownerId(), l.sessionDigest()));
    List<McpScope> frozenScopes = scopes(l);
    McpScope scope =
        frozenScopes.stream()
            .filter(v -> v.connectionId().equals(connection) && v.toolName().equals(tool))
            .findFirst()
            .orElseThrow(() -> new BusinessException(ErrorCode.OPERATION_CONFLICT));
    McpConnectionData c = require(l.ownerId(), connection);
    ensureAuthorized(c);
    if (!scope.catalogHash().equals(hash(c.catalog()))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    gateway.writeDefinition(c, tool);
    return c;
  }

  @Override
  @Transactional
  public void begin(RunLease l, String call, String connection, String tool, String hash) {
    // 工具调用键绑定任务与目标修订；再次使用相同调用键时必须保持输入摘要一致。
    mapper.begin(
        UUID.nameUUIDFromBytes(
                (l.taskId() + ":" + l.goalRevision() + ":" + call).getBytes(StandardCharsets.UTF_8))
            .toString(),
        l,
        call,
        connection,
        tool,
        hash);
    if (!hash.equals(mapper.callHash(l, call))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  @Override
  @Transactional
  public void audit(
      RunLease l, String call, String connection, String tool, String status, String digest) {
    if (mapper.audit(l, call, connection, tool, status, digest) != 1) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  private void active(SessionReference s) {
    if (!identity.isActive(s)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  }

  private McpConnectionData require(String owner, String id) {
    McpConnectionData c = mapper.get(owner, id);
    if (c == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return c;
  }

  private String configuredEndpoint(String profile, String endpoint) {
    if (endpoint != null && !endpoint.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return gateway.profile(profile).getUrl();
  }

  @Override
  public List<McpConnectionOptions> options() {
    return profiles().stream()
        .map(
            profile -> {
              String endpoint =
                  McpGateway.CUSTOM.equals(profile) ? null : gateway.profile(profile).getUrl();
              boolean configured = McpOAuthDiscovery.available(properties, profile);
              String reason = configured ? null : "尚未为此服务配置注册的 OAuth 应用，可使用服务提供的访问令牌。";
              return new McpConnectionOptions(profile, endpoint, configured, reason);
            })
        .toList();
  }

  @Override
  public McpConnectionData businessConnection(String owner, String id) {
    McpConnectionData data = mapper.lock(owner, id);
    if (data == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (data.revokedAt() != null
        || AUTH_OAUTH.equals(data.authMode())
            && (data.credential() == null || expired(data) && data.refreshCredential() == null)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (data.testedAt() == null || data.errorCode() != null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return data;
  }

  @Override
  public McpToolView catalogTool(String owner, String connectionId, String tool) {
    McpConnectionData c = require(owner, connectionId);
    ensureAuthorized(c);
    if (c.testedAt() == null || c.errorCode() != null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return tools(c).stream()
        .filter(
            entry ->
                entry.name().equals(tool) && !McpToolRisk.DENIED.getCode().equals(entry.risk()))
        .findFirst()
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  private static boolean catalogRead(McpConnectionData c, String tool) {
    return tools(c).stream()
        .anyMatch(
            entry -> entry.name().equals(tool) && McpToolRisk.READ.getCode().equals(entry.risk()));
  }

  private static boolean authorized(McpConnectionData c) {
    return c.revokedAt() == null
        && (!AUTH_OAUTH.equals(c.authMode())
            || (c.credential() != null && (!expired(c) || c.refreshCredential() != null)));
  }

  private static void ensureAuthorized(McpConnectionData c) {
    if (!authorized(c)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  private static boolean expired(McpConnectionData c) {
    return c.credentialExpiresAt() != null && !c.credentialExpiresAt().isAfter(Instant.now());
  }

  private String authorizationStatus(McpConnectionData c) {
    if (!AUTH_OAUTH.equals(c.authMode())) {
      return "not_required";
    }
    if (mapper.oauthPending(c.ownerId(), c.id())) {
      return "pending";
    }
    if (expired(c) && c.refreshCredential() == null) {
      return "expired";
    }
    if (c.credential() != null) {
      return "authorized";
    }
    return "required";
  }

  private McpConnectionView view(McpConnectionData c) {
    Profile profile = gateway.profile(c);
    return McpConnectionView.builder()
        .id(c.id())
        .name(c.name())
        .profile(c.profile())
        .endpoint(profile == null ? "" : profile.getUrl())
        .credentialConfigured(c.credential() != null)
        .authMode(c.authMode())
        .authorizationStatus(authorizationStatus(c))
        .tools(tools(c))
        .testedAt(c.testedAt())
        .errorCode(c.errorCode())
        .revokedAt(c.revokedAt())
        .build();
  }
}
