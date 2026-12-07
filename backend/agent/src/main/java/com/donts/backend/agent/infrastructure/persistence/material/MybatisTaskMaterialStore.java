package com.donts.backend.agent.infrastructure.persistence.material;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.material.dto.ConversationReadMaterial;
import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationReferenceRegistrar;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 任务冻结材料及跨任务材料回读溯源的 1-to-1 MyBatis 持久化适配器。
 */
@Repository
@RequiredArgsConstructor
public class MybatisTaskMaterialStore implements TaskMaterialStore {
  /** 材料与跨任务阅读溯源专属 Mapper。 */
  private final TaskMaterialMapper materials;

  /** 任务行查询 Mapper。 */
  private final TaskMapper tasks;

  /** 运行租约围栏端口。 */
  private final TaskFence fence;

  /** 同事务会话事件追加器。 */
  private final ConversationEvents events;

  /** 同事务会话工作对象引用与短句柄登记器。 */
  private final ConversationReferenceRegistrar referenceRegistrar;

  /** 可选注入的临时对象维护边界。 */
  private final ObjectProvider<AssetMaintenanceApi> temporaryAssets;

  /** 可选注入的私有资产查询边界。 */
  private final ObjectProvider<AssetApi> ownedAssets;

  @Override
  @Transactional
  public void recordRead(RunLease lease, String materialId, int offset, int end) {
    fence.assertActive(lease);
    if (offset < 0
        || end < offset
        || materials.recordRead(lease.taskId(), materialId, offset, end) != 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (end > offset) {
      materials.upsertRead(
          lease.ownerId(), lease.taskId(), lease.goalRevision(), lease.taskId(), materialId, end);
    }
    TaskRow row = requireTask(lease.ownerId(), lease.taskId());
    TaskView view = TaskRow.resolveView(row, temporaryAssets, ownedAssets);
    EventPayload payload = new EventPayload(view, null, null);
    events.append(row, ConversationEventKind.ACTIVITY, payload);
  }

  @Override
  @Transactional
  public void recordCrossTaskRead(RunLease lease, MaterialRef ref, int maxReadOffset) {
    // 1. 校验当前运行租约以及跨任务来源材料的账号归属与可选完整性摘要。
    fence.assertActive(lease);
    if (ref == null || maxReadOffset < 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    MaterialRow source =
        materials.materialById(lease.ownerId(), ref.sourceTaskId(), ref.materialId());
    if (source == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (ref.sha256() != null && !ref.sha256().equalsIgnoreCase(source.sha256())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    // 2. 在当前任务与目标修订下登记跨任务阅读最大偏移，保障引用校验可追溯。
    int bounded = Math.min(maxReadOffset, source.characters());
    materials.upsertRead(
        lease.ownerId(),
        lease.taskId(),
        lease.goalRevision(),
        ref.sourceTaskId(),
        ref.materialId(),
        bounded);
  }

  @Override
  @Transactional
  public List<MaterialView> materialViews(RunLease lease) {
    fence.assertActive(lease);
    List<MaterialView> views =
        materials.materialViews(lease.ownerId(), lease.taskId()).stream()
            .map(MaterialRow::view)
            .toList();
    ResearchPolicy.materialBudget(views.size(), 0);
    return views;
  }

  @Override
  @Transactional
  public Optional<MaterialContent> material(RunLease lease, String sourceId) {
    fence.assertActive(lease);
    MaterialRow row = materials.materialBySource(lease.taskId(), sourceId);
    return Optional.ofNullable(row).map(MaterialRow::content);
  }

  @Override
  @Transactional
  public MaterialContent saveMaterial(RunLease lease, MaterialContent material) {
    fence.assertActive(lease);
    // 1. 同来源优先复用既有冻结材料，避免重复扣减数量和字节预算。
    MaterialRow duplicate =
        materials.materialBySource(lease.taskId(), material.metadata().sourceId());
    if (duplicate != null) {
      return duplicate.content();
    }
    // 2. 校验新增材料后仍在单任务材料数量和总字节预算内，并同事务追加 activity 事件。
    List<MaterialView> current = requireTask(lease.ownerId(), lease.taskId()).view().materials();
    long nextBytes =
        current.stream().mapToLong(MaterialView::byteSize).sum() + material.metadata().byteSize();
    ResearchPolicy.materialBudget(current.size() + 1, nextBytes);
    materials.insertMaterial(lease.taskId(), lease.ownerId(), material, materialCardJson(material));
    TaskRow row = requireTask(lease.ownerId(), lease.taskId());
    referenceRegistrar.registerMaterialReference(
        lease.ownerId(), row.getConversationId(), lease.taskId(), material.metadata(), null);
    TaskView view = TaskRow.resolveView(row, temporaryAssets, ownedAssets);
    EventPayload payload = new EventPayload(view, null, null);
    events.append(row, ConversationEventKind.ACTIVITY, payload);
    MaterialRow saved = materials.materialBySource(lease.taskId(), material.metadata().sourceId());
    return saved.content();
  }

  @Override
  @Transactional
  public MaterialContent materialBlob(RunLease lease, String sourceId, String assetId) {
    fence.assertActive(lease);
    MaterialRow material = materials.materialBySource(lease.taskId(), sourceId);
    if (material == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    // 上传须在事务外完成；仅在当前租约仍有效时切换内联正文到稳定私有附件。
    materials.offloadMaterialBlob(lease.taskId(), material.id(), assetId);
    MaterialRow saved = materials.materialBySource(lease.taskId(), sourceId);
    return saved.content();
  }

  @Override
  public MaterialContent readMaterial(String ownerId, String taskId, String materialId) {
    requireTask(ownerId, taskId);
    MaterialRow row = materials.materialById(ownerId, taskId, materialId);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row.content();
  }

  @Override
  public MaterialContent readMaterialByRef(String ownerId, MaterialRef ref) {
    if (ref == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    requireTask(ownerId, ref.sourceTaskId());
    MaterialRow row = materials.materialById(ownerId, ref.sourceTaskId(), ref.materialId());
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (ref.sha256() != null && !ref.sha256().equalsIgnoreCase(row.sha256())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    return row.content();
  }

  @Override
  public Set<String> readMaterialIds(String ownerId, String taskId, long goalRevision) {
    requireTask(ownerId, taskId);
    return Set.copyOf(materials.readMaterialIds(ownerId, taskId, goalRevision));
  }

  @Override
  public Optional<ConversationReadMaterial> findConversationReadMaterial(
      String ownerId, String conversationId, String documentId, String captureId) {
    if (StringUtils.isBlank(ownerId)
        || StringUtils.isBlank(conversationId)
        || (StringUtils.isBlank(documentId) && StringUtils.isBlank(captureId))) {
      return Optional.empty();
    }
    MaterialRow row =
        materials.findConversationReadMaterial(
            ownerId,
            conversationId,
            StringUtils.stripToNull(documentId),
            StringUtils.stripToNull(captureId));
    if (row == null) {
      return Optional.empty();
    }
    MaterialRef ref = new MaterialRef(row.taskId(), row.id(), row.sha256());
    return Optional.of(new ConversationReadMaterial(ref, row.revision(), row.readCharacters()));
  }

  private static String materialCardJson(MaterialContent material) {
    MaterialCard card = material.metadata().card();
    return card == null ? null : JsonUtils.toJson(card);
  }

  private TaskRow requireTask(String ownerId, String taskId) {
    TaskRow row = tasks.task(ownerId, taskId);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row;
  }
}
