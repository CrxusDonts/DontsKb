package com.donts.backend.capture.application;

import com.donts.backend.capture.application.dto.CaptureCardView;
import com.donts.backend.capture.application.dto.CaptureDetailView;
import com.donts.backend.capture.application.dto.CaptureListPage;
import com.donts.backend.capture.application.dto.CaptureStatsView;
import com.donts.backend.capture.application.dto.CaptureTagListView;
import com.donts.backend.capture.application.dto.CaptureTagSummary;
import com.donts.backend.capture.domain.enrichment.model.CaptureEnrichment;
import com.donts.backend.capture.domain.enrichment.repository.CaptureEnrichmentRepository;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureEntry;
import com.donts.backend.capture.domain.model.CaptureListQuery;
import com.donts.backend.capture.domain.model.CapturePageCursor;
import com.donts.backend.capture.domain.model.CaptureStats;
import com.donts.backend.capture.domain.model.CaptureValidation;
import com.donts.backend.capture.domain.model.CaptureViewType;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.capture.domain.snapshot.model.CaptureSnapshot;
import com.donts.backend.capture.domain.snapshot.repository.CaptureSnapshotRepository;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 收集箱只读查询服务：游标分页列表、随机漫步、单卡详情、活跃标签统计与视图计数。
 */
@Service
@RequiredArgsConstructor
public class CaptureQueryService {
  /**
   * 绑定筛选条件与分页游标的摘要算法名。
   */
  private static final String SHA_256 = "SHA-256";

  /**
   * 游标编码字符串最大允许长度，防畸形长参数。
   */
  private static final int MAX_CURSOR_LENGTH = 1024;

  /**
   * 卡片主表与追记存储。
   */
  private final CaptureRepository captures;

  /**
   * 网页快照存储。
   */
  private final CaptureSnapshotRepository snapshots;

  /**
   * AI 理解存储。
   */
  private final CaptureEnrichmentRepository enrichments;

  /**
   * 卡片公开视图组装器。
   */
  private final CaptureViewAssembler assembler;

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public CaptureDetailView get(String ownerId, String captureId) {
    String id = CaptureValidation.id(captureId);
    Capture capture =
        captures
            .findOwned(ownerId, id)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    CaptureSnapshot snapshot = snapshots.findOwned(ownerId, id).orElse(null);
    CaptureEnrichment enrichment = enrichments.findOwned(ownerId, id).orElse(null);
    List<CaptureEntry> entries = captures.listEntriesByCaptureIds(ownerId, List.of(id));
    return assembler.toDetailView(capture, snapshot, enrichment, entries);
  }

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public CaptureListPage list(String ownerId, CaptureListQuery query) {
    // 1. 先计算查询条件指纹并校验游标合法性，random 视图固定返回无游标随机页。
    String filterHash = fingerprint(ownerId, query);
    CapturePageCursor cursor = decodeCursor(query.cursor(), filterHash, query.view());
    String pattern = query.q().isEmpty() ? null : containsPattern(query.q());
    int fetchLimit = query.view() == CaptureViewType.RANDOM ? query.limit() : query.limit() + 1;

    // 2. 批量查询主卡，再分别批量装配快照摘要、AI 理解与追记，避免 N+1 查询。
    List<Capture> fetched = captures.listOwned(ownerId, query, cursor, pattern, fetchLimit);
    if (fetched.isEmpty()) {
      return new CaptureListPage(List.of(), null);
    }
    boolean hasMore = query.view() != CaptureViewType.RANDOM && fetched.size() > query.limit();
    List<Capture> pageItems = hasMore ? fetched.subList(0, query.limit()) : fetched;
    List<String> captureIds = pageItems.stream().map(Capture::id).toList();

    Map<String, CaptureSnapshot> snapshotMap = new HashMap<>();
    for (CaptureSnapshot snapshot : snapshots.listOwned(ownerId, captureIds)) {
      snapshotMap.put(snapshot.captureId(), snapshot);
    }
    Map<String, CaptureEnrichment> enrichmentMap = new HashMap<>();
    for (CaptureEnrichment enrichment : enrichments.listOwned(ownerId, captureIds)) {
      enrichmentMap.put(enrichment.captureId(), enrichment);
    }
    Map<String, List<CaptureEntry>> entryMap = new HashMap<>();
    for (CaptureEntry entry : captures.listEntriesByCaptureIds(ownerId, captureIds)) {
      entryMap.computeIfAbsent(entry.captureId(), _ -> new ArrayList<>()).add(entry);
    }

    List<CaptureCardView> cards =
        pageItems.stream()
            .map(
                capture ->
                    assembler.toCardView(
                        capture,
                        snapshotMap.get(capture.id()),
                        enrichmentMap.get(capture.id()),
                        entryMap.getOrDefault(capture.id(), List.of())))
            .toList();

    String nextCursor = null;
    if (hasMore) {
      Capture last = pageItems.getLast();
      nextCursor = encodeCursor(filterHash, last);
    }
    return new CaptureListPage(cards, nextCursor);
  }

