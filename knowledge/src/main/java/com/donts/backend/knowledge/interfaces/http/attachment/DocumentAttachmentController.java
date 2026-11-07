package com.donts.backend.knowledge.interfaces.http.attachment;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.attachment.DocumentAttachmentService;
import com.donts.backend.knowledge.interfaces.http.attachment.dto.BindAttachmentRequest;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/documents/{id}/attachments")
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
public class DocumentAttachmentController {
  /**
   * 文档附件关联与活动状态校验用例。
   */
  private final DocumentAttachmentService attachments;

  /**
   * 从服务端会话读取的可信归属，不允许 HTTP 参数指定账号。
   */
  private final CurrentActor actor;

  @PostMapping
  public ApiResponse<AssetView> bind(
      @PathVariable String id, @RequestBody BindAttachmentRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(attachments.bind(ownerId, id, request.assetId()));
  }

  @GetMapping
  public ApiResponse<List<AssetView>> list(@PathVariable String id) {
    return ApiResponse.success(attachments.list(actor.requireUserId(), id));
  }

  @DeleteMapping("/{assetId}")
  public ApiResponse<Void> unbind(@PathVariable String id, @PathVariable String assetId) {
    attachments.unbind(actor.requireUserId(), id, assetId);
    return ApiResponse.success(null);
  }
}
