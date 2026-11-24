package com.donts.backend.agent.infrastructure.persistence.mcp;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpConnectionView;
import com.donts.backend.agent.application.mcp.dto.McpGrantScope;
import com.donts.backend.agent.application.mcp.dto.McpGrantView;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.mcp.dto.McpToolRisk;
import com.donts.backend.agent.application.mcp.dto.McpToolView;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.mcp.service.McpActionPolicy;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.agent.infrastructure.mcp.McpProperties;
import com.donts.backend.agent.infrastructure.mcp.McpProperties.Profile;
import com.donts.backend.agent.infrastructure.mcp.credential.McpCredentialCipher;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.OwnerLockApi;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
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

  private static List<McpToolView> tools(McpConnectionData c) {
    return List.of(JsonUtils.fromJson(c.catalog(), McpToolView[].class));
  }

  private static String uuid(String value) {
    try {
      return UUID.fromString(value).toString();
    } catch (RuntimeException e) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public static String hash(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  @Override
  public List<String> profiles() {
    return properties.getProfiles().keySet().stream().sorted().toList();
  }

  @Override
  public List<McpConnectionView> list(String owner) {
    List<McpConnectionData> connections = mapper.list(owner);
    return connections.stream().map(this::view).toList();
  }

  @Override
  @Transactional
  public McpConnectionView create(
      SessionReference s, String operation, String name, String profile, String credential) {
    // 1. 核对当前设备与配置档，使用规范化操作标识和完整输入指纹保证幂等。
    active(s);
    String id = uuid(operation);
    gateway.profile(profile);
    if (name == null || name.isBlank() || name.codePointCount(0, name.length()) > 80) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (!ownerLocks.lockOwner(LOCK_SCOPE, s.ownerId())) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    String fingerprint = hash(JsonUtils.toJson(Arrays.asList(name.strip(), profile, credential)));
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
    String encrypted =
        new McpCredentialCipher(properties.getMasterKeys(), properties.getKeyVersion())
            .encrypt(s.ownerId(), id, credential);
    McpConnectionData connection =
        McpConnectionData.builder()
            .id(id)
            .ownerId(s.ownerId())
            .name(name.strip())
            .profile(profile)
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
    McpConnectionData c = require(session.ownerId(), id);
    if (c.revokedAt() != null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    try {
      // 远程探测不占数据库事务；探测前后检查会话，保存时以连接修订进行 CAS。
      List<McpToolView> catalog = gateway.catalog(c, () -> active(session));
      active(session);
      String catalogJson = JsonUtils.toJson(catalog);
      if (mapper.catalog(c.ownerId(), id, c.revision(), catalogJson) != 1) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
    } catch (RuntimeException e) {
      mapper.failed(c.ownerId(), id);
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
  }

  @Override
  public List<McpGrantView> grants(SessionReference s, String id) {
    require(s.ownerId(), id);
    return mapper.grants(s.ownerId(), id, s.digest());
  }

  @Override
  @Transactional
  public McpGrantView grant(
      SessionReference s, String id, String operation, String tool, int seconds) {
    active(s);
    // 1. 在连接锁内核对工具定义、授权风险与有效期，只授予本设备会话。
    String op = uuid(operation);
    McpConnectionData c = mapper.lock(s.ownerId(), id);
    if (c == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    List<McpToolView> catalog = tools(c);
    McpToolView entry =
        catalog.stream()
            .filter(t -> t.name().equals(tool))
            .findFirst()
            .orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
    boolean readTool = McpToolRisk.READ.getCode().equals(entry.risk());
    if (c.revokedAt() != null
        || seconds < 60
        || seconds > 3600
        || !(readTool && gateway.profile(c.profile()).getReadTools().contains(tool)
            || Boolean.TRUE.equals(
                entry.inputSchema().get(McpActionPolicy.ACTION_EXTENSION_KEY)))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (!readTool) {
      gateway.writeDefinition(c, tool);
    }
    // 2. 原操作键重复时核对工具与有效期，不能把不同授权静默当作同一次操作。
    mapper.grant(
        s.ownerId(),
        id,
        op,
        tool,
        s.digest(),
        seconds,
        (readTool ? McpGrantScope.READ_ONLY : McpGrantScope.PROPOSAL_ONLY).getCode());
    McpGrantView saved = mapper.grantByOperation(s.ownerId(), id, op, s.digest());
    if (saved == null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (!saved.currentDevice()
        || !saved.toolName().equals(tool)
        || saved.expiresAt().getEpochSecond() - saved.createdAt().getEpochSecond() != seconds) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return saved;
  }

  @Override
  @Transactional
  public void revokeGrant(SessionReference s, String id) {
    active(s);
    String c = mapper.grantConnection(s.ownerId(), id);
    if (c == null || mapper.lock(s.ownerId(), c) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    mapper.revokeGrant(s.ownerId(), id);
  }

  @Override
  public void freeze(String owner, String task, String session) {
    // 准入时冻结设备的现有工具授权与目录摘要；后补授权不会被旧任务继承。
    for (McpGrantView grant : mapper.active(owner, session)) {
      McpConnectionData c = require(owner, grant.connectionId());
      if (tools(c).stream()
          .anyMatch(
              t ->
                  t.name().equals(grant.toolName())
                      && (McpToolRisk.READ.getCode().equals(t.risk())
                          || Boolean.TRUE.equals(
                              t.inputSchema().get(McpActionPolicy.ACTION_EXTENSION_KEY))))) {
        mapper.freeze(task, c.id(), grant.toolName(), hash(c.catalog()), grant.id());
      }
    }
  }

  @Override
  public List<McpScope> scopes(RunLease l) {
    return mapper.scopes(l.ownerId(), l.taskId(), l.sessionDigest());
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
    if (!scope.catalogHash().equals(hash(c.catalog()))
        || !gateway.profile(c.profile()).getReadTools().contains(tool)) {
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

  private McpConnectionView view(McpConnectionData c) {
    Profile profile = properties.getProfiles().get(c.profile());
    return McpConnectionView.builder()
        .id(c.id())
        .name(c.name())
        .profile(c.profile())
        .endpoint(profile == null ? "" : profile.getUrl())
        .credentialConfigured(c.credential() != null)
        .tools(tools(c))
        .testedAt(c.testedAt())
        .errorCode(c.errorCode())
        .revokedAt(c.revokedAt())
        .build();
  }
}
