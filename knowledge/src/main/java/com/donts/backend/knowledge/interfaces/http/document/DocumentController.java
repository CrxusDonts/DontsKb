package com.donts.backend.knowledge.interfaces.http.document;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.document.CreateDocumentCommand;
import com.donts.backend.knowledge.application.document.DocumentCreationService;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.model.DocumentSummary;
import com.donts.backend.knowledge.interfaces.http.document.dto.SaveDocumentRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/documents")
@RequiredArgsConstructor
public class DocumentController {
  /**
   * 文档业务流程入口。
   */
  private final DocumentService documents;

  /**
   * 将正文、页面位置和幂等确认在同一事务创建。
   */
  private final DocumentCreationService creations;

  /**
   * 从服务端会话获取身份，不接受请求自报 ownerId。
   */
  private final CurrentActor actor;

  @PostMapping
  public ApiResponse<Document> create(
      @RequestBody CreateDocumentCommand request, HttpServletResponse response) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Document created = creations.create(ownerId, request);
    response.setStatus(HttpServletResponse.SC_CREATED);
    response.setHeader(HttpHeaders.LOCATION, "/api/v1/documents/" + created.id());
    return ApiResponse.success(created);
  }

  @GetMapping("/{id}")
  public ApiResponse<Document> get(@PathVariable String id) {
    return ApiResponse.success(documents.get(actor.requireUserId(), id));
  }

  @GetMapping
  public ApiResponse<List<DocumentSummary>> list(@RequestParam(defaultValue = "50") int limit) {
    return ApiResponse.success(documents.list(actor.requireUserId(), limit));
  }

  @PutMapping("/{id}")
  public ApiResponse<Document> save(
      @PathVariable String id, @RequestBody SaveDocumentRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null || request.baseRevision() < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(
        documents.save(ownerId, id, request.baseRevision(), request.title(), request.content()));
  }
}
