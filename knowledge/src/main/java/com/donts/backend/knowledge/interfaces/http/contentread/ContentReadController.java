package com.donts.backend.knowledge.interfaces.http.contentread;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.contentread.ContentReadService;
import com.donts.backend.knowledge.application.contentread.dto.ContentBlockResult;
import com.donts.backend.knowledge.application.contentread.dto.ContentReadResult;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 可信会话下的有界文字和精确原生块读取入口。
 */
@RestController
@RequestMapping("/api/v1/documents/{id}")
@RequiredArgsConstructor
public class ContentReadController {
  /**
   * 归属校验、投影与修订绑定续读的用例入口。
   */
  private final ContentReadService reads;

  /**
   * 从服务端会话解析的可信账号身份。
   */
  private final CurrentActor actor;

  @GetMapping("/content")
  public ApiResponse<ContentReadResult> read(
      @PathVariable String id,
      @RequestParam(required = false) String view,
      @RequestParam(required = false) String blockId,
      @RequestParam(required = false) Integer limit,
      @RequestParam(required = false) String cursor) {
    return ApiResponse.success(reads.read(actor.requireUserId(), id, view, blockId, limit, cursor));
  }

  @GetMapping("/blocks/{blockId}")
  public ApiResponse<ContentBlockResult> block(
      @PathVariable String id, @PathVariable String blockId) {
    return ApiResponse.success(reads.block(actor.requireUserId(), id, blockId));
  }
}
