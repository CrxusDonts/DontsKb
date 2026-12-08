package com.donts.backend.agent.application.systemtools;

import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optBool;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optInstant;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optLong;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optString;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optStringList;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.reqString;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.SystemActionDetail;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.application.approval.port.SystemActionExecutor;
import com.donts.backend.blog.api.BlogManageApi;
import com.donts.backend.blog.api.BlogManageApi.BlogTagView;
import com.donts.backend.blog.api.BlogManageApi.CreateShareCommand;
import com.donts.backend.blog.api.BlogManageApi.PostSummary;
import com.donts.backend.blog.api.BlogManageApi.PublishCommand;
import com.donts.backend.blog.api.BlogManageApi.PublishResult;
import com.donts.backend.blog.api.BlogManageApi.ShareSummary;
import com.donts.backend.blog.api.BlogManageApi.UnpublishCommand;
import com.donts.backend.blog.api.BlogManageApi.UpdateMetaCommand;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 博客领域的 {@code system_action} 提案执行器。 */
@Component
@RequiredArgsConstructor
public class BlogSystemActionExecutor implements SystemActionExecutor {
  /** 博客跨模块管理公开接口。 */
  private final BlogManageApi blog;

  @Override
  public String domain() {
    return SystemActionDetail.DOMAIN_BLOG;
  }

  @Override
  public OperationReceipt execute(String ownerId, String proposalId, SystemActionPayload payload) {
    String action = payload.detail().action();
    Map<String, Object> params = payload.parameters();
    return switch (action) {
      case ManageBlogToolHandler.ACTION_PUBLISH -> {
        PublishCommand command =
            PublishCommand.builder()
                .documentId(reqString(params, SystemActionFields.DOCUMENT_ID))
                .title(optString(params, SystemActionFields.TITLE))
                .slug(optString(params, SystemActionFields.SLUG))
                .summary(optString(params, SystemActionFields.SUMMARY))
                .tags(toTagViews(optStringList(params, SystemActionFields.TAGS)))
                .pinned(optBool(params, SystemActionFields.PINNED))
                .coverAssetId(optString(params, SystemActionFields.COVER_ASSET_ID))
                .clearCover(Boolean.TRUE.equals(optBool(params, SystemActionFields.CLEAR_COVER)))
                .downloadAssetIds(optStringList(params, SystemActionFields.DOWNLOAD_ASSET_IDS))
                .baseRevision(optLong(params, SystemActionFields.BASE_REVISION))
                .operationId(proposalId)
                .build();
        PublishResult result = blog.publish(ownerId, command);
        yield SystemActionToolSupport.receipt(
            result.documentId(), proposalId, result.revision(), result);
      }
      case ManageBlogToolHandler.ACTION_UNPUBLISH -> {
        UnpublishCommand command =
            new UnpublishCommand(
                optString(params, SystemActionFields.DOCUMENT_ID),
                optString(params, SystemActionFields.POST_ID),
                optLong(params, SystemActionFields.BASE_REVISION),
                proposalId);
        PublishResult result = blog.unpublish(ownerId, command);
        yield SystemActionToolSupport.receipt(
            result.documentId(), proposalId, result.revision(), result);
      }
      case ManageBlogToolHandler.ACTION_UPDATE_META -> {
        UpdateMetaCommand command =
            UpdateMetaCommand.builder()
                .documentId(reqString(params, SystemActionFields.DOCUMENT_ID))
                .title(optString(params, SystemActionFields.TITLE))
                .slug(optString(params, SystemActionFields.SLUG))
                .summary(optString(params, SystemActionFields.SUMMARY))
                .tags(toTagViews(optStringList(params, SystemActionFields.TAGS)))
                .pinned(optBool(params, SystemActionFields.PINNED))
                .coverAssetId(optString(params, SystemActionFields.COVER_ASSET_ID))
                .clearCover(Boolean.TRUE.equals(optBool(params, SystemActionFields.CLEAR_COVER)))
                .downloadAssetIds(optStringList(params, SystemActionFields.DOWNLOAD_ASSET_IDS))
                .baseRevision(optLong(params, SystemActionFields.BASE_REVISION))
                .build();
        PostSummary updated = blog.updateMeta(ownerId, command);
        yield SystemActionToolSupport.receipt(
            updated.documentId(), proposalId, updated.revision(), updated);
      }
      case ManageBlogToolHandler.ACTION_SHARE_CREATE -> {
        CreateShareCommand command =
            new CreateShareCommand(
                reqString(params, SystemActionFields.DOCUMENT_ID),
                optInstant(params, SystemActionFields.EXPIRES_AT),
                optLong(params, SystemActionFields.BASE_REVISION));
        ShareSummary share = blog.createShare(ownerId, command);
        yield SystemActionToolSupport.receipt(
            share.documentId(), proposalId, share.revision(), share);
      }
      case ManageBlogToolHandler.ACTION_SHARE_REVOKE -> {
        String documentId = reqString(params, SystemActionFields.DOCUMENT_ID);
        blog.revokeShare(ownerId, documentId);
        yield SystemActionToolSupport.receipt(
            documentId,
            proposalId,
            1L,
            Map.of(SystemActionFields.DOCUMENT_ID, documentId, "revoked", true));
      }
      default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
    };
  }

  private static List<BlogTagView> toTagViews(List<String> tagNames) {
    if (tagNames == null) {
      return null;
    }
    return tagNames.stream().map(name -> new BlogTagView(name, null)).toList();
  }
}
