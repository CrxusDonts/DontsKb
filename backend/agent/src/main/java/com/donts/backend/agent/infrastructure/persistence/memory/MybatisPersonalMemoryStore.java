package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemorySettings;
import com.donts.backend.agent.application.memory.dto.PersonalMemory;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.domain.memory.service.PersonalMemoryPolicy;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.OwnerLockApi;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 基于 MyBatis 的个人长期记忆与开关设置持久化适配器。
 */
@Repository
@RequiredArgsConstructor
public class MybatisPersonalMemoryStore implements PersonalMemoryStore {
  /**
   * 跨模块账号串行化咨询锁作用域。
   */
  private static final String LOCK_SCOPE = "agent.memory";

  /**
   * 当前功能的持久化访问入口，参与调用方事务。
   */
  private final PersonalMemoryMapper mapper;

  /**
   * 校验来源会话归属的会话 Mapper。
   */
  private final ConversationMapper conversations;

  /**
   * 账号存在性与事务级咨询锁契约。
   */
  private final OwnerLockApi ownerLocks;

  private static String uuid(String value) {
    try {
      return UUID.fromString(value).toString();
    } catch (RuntimeException e) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String hash(String data) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(data.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  @Override
  public List<PersonalMemory> list(String owner) {
    return mapper.list(owner);
  }

  @Override
  @Transactional
  public PersonalMemory save(
      String owner, String operation, String id, long revision, String content, String source) {
    // 1. 规范化内容与操作标识，在账号锁内核对完整输入的幂等指纹。
    String text = PersonalMemoryPolicy.content(content);
    String op = uuid(operation);
    String target = id == null ? op : uuid(id);
    lock(owner);
    String hash = hash(JsonUtils.toJson(Arrays.asList("save", target, revision, text, source)));
    PersonalMemory previous = result(owner, op, hash, PersonalMemory.class);
    if (previous != null) {
      return previous;
    }
    if (source != null && conversations.conversation(owner, source) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    // 2. 新增受数量限制；更正使用修订 CAS，记忆与操作回执一起提交。
    if (revision == 0 && id == null) {
      if (list(owner).size() >= 50) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      mapper.insert(owner, target, text, source);
    } else if (mapper.update(owner, target, revision, text) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    PersonalMemory saved = mapper.get(owner, target);
    mapper.record(owner, op, hash, JsonUtils.toJson(saved));
    return saved;
  }

  @Override
  @Transactional
  public PersonalMemory revoke(String owner, String operation, String id, long revision) {
    String op = uuid(operation), target = uuid(id);
    lock(owner);
    // 先核对撤销操作幂等记录，再按修订撤销，避免覆盖其他会话的更正。
    String hash = hash("revoke:" + target + ":" + revision);
    PersonalMemory previous = result(owner, op, hash, PersonalMemory.class);
    if (previous != null) {
      return previous;
    }
    if (mapper.revoke(owner, target, revision) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    PersonalMemory saved = mapper.get(owner, target);
    // 同时清除旧操作回执中的原文，重复请求也不能重新取得已撤销内容。
    mapper.redact(owner, target, JsonUtils.toJson(saved));
    mapper.record(owner, op, hash, JsonUtils.toJson(saved));
    return saved;
  }

  @Override
  @Transactional
  public int clear(String owner, String operation) {
    String op = uuid(operation);
    lock(owner);
    String hash = hash("clear-all");
    Integer previous = result(owner, op, hash, Integer.class);
    if (previous != null) {
      return previous;
    }
    // 在账号锁内撤销全部当前记忆并脱敏旧回执，任一 CAS 失败整体回滚。
    List<PersonalMemory> entries = list(owner);
    for (PersonalMemory m : entries) {
      if (mapper.revoke(owner, m.id(), m.revision()) != 1) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      PersonalMemory revoked = mapper.get(owner, m.id());
      String revokedJson = JsonUtils.toJson(revoked);
      mapper.redact(owner, m.id(), revokedJson);
    }
    mapper.record(owner, op, hash, JsonUtils.toJson(entries.size()));
    return entries.size();
  }

  @Override
  public MemorySettings settings(String owner) {
    MemorySettings settings = mapper.settings(owner);
    return settings == null ? new MemorySettings(false, 1) : settings;
  }

  @Override
  @Transactional
  public MemorySettings settings(String owner, String operation, long revision, boolean enabled) {
    String op = uuid(operation);
    lock(owner);
    // 设置变更同样记录幂等指纹并使用修订 CAS，禁止旧设置请求覆盖新决定。
    String hash = hash("settings:" + revision + ":" + enabled);
    MemorySettings previous = result(owner, op, hash, MemorySettings.class);
    if (previous != null) {
      return previous;
    }
    mapper.initialize(owner);
    if (mapper.updateSettings(owner, revision, enabled) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    MemorySettings saved = mapper.settings(owner);
    mapper.record(owner, op, hash, JsonUtils.toJson(saved));
    return saved;
  }

  @Override
  public String context(String owner) {
    if (!settings(owner).enabled()) {
      return "";
    }
    // 每次从权威记忆生成上下文，不保留独立框架副本，确保更正和撤销即时生效。
    List<PersonalMemory> memories = list(owner);
    return memories.stream()
        .map(m -> "[" + m.id() + " r" + m.revision() + "] " + m.content())
        .collect(Collectors.joining("\n"));
  }

  private void lock(String owner) {
    if (!ownerLocks.lockOwner(LOCK_SCOPE, owner)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  private <T> T result(String owner, String op, String hash, Class<T> type) {
    String previous = mapper.result(owner, op, hash);
    if (previous != null) {
      return JsonUtils.fromJson(previous, type);
    }
    if (mapper.used(owner, op) > 0) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return null;
  }
}
