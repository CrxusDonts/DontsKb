package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 会话工作对象引用索引与单调短句柄分配器，替代原数据库触发器 {@code trg_agent_assign_reference_handle}、
 * {@code agent_record_material_reference} 与 {@code agent_record_output_reference}。
 *
 * <p>在当前事务内通过 PostgreSQL 事务级咨询锁串行分配同会话同类型单调短句柄（如 {@code m1}/{@code d1}/{@code o1}），
 * 更新既有对象键时严格保留原短句柄。
 */
@Component
@RequiredArgsConstructor
public class ConversationReferenceRegistrar {
  /** 冻结材料索引标题的最大保留字符数（与 {@code agent_conversation_references.title} 一致）。 */
  private static final int MAX_MATERIAL_TITLE_LENGTH = 300;

  /** 未注册引用类型的兜底短句柄前缀。 */
  private static final String DEFAULT_PREFIX = "r";

  /** 会话引用索引与事务级咨询锁 Mapper。 */
  private final ConversationMapper conversations;

  /**
   * 按工作对象类型编码解析对应的单字母短句柄前缀。
   *
   * @param refType 工作对象类型编码，可为空
   * @return 稳定单字母前缀（material->m, document->d, capture->c, output->o, proposal->p, task->t, 其他->r）
   */
  public static String prefixForType(String refType) {
    if (refType == null) {
      return DEFAULT_PREFIX;
    }
    for (WorkRefType type : WorkRefType.values()) {
      if (type.getCode().equals(refType)) {
        return type.getHandlePrefix();
      }
    }
    return DEFAULT_PREFIX;
  }

  /**
   * 写入或刷新通用会话引用索引，并在首次写入时分配会话级单调短句柄。
   *
   * @param row 待写入的会话工作对象引用行
   */
  @Transactional
  public void upsertReference(ConversationReferenceRow row) {
    // 1. 获取同会话同类型事务级咨询锁，避免并发分配重复短句柄。
    conversations.lockReferenceHandleScope(row.ownerId(), row.conversationId(), row.refType());
    // 2. 已有显式短句柄或同键已存在行时沿用既有句柄，仅新对象键递增分配序号。
    String handle = resolveHandleForRow(row);
    ConversationReferenceRow resolved = row.toBuilder().shortHandle(handle).build();
    conversations.upsertReference(resolved);
  }

  /**
   * 在冻结材料写入后显式登记会话材料引用索引（存在同对象键时保持幂等不覆盖）。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 所属会话标识
   * @param taskId 材料所属任务标识
   * @param metadata 冻结材料元数据
   * @param touchedAt 最近触达时刻，为空时使用数据库当前时刻
   */
  @Transactional
  public void registerMaterialReference(
      String ownerId,
      String conversationId,
      String taskId,
      MaterialView metadata,
      Instant touchedAt) {
    if (StringUtils.isBlank(ownerId)
        || StringUtils.isBlank(conversationId)
        || StringUtils.isBlank(taskId)
        || metadata == null
        || StringUtils.isBlank(metadata.id())) {
      return;
    }
    // 1. 构造强类型材料引用并获取同会话材料短句柄咨询锁。
    MaterialRef ref = new MaterialRef(taskId, metadata.id(), metadata.sha256());
    conversations.lockReferenceHandleScope(ownerId, conversationId, ref.refType());
    // 2. 同对象键已登记时直接幂等返回，不额外推进短句柄序号。
    String existing =
        conversations.findReferenceHandle(ownerId, conversationId, ref.refType(), ref.objectKey());
    if (StringUtils.isNotBlank(existing)) {
      return;
    }
    String handle = allocateNextHandle(ownerId, conversationId, ref.refType());
    String truncatedTitle = StringUtils.left(metadata.title(), MAX_MATERIAL_TITLE_LENGTH);
    String title = StringUtils.isBlank(truncatedTitle) ? metadata.id() : truncatedTitle;
    ConversationReferenceRow row =
        ConversationReferenceRow.builder()
            .id(UUID.randomUUID().toString())
            .ownerId(ownerId)
            .conversationId(conversationId)
            .refType(ref.refType())
            .objectKey(ref.objectKey())
            .sourceTaskId(taskId)
            .goalRevision(0L)
            .versionLabel("r" + metadata.revision())
            .title(title)
            .status(null)
            .refJson(JsonUtils.toJson(ref))
            .touchedAt(touchedAt)
            .shortHandle(handle)
            .build();
    conversations.insertReferenceIfAbsent(row);
  }

  /**
   * 在工作区产物写入或更新后显式登记产物版本引用索引，冲突时刷新标题/角色/摘要并保留原短句柄。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 所属会话标识
   * @param taskId 产物所属任务标识
   * @param goalRevision 产物所属目标修订号
   * @param output 已持久化的工作区产物视图
   */
  @Transactional
  public void upsertOutputReference(
      String ownerId,
      String conversationId,
      String taskId,
      long goalRevision,
      WorkspaceOutputView output) {
    if (StringUtils.isBlank(ownerId)
        || StringUtils.isBlank(conversationId)
        || StringUtils.isBlank(taskId)
        || output == null
        || StringUtils.isBlank(output.id())) {
      return;
    }
    // 1. 构造强类型产物版本引用并获取同会话产物短句柄咨询锁。
    OutputRef ref =
        new OutputRef(
            taskId, output.id(), output.version(), output.sha256(), output.relativePath());
    conversations.lockReferenceHandleScope(ownerId, conversationId, ref.refType());
    // 2. 沿用既有版本行的短句柄，仅首次出现该产物版本时分配新短句柄。
    String handle =
        resolveExistingOrAllocateHandle(ownerId, conversationId, ref.refType(), ref.objectKey());
    ConversationReferenceRow row =
        ConversationReferenceRow.builder()
            .id(UUID.randomUUID().toString())
            .ownerId(ownerId)
            .conversationId(conversationId)
            .refType(ref.refType())
            .objectKey(ref.objectKey())
            .sourceTaskId(taskId)
            .goalRevision(goalRevision)
            .versionLabel("v" + output.version())
            .title(output.fileName())
            .status(output.role())
            .refJson(JsonUtils.toJson(ref))
            .touchedAt(output.updatedAt())
            .shortHandle(handle)
            .build();
    conversations.upsertOutputReference(row);
  }

  private String resolveHandleForRow(ConversationReferenceRow row) {
    if (StringUtils.isNotBlank(row.shortHandle())) {
      return row.shortHandle();
    }
    return resolveExistingOrAllocateHandle(
        row.ownerId(), row.conversationId(), row.refType(), row.objectKey());
  }

  private String resolveExistingOrAllocateHandle(
      String ownerId, String conversationId, String refType, String objectKey) {
    String existing =
        conversations.findReferenceHandle(ownerId, conversationId, refType, objectKey);
    if (StringUtils.isNotBlank(existing)) {
      return existing;
    }
    return allocateNextHandle(ownerId, conversationId, refType);
  }

  private String allocateNextHandle(String ownerId, String conversationId, String refType) {
    String prefix = prefixForType(refType);
    String handlePattern = "^" + prefix + "[0-9]+$";
    int currentMax =
        conversations.maxReferenceHandleNumber(ownerId, conversationId, refType, handlePattern);
    return prefix + (currentMax + 1);
  }
}
