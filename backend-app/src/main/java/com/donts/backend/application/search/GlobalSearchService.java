package com.donts.backend.application.search;

import com.donts.backend.application.search.dto.SearchItem;
import com.donts.backend.application.search.dto.SearchPage;
import com.donts.backend.application.search.dto.SearchQuery;
import com.donts.backend.capture.api.CaptureSearchApi;
import com.donts.backend.common.dto.SearchAfter;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.*;
import lombok.Getter;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class GlobalSearchService {
  /**
   * 模块内与跨模块合并必须保持相同顺序，最后以真实类型打破同UUID平局。
   */
  private static final Comparator<SearchItem> ORDER =
      Comparator.comparingInt(SearchItem::score)
          .reversed()
          .thenComparing(SearchItem::updatedAt, Comparator.reverseOrder())
          .thenComparing(SearchItem::stableId)
          .thenComparing(SearchItem::type);

  /**
   * 通过知识模块公开查询边界读取文档，避免跨模块SQL或领域仓储耦合。
   */
  private final KnowledgeSearchApi documents;

  /**
   * 收集箱独立执行归属、回收状态与匹配投影。
   */
  private final CaptureSearchApi captures;

  public SearchPage search(String ownerId, SearchQuery input) {
    String q = input.q();
    String scope = input.scope();
    String tag = input.tag();
    String rootDocumentId = input.rootDocumentId();
    Instant updatedAfter = input.updatedAfter();
    int limit = input.limit();
    String cursor = input.cursor();
    Scope selectedScope = Scope.fromCode(scope);
    Filter filter =
        validatedFilter(ownerId, q, selectedScope, tag, rootDocumentId, updatedAfter, limit);
    String query = filter.q();
    String selectedTag = filter.tag();
    String hash = fingerprint(filter);
    SearchAfter after = decode(cursor, hash);

    // 每个模块最多limit+1，合并后才截页；带文档专属筛选时收集项不属于该范围。
    List<SearchItem> merged = new ArrayList<>();
    if (selectedScope != Scope.CAPTURES) {
      KnowledgeSearchApi.Query documentQuery =
          KnowledgeSearchApi.Query.builder()
              .q(query)
              .tag(selectedTag)
              .rootDocumentId(rootDocumentId)
              .updatedAfter(updatedAfter)
              .after(after)
              .limit(limit + 1)
              .build();
      List<KnowledgeSearchApi.SearchHit> found = documents.search(ownerId, documentQuery);
      for (KnowledgeSearchApi.SearchHit hit : found) {
        SearchItem item =
            SearchItem.builder()
                .type("document")
                .documentId(hit.documentId())
                .captureId(null)
                .kind(null)
                .title(hit.title())
                .snippet(hit.snippet())
                .sourceUrl(null)
                .sourceBlockId(hit.sourceBlockId())
                .matchedBy(hit.matchedBy())
                .score(hit.score())
                .updatedAt(hit.updatedAt())
                .build();
        merged.add(item);
      }
    }
    if (selectedScope != Scope.DOCUMENTS && selectedTag == null && rootDocumentId == null) {
      List<CaptureSearchApi.SearchHit> captureMatches =
          captures.search(ownerId, query, updatedAfter, after, limit + 1);
      for (CaptureSearchApi.SearchHit hit : captureMatches) {
        SearchItem item =
            SearchItem.builder()
                .type("capture")
                .documentId(null)
                .captureId(hit.captureId())
                .kind(hit.kind())
                .title(hit.title())
                .snippet(hit.snippet())
                .sourceUrl(hit.sourceUrl())
                .sourceBlockId(null)
                .matchedBy(hit.matchedBy())
                .score(hit.score())
                .updatedAt(hit.updatedAt())
                .build();
        merged.add(item);
      }
    }
    merged.sort(ORDER);
    boolean more = merged.size() > limit;
    List<SearchItem> page = List.copyOf(merged.subList(0, Math.min(limit, merged.size())));
    String next = null;
    if (more) {
      SearchItem last = page.getLast();
      SearchAfter boundary =
          new SearchAfter(last.score(), last.updatedAt(), last.stableId(), last.type());
      Base64.Encoder encoder = Base64.getUrlEncoder().withoutPadding();
      Cursor nextPage = new Cursor(hash, boundary);
      String cursorJson = JsonUtils.toCanonicalJson(nextPage);
      byte[] cursorBytes = cursorJson.getBytes(StandardCharsets.UTF_8);
      next = encoder.encodeToString(cursorBytes);
    }
    return new SearchPage(page, next);
  }

  /**
   * 一次形成实际查询范围，游标指纹和两个业务查询复用同一归一化结果。
   */
  private Filter validatedFilter(
      String ownerId,
      String q,
      Scope scope,
      String tag,
      String rootDocumentId,
      Instant updatedAfter,
      int limit) {
    if (q == null || limit < 1 || limit > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String query = q.strip();
    if (query.isEmpty()
        || query.codePointCount(0, query.length()) > 200
        || query.codePoints().anyMatch(Character::isISOControl)
        || !StandardCharsets.UTF_8.newEncoder().canEncode(query)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String selectedTag = tag == null ? null : tag.strip();
    if (selectedTag != null
        && (selectedTag.isEmpty()
            || selectedTag.codePointCount(0, selectedTag.length()) > 50
            || selectedTag.codePoints().anyMatch(Character::isISOControl)
            || !StandardCharsets.UTF_8.newEncoder().canEncode(selectedTag))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (scope == Scope.CAPTURES && (selectedTag != null || rootDocumentId != null)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return new Filter(ownerId, query, scope.getCode(), selectedTag, rootDocumentId, updatedAfter);
  }

  private SearchAfter decode(String value, String expectedHash) {
    if (value == null) {
      return null;
    }
    try {
      if (value.isEmpty() || value.length() > 1024) {
        throw new IllegalArgumentException("Invalid cursor size");
      }
      byte[] cursorBytes = Base64.getUrlDecoder().decode(value);
      String cursorJson = new String(cursorBytes, StandardCharsets.UTF_8);
      Cursor cursor = JsonUtils.fromJson(cursorJson, Cursor.class);
      SearchAfter after = cursor.after();
      if (!expectedHash.equals(cursor.filterHash())
          || after == null
          || after.updatedAt() == null
          || after.score() < 1
          || after.score() > 3
          || after.id() == null
          || after.id().length() != 36
          || !UUID.fromString(after.id()).toString().equalsIgnoreCase(after.id())
          || !Set.of("document", "capture").contains(after.type())) {
        throw new IllegalArgumentException("Invalid search cursor");
      }
      return after;
    } catch (RuntimeException _) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private String fingerprint(Filter filter) {
    try {
      HexFormat hex = HexFormat.of();
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      String filterJson = JsonUtils.toCanonicalJson(filter);
      byte[] filterBytes = filterJson.getBytes(StandardCharsets.UTF_8);
      byte[] fingerprint = digest.digest(filterBytes);
      return hex.formatHex(fingerprint);
    } catch (NoSuchAlgorithmException unavailable) {
      throw new IllegalStateException("JDK SHA-256 unavailable", unavailable);
    }
  }

  /**
   * 搜索资源范围；仅在服务入口解析协议编码，内部使用明确类型。
   */
  @Getter
  @RequiredArgsConstructor
  private enum Scope {
    /**
     * 只检索知识文档。
     */
    DOCUMENTS("documents", "文档"),
    /**
     * 只检索收集材料。
     */
    CAPTURES("captures", "收集"),
    /**
     * 合并所有支持的资源。
     */
    ALL("all", "全部");

    /**
     * 请求与指纹中使用的稳定编码。
     */
    private final String code;

    /**
     * 资源范围的中文含义。
     */
    private final String desc;

    static Scope fromCode(String code) {
      for (Scope scope : values()) {
        if (scope.code.equals(code)) {
          return scope;
        }
      }
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /**
   * 游标固定到可信账号与实际筛选，不能拿另一查询或账号的游标绕过范围。
   *
   * @param ownerId        可信账号
   * @param q              归一化查询
   * @param scope          明确的资源范围
   * @param tag            完整标签名
   * @param rootDocumentId 子树根
   * @param updatedAfter   更新时间下界
   */
  private record Filter(
      String ownerId,
      String q,
      String scope,
      String tag,
      String rootDocumentId,
      Instant updatedAfter) {}

  /**
   * 对外仅编码为不透明Base64URL字符串，JSON内部不保存令牌或原文。
   *
   * @param filterHash 账号和筛选摘要
   * @param after      稳定排序位置
   */
  private record Cursor(String filterHash, SearchAfter after) {}
}
