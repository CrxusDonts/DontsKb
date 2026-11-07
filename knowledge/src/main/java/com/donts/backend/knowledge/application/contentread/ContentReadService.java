package com.donts.backend.knowledge.application.contentread;

import com.donts.backend.knowledge.application.contentread.cursor.ContentReadCursor;
import com.donts.backend.knowledge.application.contentread.cursor.ContentReadCursorCodec;
import com.donts.backend.knowledge.application.contentread.dto.ContentBlockResult;
import com.donts.backend.knowledge.application.contentread.dto.ContentReadResult;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.domain.document.model.Document;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/**
 * 先验证活动文档归属，再将同一可信修订交给游标校验与内容投影。
 */
@Service
@RequiredArgsConstructor
public class ContentReadService {
  /**
   * 活动文档及可信归属的既有应用用例。
   */
  private final DocumentService documents;

  /**
   * 有界分页令牌及显式请求参数的统一校验和修订绑定。
   */
  private final ContentReadCursorCodec cursors;

  /**
   * 已授权文档快照上的树定位、投影和有界分页。
   */
  private final ContentReadProjector projector;

  public ContentReadResult read(
      String ownerId,
      String documentId,
      String view,
      String blockId,
      Integer limit,
      String cursor) {
    // 即使游标或参数有误，也必须先验证当前文档归属与活动状态。
    Document document = documents.get(ownerId, documentId);
    ContentReadCursor request = cursors.resolve(document, view, blockId, limit, cursor);
    return projector.read(documentId, document, request);
  }

  public ContentBlockResult block(String ownerId, String documentId, String blockId) {
    // 每次精确读取重新验证当前归属，不能凭已有块身份授权。
    Document document = documents.get(ownerId, documentId);
    return projector.block(documentId, document, blockId);
  }
}
