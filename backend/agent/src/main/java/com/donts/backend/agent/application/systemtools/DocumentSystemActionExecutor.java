package com.donts.backend.agent.application.systemtools;

import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optBool;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optInt;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optLong;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optString;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optStringList;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.reqString;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.SystemActionDetail;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.application.approval.port.SystemActionExecutor;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeManageApi;
import com.donts.backend.knowledge.api.dto.AttachmentView;
import com.donts.backend.knowledge.api.dto.DocumentMutationResult;
import com.donts.backend.knowledge.api.dto.FavoriteStateView;
import com.donts.backend.knowledge.api.dto.TagView;
import com.donts.backend.knowledge.api.dto.TreeNodeView;
import com.donts.backend.knowledge.api.dto.VersionEntryView;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 知识文档领域的 {@code system_action} 提案执行器（仅执行冻结的可逆管理写操作）。 */
@Component
@RequiredArgsConstructor
public class DocumentSystemActionExecutor implements SystemActionExecutor {
  /** 知识库跨模块管理公开接口。 */
  private final KnowledgeManageApi knowledgeManage;

  @Override
  public String domain() {
    return SystemActionDetail.DOMAIN_DOCUMENT;
  }

  @Override
  public OperationReceipt execute(String ownerId, String proposalId, SystemActionPayload payload) {
    String action = payload.detail().action();
    Map<String, Object> params = payload.parameters();
    return switch (action) {
      case ManageDocToolHandler.ACTION_MOVE -> {
        String documentId = reqString(params, SystemActionFields.DOCUMENT_ID);
        Integer rawPosition = optInt(params, SystemActionFields.POSITION);
        int position = rawPosition == null ? 0 : rawPosition;
        List<TreeNodeView> tree =
            knowledgeManage.move(
                ownerId, documentId, optString(params, SystemActionFields.PARENT_ID), position);
        yield SystemActionToolSupport.receipt(documentId, proposalId, 1L, tree);
      }
      case ManageDocToolHandler.ACTION_CREATE_TAG -> {
        TagView created =
            knowledgeManage.createTag(ownerId, reqString(params, SystemActionFields.NAME));
        yield SystemActionToolSupport.receipt(created.id(), proposalId, 1L, created);
      }
      case ManageDocToolHandler.ACTION_RENAME_TAG -> {
        TagView renamed =
            knowledgeManage.renameTag(
                ownerId,
                reqString(params, SystemActionFields.TAG_ID),
                reqString(params, SystemActionFields.NAME));
        yield SystemActionToolSupport.receipt(renamed.id(), proposalId, 1L, renamed);
      }
      case ManageDocToolHandler.ACTION_SET_TAGS -> {
        String documentId = reqString(params, SystemActionFields.DOCUMENT_ID);
        List<String> tagIds = optStringList(params, SystemActionFields.TAG_IDS);
        List<TagView> updated =
            knowledgeManage.setDocumentTags(
                ownerId, documentId, tagIds == null ? List.of() : tagIds);
        yield SystemActionToolSupport.receipt(documentId, proposalId, 1L, updated);
      }
      case ManageDocToolHandler.ACTION_CHECKPOINT -> {
        String documentId = reqString(params, SystemActionFields.DOCUMENT_ID);
        Long baseRevision = optLong(params, SystemActionFields.BASE_REVISION);
        if (baseRevision == null) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        VersionEntryView entry =
            knowledgeManage.createCheckpoint(
                ownerId, documentId, baseRevision, optString(params, SystemActionFields.SUMMARY));
        yield SystemActionToolSupport.receipt(documentId, proposalId, entry.revision(), entry);
      }
      case ManageDocToolHandler.ACTION_RESTORE_VERSION -> {
        String documentId = reqString(params, SystemActionFields.DOCUMENT_ID);
        Long revision = optLong(params, SystemActionFields.REVISION);
        Long baseRevision = optLong(params, SystemActionFields.BASE_REVISION);
        if (revision == null || baseRevision == null) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        DocumentMutationResult result =
            knowledgeManage.restoreVersion(ownerId, documentId, revision, baseRevision);
        yield SystemActionToolSupport.receipt(result.id(), proposalId, result.revision(), result);
      }
      case ManageDocToolHandler.ACTION_FAVORITE -> {
        String documentId = reqString(params, SystemActionFields.DOCUMENT_ID);
        boolean favorite = Boolean.TRUE.equals(optBool(params, SystemActionFields.FAVORITE));
        FavoriteStateView result = knowledgeManage.setFavorite(ownerId, documentId, favorite);
        yield SystemActionToolSupport.receipt(documentId, proposalId, 1L, result);
      }
      case ManageDocToolHandler.ACTION_TRASH -> {
        String documentId = reqString(params, SystemActionFields.DOCUMENT_ID);
        Long baseRevision = optLong(params, SystemActionFields.BASE_REVISION);
        if (baseRevision == null) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        DocumentMutationResult result =
            knowledgeManage.trashDocument(ownerId, documentId, baseRevision);
        yield SystemActionToolSupport.receipt(result.id(), proposalId, result.revision(), result);
      }
      case ManageDocToolHandler.ACTION_RESTORE -> {
        String documentId = reqString(params, SystemActionFields.DOCUMENT_ID);
        Long baseRevision = optLong(params, SystemActionFields.BASE_REVISION);
        if (baseRevision == null) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        DocumentMutationResult result =
            knowledgeManage.restoreDocument(ownerId, documentId, baseRevision);
        yield SystemActionToolSupport.receipt(result.id(), proposalId, result.revision(), result);
      }
      case ManageDocToolHandler.ACTION_ATTACH_ASSET -> {
        String documentId = reqString(params, SystemActionFields.DOCUMENT_ID);
        AttachmentView attached =
            knowledgeManage.attachAsset(
                ownerId, documentId, reqString(params, SystemActionFields.ASSET_ID));
        yield SystemActionToolSupport.receipt(documentId, proposalId, 1L, attached);
      }
      case ManageDocToolHandler.ACTION_DETACH_ASSET -> {
        String documentId = reqString(params, SystemActionFields.DOCUMENT_ID);
        String assetId = reqString(params, SystemActionFields.ASSET_ID);
        knowledgeManage.detachAsset(ownerId, documentId, assetId);
        yield SystemActionToolSupport.receipt(
            documentId,
            proposalId,
            1L,
            Map.of(SystemActionFields.DOCUMENT_ID, documentId, "detachedAssetId", assetId));
      }
      default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
    };
  }
}
