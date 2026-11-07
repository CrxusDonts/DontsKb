package com.donts.backend.knowledge.application.contentread.cursor;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.document.model.Document;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Objects;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * 正文分页游标的完整编码边界，负责默认参数、规范编码及文档和修订绑定。
 */
@Component
public class ContentReadCursorCodec {
  /**
   * 首次读取的默认UTF-16单元预算。
   */
  private static final int DEFAULT_LIMIT = 12_000;

  /**
   * Base64URL令牌编码前的字节预算，限制解码与JSON解析开销。
   */
  private static final int MAX_CURSOR_BYTES = 2048;

  /**
   * 纯文本视图的稳定编码，同时作为首次读取的默认值。
   */
  private static final String TEXT_VIEW = "text";

  /**
   * 公开视图的稳定编码，仅在本协议边界校验。
   */
  private static final Set<String> VIEWS = Set.of(TEXT_VIEW, "markdown", "outline");

  public ContentReadCursor resolve(
      Document document, String view, String blockId, Integer limit, String token) {
    if (token == null) {
      // 首次读取应用默认值；续读的缺省参数由已有游标恢复。
      String effectiveView = view == null ? TEXT_VIEW : view;
      int effectiveLimit = limit == null ? DEFAULT_LIMIT : limit;
      if (!VIEWS.contains(effectiveView) || effectiveLimit < 256 || effectiveLimit > 64_000) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      return new ContentReadCursor(
          1, document.id(), document.revision(), effectiveView, blockId, effectiveLimit, 0);
    }

    ContentReadCursor continuation = decodeCursor(token);
    // 显式参数必须与首次读取一致；绑定合法后才区分旧修订冲突。
    if (!document.id().equals(continuation.documentId())
        || (view != null && !view.equals(continuation.view()))
        || (blockId != null && !blockId.equals(continuation.blockId()))
        || (limit != null && limit.intValue() != continuation.limit())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (document.revision() != continuation.revision()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    return continuation;
  }

  public String encode(ContentReadCursor cursor) {
    byte[] bytes = JsonUtils.toJson(cursor).getBytes(StandardCharsets.UTF_8);
    if (bytes.length > MAX_CURSOR_BYTES) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
  }

  private static ContentReadCursor decodeCursor(String token) {
    // 在分配解码缓冲区前限制编码长度，并拒绝多种等价或非UTF-8编码。
    if (token.isEmpty()
        || token.length() > (MAX_CURSOR_BYTES * 4 + 2) / 3
        || !token.matches("[A-Za-z0-9_-]+")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try {
      byte[] bytes = Base64.getUrlDecoder().decode(token);
      if (bytes.length > MAX_CURSOR_BYTES
          || !Base64.getUrlEncoder().withoutPadding().encodeToString(bytes).equals(token)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      String json =
          StandardCharsets.UTF_8
              .newDecoder()
              .onMalformedInput(CodingErrorAction.REPORT)
              .onUnmappableCharacter(CodingErrorAction.REPORT)
              .decode(ByteBuffer.wrap(bytes))
              .toString();
      ContentReadCursor cursor = JsonUtils.fromJson(json, ContentReadCursor.class);
      if (cursor == null
          || cursor.version() != 1
          || cursor.documentId() == null
          || cursor.revision() < 1
          || !VIEWS.contains(Objects.toString(cursor.view(), ""))
          || cursor.limit() < 256
          || cursor.limit() > 64_000
          || cursor.offset() <= 0
          || (cursor.blockId() != null && !cursor.blockId().matches("[A-Za-z0-9_-]{1,64}"))) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      return cursor;
    } catch (RuntimeException | CharacterCodingException failure) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
