package com.donts.backend.agent.application.systemtools;

import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optBool;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optInt;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optLong;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optString;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optStringList;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.putIfNonNull;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.reqString;

import com.donts.backend.agent.application.approval.dto.SystemActionChange;
import com.donts.backend.agent.application.approval.dto.SystemActionDetail;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 文档管理可逆写操作的 {@code SystemActionPayload} 构造协作者。 */
final class DocumentWritePayloads {
  private DocumentWritePayloads() {}

  static SystemActionPayload build(
      KnowledgeApi knowledge, String ownerId, String action, Map<String, Object> args) {
    return switch (action) {
      case ManageDocToolHandler.ACTION_MOVE -> buildMove(knowledge, ownerId, args);
      case ManageDocToolHandler.ACTION_CREATE_TAG -> buildCreateTag(args);
      case ManageDocToolHandler.ACTION_RENAME_TAG -> buildRenameTag(args);
      case ManageDocToolHandler.ACTION_SET_TAGS -> buildSetTags(knowledge, ownerId, args);
      case ManageDocToolHandler.ACTION_CHECKPOINT -> buildCheckpoint(knowledge, ownerId, args);
      case ManageDocToolHandler.ACTION_RESTORE_VERSION ->
          buildRestoreVersion(knowledge, ownerId, args);
      case ManageDocToolHandler.ACTION_FAVORITE -> buildFavorite(knowledge, ownerId, args);
      case ManageDocToolHandler.ACTION_TRASH -> buildTrash(knowledge, ownerId, args);
      case ManageDocToolHandler.ACTION_RESTORE -> buildRestore(args);
      case ManageDocToolHandler.ACTION_ATTACH_ASSET -> buildAsset(knowledge, ownerId, args, true);
      case ManageDocToolHandler.ACTION_DETACH_ASSET -> buildAsset(knowledge, ownerId, args, false);
      default -> throw new IllegalArgumentException("不支持的文档管理操作：" + action);
    };
  }

