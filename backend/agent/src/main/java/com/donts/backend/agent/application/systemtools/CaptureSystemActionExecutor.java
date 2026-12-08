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
import com.donts.backend.capture.api.CaptureManageApi;
import com.donts.backend.capture.api.dto.CaptureDetail;
import com.donts.backend.capture.api.dto.CreateCaptureCommand;
import com.donts.backend.capture.api.dto.PromoteCaptureCommand;
import com.donts.backend.capture.api.dto.PromotedDocument;
import com.donts.backend.capture.api.dto.UpdateCaptureCommand;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 收集箱领域的 {@code system_action} 提案执行器（仅执行冻结的可逆写操作）。 */
@Component
@RequiredArgsConstructor
public class CaptureSystemActionExecutor implements SystemActionExecutor {
  /** 收集箱跨模块管理公开接口。 */
  private final CaptureManageApi captures;

  @Override
  public String domain() {
    return SystemActionDetail.DOMAIN_CAPTURE;
  }

  @Override
  public OperationReceipt execute(String ownerId, String proposalId, SystemActionPayload payload) {
    String action = payload.detail().action();
    Map<String, Object> params = payload.parameters();
    return switch (action) {
      case CaptureToolHandler.ACTION_CREATE -> {
        CreateCaptureCommand command =
            CreateCaptureCommand.builder()
                .clientOperationId(proposalId)
                .rawText(optString(params, SystemActionFields.RAW_TEXT))
                .sourceUrl(optString(params, SystemActionFields.SOURCE_URL))
                .title(optString(params, SystemActionFields.TITLE))
                .entry(optString(params, SystemActionFields.ENTRY))
                .tags(optStringList(params, SystemActionFields.TAGS))
                .assetIds(optStringList(params, SystemActionFields.ASSET_IDS))
                .build();
        CaptureDetail saved = captures.create(ownerId, command);
        yield SystemActionToolSupport.receipt(saved.id(), proposalId, saved.revision(), saved);
      }
      case CaptureToolHandler.ACTION_UPDATE -> {
        String captureId = reqString(params, SystemActionFields.CAPTURE_ID);
        UpdateCaptureCommand command =
            UpdateCaptureCommand.builder()
                .clearTitle(Boolean.TRUE.equals(optBool(params, SystemActionFields.CLEAR_TITLE)))
                .title(optString(params, SystemActionFields.TITLE))
                .pinned(optBool(params, SystemActionFields.PINNED))
                .archived(optBool(params, SystemActionFields.ARCHIVED))
                .baseRevision(optLong(params, SystemActionFields.BASE_REVISION))
                .build();
        CaptureDetail saved = captures.update(ownerId, captureId, command);
        yield SystemActionToolSupport.receipt(saved.id(), proposalId, saved.revision(), saved);
      }
      case CaptureToolHandler.ACTION_ADD_ENTRY -> {
        CaptureDetail saved =
            captures.addEntry(
                ownerId,
                reqString(params, SystemActionFields.CAPTURE_ID),
                reqString(params, SystemActionFields.BODY));
        yield SystemActionToolSupport.receipt(saved.id(), proposalId, saved.revision(), saved);
      }
      case CaptureToolHandler.ACTION_UPDATE_ENTRY -> {
        CaptureDetail saved =
            captures.updateEntry(
                ownerId,
                reqString(params, SystemActionFields.CAPTURE_ID),
                reqString(params, SystemActionFields.ENTRY_ID),
                reqString(params, SystemActionFields.BODY));
        yield SystemActionToolSupport.receipt(saved.id(), proposalId, saved.revision(), saved);
      }
      case CaptureToolHandler.ACTION_DELETE_ENTRY -> {
        CaptureDetail saved =
            captures.deleteEntry(
                ownerId,
                reqString(params, SystemActionFields.CAPTURE_ID),
                reqString(params, SystemActionFields.ENTRY_ID));
        yield SystemActionToolSupport.receipt(saved.id(), proposalId, saved.revision(), saved);
      }
      case CaptureToolHandler.ACTION_ADD_TAG -> {
        CaptureDetail saved =
            captures.addTag(
                ownerId,
                reqString(params, SystemActionFields.CAPTURE_ID),
                reqString(params, SystemActionFields.TAG_NAME));
        yield SystemActionToolSupport.receipt(saved.id(), proposalId, saved.revision(), saved);
      }
      case CaptureToolHandler.ACTION_REMOVE_TAG -> {
        CaptureDetail saved =
            captures.removeTag(
                ownerId,
                reqString(params, SystemActionFields.CAPTURE_ID),
                reqString(params, SystemActionFields.TAG_NAME));
        yield SystemActionToolSupport.receipt(saved.id(), proposalId, saved.revision(), saved);
      }
      case CaptureToolHandler.ACTION_TRASH -> {
        CaptureDetail saved =
            captures.trash(ownerId, reqString(params, SystemActionFields.CAPTURE_ID));
        yield SystemActionToolSupport.receipt(saved.id(), proposalId, saved.revision(), saved);
      }
      case CaptureToolHandler.ACTION_RESTORE -> {
        CaptureDetail saved =
            captures.restore(ownerId, reqString(params, SystemActionFields.CAPTURE_ID));
        yield SystemActionToolSupport.receipt(saved.id(), proposalId, saved.revision(), saved);
      }
      case CaptureToolHandler.ACTION_PROMOTE -> {
        PromoteCaptureCommand command =
            PromoteCaptureCommand.builder()
                .clientOperationId(proposalId)
                .title(optString(params, SystemActionFields.TITLE))
                .parentId(optString(params, SystemActionFields.PARENT_ID))
                .position(optInt(params, SystemActionFields.POSITION))
                .build();
        PromotedDocument promoted =
            captures.promote(ownerId, reqString(params, SystemActionFields.CAPTURE_ID), command);
        yield SystemActionToolSupport.receipt(promoted.documentId(), proposalId, 1L, promoted);
      }
      case CaptureToolHandler.ACTION_REFRESH_SNAPSHOT -> {
        CaptureDetail saved =
            captures.refreshSnapshot(ownerId, reqString(params, SystemActionFields.CAPTURE_ID));
        yield SystemActionToolSupport.receipt(saved.id(), proposalId, saved.revision(), saved);
      }
      default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
    };
  }
}