  @Transactional(readOnly = true)
  public CaptureTagListView listTags(String ownerId) {
    List<CaptureTagSummary> items =
        captures.listTagCounts(ownerId, 200).stream()
            .map(entry -> new CaptureTagSummary(entry.name(), entry.count()))
            .toList();
    return new CaptureTagListView(items);
  }

  @Transactional(readOnly = true)
  public CaptureStatsView stats(String ownerId) {
    CaptureStats stats = captures.stats(ownerId);
    return new CaptureStatsView(stats.total(), stats.pinned(), stats.archived(), stats.trashed());
  }

  private static String containsPattern(String query) {
    String escaped =
        query
            .toLowerCase(Locale.ROOT)
            .replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_");
    return "%" + escaped + "%";
  }

  private static String fingerprint(String ownerId, CaptureListQuery query) {
    QueryFingerprint filter =
        new QueryFingerprint(
            ownerId,
            query.view().getCode(),
            query.kind() == null ? null : query.kind().getCode(),
            query.tag() == null ? null : query.tag().toLowerCase(Locale.ROOT),
            query.q());
    try {
      MessageDigest digest = MessageDigest.getInstance(SHA_256);
      String json = JsonUtils.toCanonicalJson(filter);
      byte[] hashed = digest.digest(json.getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(hashed);
    } catch (NoSuchAlgorithmException unavailable) {
      throw new IllegalStateException("JDK SHA-256 unavailable", unavailable);
    }
  }

  private static CapturePageCursor decodeCursor(
      String encoded, String expectedHash, CaptureViewType view) {
    if (encoded == null) {
      return null;
    }
    if (encoded.length() > MAX_CURSOR_LENGTH) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try {
      byte[] bytes = Base64.getUrlDecoder().decode(encoded);
      String json = new String(bytes, StandardCharsets.UTF_8);
      EncodedCursor payload = JsonUtils.fromJson(json, EncodedCursor.class);
      if (payload == null
          || !expectedHash.equals(payload.filterHash())
          || payload.id() == null
          || !UUID.fromString(payload.id()).toString().equalsIgnoreCase(payload.id())) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      if (view == CaptureViewType.TRASHED) {
        if (payload.trashedAt() == null) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
      } else if (payload.createdAt() == null) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      return new CapturePageCursor(
          Boolean.TRUE.equals(payload.pinned()),
          payload.createdAt(),
          payload.trashedAt(),
          payload.id());
    } catch (RuntimeException _) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String encodeCursor(String filterHash, Capture last) {
    EncodedCursor payload =
        new EncodedCursor(filterHash, last.pinned(), last.createdAt(), last.trashedAt(), last.id());
    String json = JsonUtils.toCanonicalJson(payload);
    return Base64.getUrlEncoder()
        .withoutPadding()
        .encodeToString(json.getBytes(StandardCharsets.UTF_8));
  }

  /**
   * 列表查询条件指纹，将游标安全绑定到账号与筛选条件。
   *
   * @param ownerId 账号标识
   * @param view    视图编码
   * @param kind    分类编码
   * @param tag     归一化小写标签
   * @param q       关键字
   */
  private record QueryFingerprint(String ownerId, String view, String kind, String tag, String q) {}

  /**
   * 游标 JSON 载体。
   *
   * @param filterHash 筛选指纹
   * @param pinned     置顶状态
   * @param createdAt  创建时刻
   * @param trashedAt  回收时刻
   * @param id         卡片主键
   */
  private record EncodedCursor(
      String filterHash, Boolean pinned, Instant createdAt, Instant trashedAt, String id) {}
}