  private static SystemActionPayload buildMove(
      KnowledgeApi knowledge, String ownerId, Map<String, Object> args) {
    String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
    String parentId = optString(args, SystemActionFields.PARENT_ID);
    Integer rawPosition = optInt(args, SystemActionFields.POSITION);
    int position = rawPosition == null ? 0 : rawPosition;
    DocumentSnapshot doc = knowledge.readSnapshot(ownerId, documentId);
    Map<String, Object> params = new LinkedHashMap<>();
    params.put(SystemActionFields.DOCUMENT_ID, documentId);
    putIfNonNull(params, SystemActionFields.PARENT_ID, parentId);
    params.put(SystemActionFields.POSITION, position);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_DOCUMENT)
            .action(ManageDocToolHandler.ACTION_MOVE)
            .title("移动文档位置")
            .summary("移动文档「" + doc.title() + "」到新的目录位置")
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetRef(new DocumentRef(doc.id(), doc.revision()))
            .targetLabel(doc.title())
            .changes(
                List.of(
                    new SystemActionChange("父文档", null, parentId == null ? "（根目录）" : parentId),
                    new SystemActionChange("排序位置", null, String.valueOf(position))))
            .build();
    return new SystemActionPayload(detail, documentId, params);
  }

  private static SystemActionPayload buildCreateTag(Map<String, Object> args) {
    String name = reqString(args, SystemActionFields.NAME);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_DOCUMENT)
            .action(ManageDocToolHandler.ACTION_CREATE_TAG)
            .title("新建知识库标签")
            .summary("创建标签「" + name + "」")
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetLabel(name)
            .changes(List.of(new SystemActionChange("标签名称", null, name)))
            .build();
    return new SystemActionPayload(detail, "new-tag", Map.of(SystemActionFields.NAME, name));
  }

  private static SystemActionPayload buildRenameTag(Map<String, Object> args) {
    String tagId = reqString(args, SystemActionFields.TAG_ID);
    String name = reqString(args, SystemActionFields.NAME);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_DOCUMENT)
            .action(ManageDocToolHandler.ACTION_RENAME_TAG)
            .title("重命名知识库标签")
            .summary("将标签重命名为「" + name + "」")
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetLabel(name)
            .changes(List.of(new SystemActionChange("新标签名", null, name)))
            .build();
    return new SystemActionPayload(
        detail, tagId, Map.of(SystemActionFields.TAG_ID, tagId, SystemActionFields.NAME, name));
  }

  private static SystemActionPayload buildSetTags(
      KnowledgeApi knowledge, String ownerId, Map<String, Object> args) {
    String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
    List<String> tagIds = optStringList(args, SystemActionFields.TAG_IDS);
    if (tagIds == null) {
      throw new IllegalArgumentException("set_tags 必须提供 tagIds 数组（可为空数组以清空标签）");
    }
    DocumentSnapshot doc = knowledge.readSnapshot(ownerId, documentId);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_DOCUMENT)
            .action(ManageDocToolHandler.ACTION_SET_TAGS)
            .title("设置文档标签")
            .summary("更新文档「" + doc.title() + "」的标签列表（共 " + tagIds.size() + " 个）")
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetRef(new DocumentRef(doc.id(), doc.revision()))
            .targetLabel(doc.title())
            .changes(
                List.of(
                    new SystemActionChange(
                        "目标标签 ID",
                        null,
                        tagIds.isEmpty()
                            ? SystemActionFields.LABEL_CLEARED
                            : String.join(", ", tagIds))))
            .build();
    return new SystemActionPayload(
        detail,
        documentId,
        Map.of(SystemActionFields.DOCUMENT_ID, documentId, SystemActionFields.TAG_IDS, tagIds));
  }

  private static SystemActionPayload buildCheckpoint(
      KnowledgeApi knowledge, String ownerId, Map<String, Object> args) {
    String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
    DocumentSnapshot doc = knowledge.readSnapshot(ownerId, documentId);
    Long requestedBase = optLong(args, SystemActionFields.BASE_REVISION);
    long baseRevision = requestedBase == null ? doc.revision() : requestedBase;
    String summary = optString(args, SystemActionFields.SUMMARY);
    Map<String, Object> params = new LinkedHashMap<>();
    params.put(SystemActionFields.DOCUMENT_ID, documentId);
    params.put(SystemActionFields.BASE_REVISION, baseRevision);
    putIfNonNull(params, SystemActionFields.SUMMARY, summary);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_DOCUMENT)
            .action(ManageDocToolHandler.ACTION_CHECKPOINT)
            .title("创建文档版本里程碑")
            .summary("为文档「" + doc.title() + "」（修订 r" + baseRevision + "）创建版本里程碑")
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetRef(new DocumentRef(doc.id(), doc.revision()))
            .targetLabel(doc.title())
            .changes(
                List.of(new SystemActionChange("里程碑说明", null, summary == null ? "（无说明）" : summary)))
            .build();
    return new SystemActionPayload(detail, documentId, params);
  }

  private static SystemActionPayload buildRestoreVersion(
      KnowledgeApi knowledge, String ownerId, Map<String, Object> args) {
    String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
    Long revision = optLong(args, SystemActionFields.REVISION);
    if (revision == null || revision < 1) {
      throw new IllegalArgumentException("restore_version 必须提供 >= 1 的 revision");
    }
    DocumentSnapshot doc = knowledge.readSnapshot(ownerId, documentId);
    Long requestedBase = optLong(args, SystemActionFields.BASE_REVISION);
    long baseRevision = requestedBase == null ? doc.revision() : requestedBase;
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_DOCUMENT)
            .action(ManageDocToolHandler.ACTION_RESTORE_VERSION)
            .title("恢复文档历史版本")
            .summary("将文档「" + doc.title() + "」从 r" + baseRevision + " 恢复到历史修订 r" + revision)
            .riskLevel(SystemActionDetail.RISK_MEDIUM)
            .requiresExplicitApproval(false)
            .targetRef(new DocumentRef(doc.id(), doc.revision()))
            .targetLabel(doc.title())
            .changes(
                List.of(new SystemActionChange("修订版本", "r" + baseRevision, "恢复至 r" + revision)))
            .build();
    return new SystemActionPayload(
        detail,
        documentId,
        Map.of(
            SystemActionFields.DOCUMENT_ID,
            documentId,
            SystemActionFields.REVISION,
            revision,
            SystemActionFields.BASE_REVISION,
            baseRevision));
  }

  private static SystemActionPayload buildFavorite(
      KnowledgeApi knowledge, String ownerId, Map<String, Object> args) {
    String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
    Boolean favorite = optBool(args, SystemActionFields.FAVORITE);
    if (favorite == null) {
      throw new IllegalArgumentException("favorite 必须提供布尔值 favorite");
    }
    DocumentSnapshot doc = knowledge.readSnapshot(ownerId, documentId);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_DOCUMENT)
            .action(ManageDocToolHandler.ACTION_FAVORITE)
            .title(favorite ? "收藏文档" : "取消收藏文档")
            .summary((favorite ? "将文档加入收藏：" : "取消收藏文档：") + doc.title())
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetRef(new DocumentRef(doc.id(), doc.revision()))
            .targetLabel(doc.title())
            .changes(List.of(new SystemActionChange("收藏状态", null, favorite ? "已收藏" : "未收藏")))
            .build();
    return new SystemActionPayload(
        detail,
        documentId,
        Map.of(SystemActionFields.DOCUMENT_ID, documentId, SystemActionFields.FAVORITE, favorite));
  }

  private static SystemActionPayload buildTrash(
      KnowledgeApi knowledge, String ownerId, Map<String, Object> args) {
    String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
    DocumentSnapshot doc = knowledge.readSnapshot(ownerId, documentId);
    Long requestedBase = optLong(args, SystemActionFields.BASE_REVISION);
    long baseRevision = requestedBase == null ? doc.revision() : requestedBase;
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_DOCUMENT)
            .action(ManageDocToolHandler.ACTION_TRASH)
            .title("移入文档回收站")
            .summary("将文档「" + doc.title() + "」移入回收站（可恢复）")
            .riskLevel(SystemActionDetail.RISK_MEDIUM)
            .requiresExplicitApproval(false)
            .targetRef(new DocumentRef(doc.id(), doc.revision()))
            .targetLabel(doc.title())
            .changes(List.of(new SystemActionChange("文档位置", "活跃知识库", "回收站")))
            .build();
    return new SystemActionPayload(
        detail,
        documentId,
        Map.of(
            SystemActionFields.DOCUMENT_ID,
            documentId,
            SystemActionFields.BASE_REVISION,
            baseRevision));
  }

  private static SystemActionPayload buildRestore(Map<String, Object> args) {
    String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
    Long baseRevision = optLong(args, SystemActionFields.BASE_REVISION);
    if (baseRevision == null || baseRevision < 1) {
      throw new IllegalArgumentException("restore 必须提供回收站文档当前的 baseRevision（可先调用 trash_list 查询）");
    }
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_DOCUMENT)
            .action(ManageDocToolHandler.ACTION_RESTORE)
            .title("恢复回收站文档")
            .summary("从回收站恢复文档 " + documentId)
            .riskLevel(SystemActionDetail.RISK_LOW)
            .requiresExplicitApproval(false)
            .targetLabel(documentId)
            .changes(List.of(new SystemActionChange("文档位置", "回收站", "活跃知识库")))
            .build();
    return new SystemActionPayload(
        detail,
        documentId,
        Map.of(
            SystemActionFields.DOCUMENT_ID,
            documentId,
            SystemActionFields.BASE_REVISION,
            baseRevision));
  }

  private static SystemActionPayload buildAsset(
      KnowledgeApi knowledge, String ownerId, Map<String, Object> args, boolean attach) {
    String documentId = reqString(args, SystemActionFields.DOCUMENT_ID);
    String assetId = reqString(args, SystemActionFields.ASSET_ID);
    DocumentSnapshot doc = knowledge.readSnapshot(ownerId, documentId);
    SystemActionDetail detail =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_DOCUMENT)
            .action(
                attach
                    ? ManageDocToolHandler.ACTION_ATTACH_ASSET
                    : ManageDocToolHandler.ACTION_DETACH_ASSET)
            .title(attach ? "关联文档附件" : "解除文档附件关联")
            .summary((attach ? "为文档关联附件：" : "解除文档附件关联：") + doc.title())
            .riskLevel(attach ? SystemActionDetail.RISK_LOW : SystemActionDetail.RISK_MEDIUM)
            .requiresExplicitApproval(false)
            .targetRef(new DocumentRef(doc.id(), doc.revision()))
            .targetLabel(doc.title())
            .changes(
                List.of(
                    attach
                        ? new SystemActionChange("附件 ID", null, assetId)
                        : new SystemActionChange("附件 ID", assetId, "（解除关联）")))
            .build();
    return new SystemActionPayload(
        detail,
        documentId,
        Map.of(SystemActionFields.DOCUMENT_ID, documentId, SystemActionFields.ASSET_ID, assetId));
  }
}
