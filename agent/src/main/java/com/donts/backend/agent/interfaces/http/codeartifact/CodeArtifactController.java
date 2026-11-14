package com.donts.backend.agent.interfaces.http.codeartifact;

import com.donts.backend.agent.application.codeartifact.CodeArtifactQuery;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

/**
 * 只读取本人正式版本，源码下载沿既有私有assets鉴权接口。
 */
@RestController
@RequestMapping("/api/v1/agent/code-artifacts")
@RequiredArgsConstructor
public class CodeArtifactController {
  /**
   * 产品元数据查询。
   */
  private final CodeArtifactQuery query;

  /**
   * 当前可信身份。
   */
  private final ExecutionIdentity identity;

  @GetMapping
  public ApiResponse<CodeArtifactPage> list(
      @RequestParam(required = false) String q,
      @RequestParam(required = false) String cursor,
      @RequestParam(defaultValue = "20") int limit) {
    String owner = identity.capture().ownerId();
    return ApiResponse.success(query.list(owner, q, cursor, limit));
  }

  @GetMapping("/{id}/versions/{version}")
  public ApiResponse<CodeArtifactSummary> get(@PathVariable String id, @PathVariable int version) {
    String owner = identity.capture().ownerId();
    return ApiResponse.success(query.get(owner, id, version));
  }

  @GetMapping("/{id}/versions")
  public ApiResponse<CodeArtifactPage> versions(
      @PathVariable String id,
      @RequestParam(required = false) String cursor,
      @RequestParam(defaultValue = "20") int limit) {
    String owner = identity.capture().ownerId();
    return ApiResponse.success(query.versions(owner, id, cursor, limit));
  }
}
