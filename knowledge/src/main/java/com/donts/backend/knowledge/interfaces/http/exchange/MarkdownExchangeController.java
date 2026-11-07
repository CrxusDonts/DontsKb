package com.donts.backend.knowledge.interfaces.http.exchange;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.exchange.MarkdownExchangeService;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownDocumentExport;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.interfaces.http.exchange.dto.MarkdownPreviewRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/documents")
@RequiredArgsConstructor
public class MarkdownExchangeController {
  /**
   * 只读的预览与当前文档导出用例。
   */
  private final MarkdownExchangeService exchange;

  /**
   * 服务端可信身份，预览与导出都不能绕过认证。
   */
  private final CurrentActor actor;

  @PostMapping("/markdown/preview")
  public ApiResponse<MarkdownImportResult> preview(@RequestBody MarkdownPreviewRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(exchange.preview(ownerId, request.markdown()));
  }

  @GetMapping("/{id}/markdown")
  public ApiResponse<MarkdownDocumentExport> export(@PathVariable String id) {
    return ApiResponse.success(exchange.export(actor.requireUserId(), id));
  }
}
