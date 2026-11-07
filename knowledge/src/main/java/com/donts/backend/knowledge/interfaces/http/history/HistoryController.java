package com.donts.backend.knowledge.interfaces.http.history;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.history.HistoryPage;
import com.donts.backend.knowledge.application.history.HistoryService;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.history.model.DocumentVersion;
import com.donts.backend.knowledge.domain.history.model.HistoryEntry;
import com.donts.backend.knowledge.interfaces.http.history.dto.CheckpointRequest;
import com.donts.backend.knowledge.interfaces.http.history.dto.RestoreVersionRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/documents/{documentId}/versions")
@RequiredArgsConstructor
public class HistoryController {
  /**
   * 历史查询与恢复业务流程。
   */
  private final HistoryService history;

  /**
   * 当前可信会话身份，不接受客户端传入文档所属账号。
   */
  private final CurrentActor actor;

  @GetMapping
  public ApiResponse<HistoryPage> list(
      @PathVariable String documentId,
      @RequestParam(defaultValue = "20") int limit,
      @RequestParam(required = false) String cursor) {
    return ApiResponse.success(history.page(actor.requireUserId(), documentId, limit, cursor));
  }

  @PostMapping
  public ApiResponse<HistoryEntry> checkpoint(
      @PathVariable String documentId,
      @RequestBody CheckpointRequest request,
      HttpServletResponse response) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    HistoryEntry marked =
        history.checkpoint(ownerId, documentId, request.baseRevision(), request.summary());
    response.setStatus(HttpServletResponse.SC_CREATED);
    response.setHeader(
        "Location", "/api/v1/documents/" + documentId + "/versions/" + marked.revision());
    return ApiResponse.success(marked);
  }

  @GetMapping("/{revision}")
  public ApiResponse<DocumentVersion> get(
      @PathVariable String documentId, @PathVariable long revision) {
    return ApiResponse.success(history.get(actor.requireUserId(), documentId, revision));
  }

  @PostMapping("/{revision}/restore")
  public ApiResponse<Document> restore(
      @PathVariable String documentId,
      @PathVariable long revision,
      @RequestBody RestoreVersionRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(
        history.restore(ownerId, documentId, revision, request.baseRevision()));
  }
}
