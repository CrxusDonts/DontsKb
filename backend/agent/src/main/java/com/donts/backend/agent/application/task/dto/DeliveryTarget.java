package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.domain.task.model.CreateDocumentRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.EditRequirement;
import com.donts.backend.agent.domain.task.model.OutputRequirement;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.asset.api.placement.PlacementPaths;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** 公开请求只能指定期望结果，不能提交回执、审批状态或服务端交付标识。
 * @param kind 交付类型
 * @param documentId 指定文档
 * @param baseRevision 修改前修订
 * @param expectedPath 工作区相对路径
 */
public record DeliveryTarget(
    String kind, String documentId, Long baseRevision, String expectedPath) {

  public DeliveryTarget {
    if ("document_edit".equals(kind)
        && baseRevision != null
        && baseRevision > 0
        && expectedPath == null) {
      documentId = UuidStrings.require(documentId);
    } else if ("output".equals(kind)
        && documentId == null
        && baseRevision == null
        && expectedPath != null) {
      try {
        String path = PlacementPaths.path(expectedPath.strip());
        if (path.startsWith("inputs/") || path.startsWith("skills/")) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        expectedPath = path.startsWith("outputs/") ? path : PlacementPaths.path("outputs/" + path);
      } catch (IllegalArgumentException invalid) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    } else if (!"document_create".equals(kind)
        || documentId != null
        || baseRevision != null
        || expectedPath != null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public String key() {
    return kind + ":" + (documentId == null ? expectedPath : documentId);
  }

  public DeliveryRequirement requirement(String taskId, long revision) {
    // 用户在任务受理时固定目标，后续文字引导只更新快照修订。
    String seed = taskId + ":" + key() + ":" + baseRevision;
    String id = UUID.nameUUIDFromBytes(seed.getBytes(StandardCharsets.UTF_8)).toString();
    return switch (kind) {
      case "document_edit" ->
          new EditRequirement(id, revision, "修改指定文章", documentId, baseRevision, true);
      case "document_create" -> new CreateDocumentRequirement(id, revision, "创建文章", true);
      case "output" -> new OutputRequirement(id, revision, expectedPath, expectedPath, true);
      default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
    };
  }
}
