package com.donts.backend.capture.application;

import com.donts.backend.capture.application.dto.CaptureRelatedView;
import com.donts.backend.capture.application.dto.DuplicateCaptureView;
import com.donts.backend.capture.application.dto.RelatedDocumentView;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.DuplicateCaptureSummary;
import com.donts.backend.capture.domain.model.OrganizationState;
import com.donts.backend.capture.domain.preview.model.CapturePreview;
import com.donts.backend.capture.domain.preview.model.WebMetadata;
import com.donts.backend.capture.domain.preview.repository.PreviewRepository;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import com.donts.backend.knowledge.api.KnowledgeSearchApi.SearchHit;
import java.net.URI;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 卡片详情的确定性相关页面推荐与同链接重复提示；仅通过公开 KnowledgeSearchApi 检索，不调用模型。
 */
@Service
@RequiredArgsConstructor
public class CaptureRelatedService {
  private static final int MAX_DUPLICATES = 5;
  private static final int MAX_QUERY_TERMS = 3;
  private static final Set<String> GENERIC_HOST_STEMS =
      Set.of(
          "mp",
          "weixin",
          "zhihu",
          "github",
          "gitlab",
          "x",
          "twitter",
          "youtube",
          "youtu",
          "bilibili",
          "medium",
          "notion",
          "google",
          "docs",
          "www",
          "m",
          "mobile",
          "blog",
          "news",
          "reddit",
          "v2ex",
          "juejin",
          "csdn",
          "jianshu",
          "xiaohongshu",
          "douban");
  private static final Pattern TOKEN_PATTERN =
      Pattern.compile("[\\p{IsHan}]{2,12}|[A-Za-z][A-Za-z0-9._+-]{2,29}");

  private final CaptureRepository captures;
  private final PreviewRepository previews;
  private final ObjectProvider<KnowledgeSearchApi> knowledgeSearch;

  @Transactional(readOnly = true)
  public CaptureRelatedView related(String ownerId, String captureId, int limit) {
    if (limit < 1 || limit > 5) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String validatedId = CaptureInput.id(captureId);
    Capture capture =
        captures
            .findOwned(ownerId, validatedId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (capture.trashedAt() != null) {
      return new CaptureRelatedView(List.of(), List.of());
    }

    boolean hasSourceUrl = capture.sourceUrl() != null && !capture.sourceUrl().isBlank();
    List<DuplicateCaptureSummary> duplicates =
        hasSourceUrl
            ? captures.listDuplicateCapturesByUrl(
                ownerId, capture.sourceUrl(), capture.id(), MAX_DUPLICATES)
            : List.of();
    KnowledgeSearchApi searchApi =
        capture.organizationState() == OrganizationState.ARCHIVED
            ? null
            : knowledgeSearch.getIfAvailable();
    boolean needSelfPreview = searchApi != null && capture.sourceUrl() != null;

    List<String> previewIds = new ArrayList<>(duplicates.size() + (needSelfPreview ? 1 : 0));
    for (DuplicateCaptureSummary item : duplicates) {
      previewIds.add(item.id());
    }
    if (needSelfPreview) {
      previewIds.add(capture.id());
    }
    Map<String, CapturePreview> previewMap = loadPreviews(ownerId, previewIds);

    List<DuplicateCaptureView> duplicateViews = buildDuplicateViews(duplicates, previewMap);
    List<RelatedDocumentView> relatedDocuments =
        searchApi == null
            ? List.of()
            : findRelatedDocuments(ownerId, capture, limit, searchApi, previewMap);
    return new CaptureRelatedView(relatedDocuments, duplicateViews);
  }

  private Map<String, CapturePreview> loadPreviews(String ownerId, List<String> captureIds) {
    if (captureIds.isEmpty()) {
      return Map.of();
    }
    Map<String, CapturePreview> previewMap = new LinkedHashMap<>();
    for (CapturePreview preview : previews.listOwned(ownerId, captureIds)) {
      previewMap.put(preview.captureId(), preview);
    }
    return previewMap;
  }

  private List<DuplicateCaptureView> buildDuplicateViews(
      List<DuplicateCaptureSummary> duplicates, Map<String, CapturePreview> previewMap) {
    if (duplicates.isEmpty()) {
      return List.of();
    }
    List<DuplicateCaptureView> result = new ArrayList<>(duplicates.size());
    for (DuplicateCaptureSummary item : duplicates) {
      CapturePreview preview = previewMap.get(item.id());
      WebMetadata metadata = preview == null ? null : preview.metadata();
      String title = duplicateDisplayTitle(item, metadata);
      result.add(
          new DuplicateCaptureView(
              item.id(), title, item.organizationState().getCode(), item.createdAt()));
    }
    return result;
  }

  private List<RelatedDocumentView> findRelatedDocuments(
      String ownerId,
      Capture capture,
      int limit,
      KnowledgeSearchApi searchApi,
      Map<String, CapturePreview> previewMap) {
    CapturePreview selfPreview = previewMap.get(capture.id());
    WebMetadata metadata = selfPreview == null ? null : selfPreview.metadata();
    List<QueryCandidate> candidates = extractCandidates(capture, metadata);
    if (candidates.isEmpty()) {
      return List.of();
    }

    Set<String> alreadyLinked = new HashSet<>(capture.documentIds());
    Map<String, CandidateMatch> scored = new LinkedHashMap<>();
    for (QueryCandidate candidate : candidates) {
      KnowledgeSearchApi.Query query =
          KnowledgeSearchApi.Query.builder().q(candidate.term()).limit(5).build();
      List<SearchHit> hits = searchApi.search(ownerId, query);
      for (SearchHit hit : hits) {
        if (alreadyLinked.contains(hit.documentId())) {
          continue;
        }
        int weighted = hit.score() + (candidate.fromTag() ? 2 : 0);
        CandidateMatch current = scored.get(hit.documentId());
        if (current == null) {
          scored.put(
              hit.documentId(),
              new CandidateMatch(
                  hit.documentId(),
                  hit.title(),
                  hit.matchedBy(),
                  formatReason(candidate, hit.matchedBy()),
                  weighted,
                  weighted,
                  hit.updatedAt()));
        } else {
          int totalScore = current.totalScore() + weighted;
          boolean replaceReason = weighted > current.bestHitScore();
          scored.put(
              hit.documentId(),
              new CandidateMatch(
                  current.documentId(),
                  current.title(),
                  replaceReason ? hit.matchedBy() : current.matchedBy(),
                  replaceReason ? formatReason(candidate, hit.matchedBy()) : current.reason(),
                  totalScore,
                  Math.max(current.bestHitScore(), weighted),
                  current.updatedAt()));
        }
      }
    }

    return scored.values().stream()
        .sorted(
            Comparator.comparingInt(CandidateMatch::totalScore)
                .reversed()
                .thenComparing(CandidateMatch::updatedAt, Comparator.reverseOrder())
                .thenComparing(CandidateMatch::documentId))
        .limit(limit)
        .map(
            match ->
                new RelatedDocumentView(
                    match.documentId(), match.title(), match.matchedBy(), match.reason()))
        .toList();
  }

  private List<QueryCandidate> extractCandidates(Capture capture, WebMetadata metadata) {
    List<QueryCandidate> candidates = new ArrayList<>(MAX_QUERY_TERMS);
    Set<String> seen = new HashSet<>();

    // 1. 优先使用卡片自身标签（最多 2 个）
    int tagCount = 0;
    for (String tag : capture.tags()) {
      if (tagCount >= 2 || candidates.size() >= MAX_QUERY_TERMS) {
        break;
      }
      if (addCandidate(candidates, seen, tag, true, "tag")) {
        tagCount++;
      }
    }

    // 2. 其次从用户标题或网页预览标题提取高信息度词元
    if (candidates.size() < MAX_QUERY_TERMS) {
      String titleSource =
          capture.userTitle() != null
              ? capture.userTitle()
              : (metadata == null ? null : metadata.title());
      for (String token : extractTokens(titleSource)) {
        if (candidates.size() >= MAX_QUERY_TERMS) {
          break;
        }
        addCandidate(candidates, seen, token, false, "title");
      }
    }

    // 3. 再次尝试非泛站点的来源主干名
    if (candidates.size() < MAX_QUERY_TERMS && capture.sourceUrl() != null) {
      String hostStem = extractHostStem(capture.sourceUrl());
      if (hostStem != null) {
        addCandidate(candidates, seen, hostStem, false, "source");
      }
    }

    // 4. 最后从原文首行非 URL 片段提取关键词
    if (candidates.size() < MAX_QUERY_TERMS && !capture.rawText().isBlank()) {
      String firstLine =
          capture
              .rawText()
              .lines()
              .map(String::strip)
              .filter(line -> !line.isEmpty() && !CaptureInput.safeSourceUrl(line))
              .findFirst()
              .orElse(null);
      for (String token : extractTokens(firstLine)) {
        if (candidates.size() >= MAX_QUERY_TERMS) {
          break;
        }
        addCandidate(candidates, seen, token, false, "text");
      }
    }

    return candidates;
  }

  private boolean addCandidate(
      List<QueryCandidate> target, Set<String> seen, String raw, boolean fromTag, String origin) {
    if (raw == null) {
      return false;
    }
    String clean = raw.strip();
    if (clean.codePointCount(0, clean.length()) < 2
        || clean.codePointCount(0, clean.length()) > 30
        || clean.codePoints().anyMatch(Character::isISOControl)) {
      return false;
    }
    String key = clean.toLowerCase(Locale.ROOT);
    if (!seen.add(key)) {
      return false;
    }
    target.add(new QueryCandidate(clean, fromTag, origin));
    return true;
  }

  private List<String> extractTokens(String text) {
    if (text == null || text.isBlank()) {
      return List.of();
    }
    List<String> tokens = new ArrayList<>();
    Matcher matcher = TOKEN_PATTERN.matcher(text);
    while (matcher.find() && tokens.size() < 4) {
      String token = matcher.group().strip();
      if (token.length() >= 2) {
        tokens.add(token);
      }
    }
    return tokens;
  }

  private String extractHostStem(String sourceUrl) {
    try {
      String host = URI.create(sourceUrl).getHost();
      if (host == null || host.isBlank()) {
        return null;
      }
      String normalized = host.toLowerCase(Locale.ROOT);
      if (normalized.startsWith("www.")) {
        normalized = normalized.substring(4);
      }
      String[] parts = normalized.split("\\.");
      if (parts.length < 2) {
        return null;
      }
      String stem = parts[0];
      if (stem.length() < 3 || GENERIC_HOST_STEMS.contains(stem)) {
        return null;
      }
      return stem;
    } catch (IllegalArgumentException _) {
      return null;
    }
  }

  private String formatReason(QueryCandidate candidate, String matchedBy) {
    if (candidate.fromTag()) {
      return "匹配标签 #" + candidate.term();
    }
    String label =
        switch (matchedBy) {
          case "title" -> "匹配页面标题";
          case "tag" -> "匹配页面标签";
          default -> "匹配关键词";
        };
    return "%s「%s」".formatted(label, candidate.term());
  }

  private String duplicateDisplayTitle(DuplicateCaptureSummary item, WebMetadata parsed) {
    String title = item.userTitle();
    if (title == null && item.kind() == CaptureKind.LINK && parsed != null) {
      title = parsed.title();
    }
    if (title == null) {
      if (item.kind() == CaptureKind.LINK && item.sourceUrl() != null) {
        URI url = URI.create(item.sourceUrl());
        title = url.getScheme() + "://" + url.getRawAuthority() + url.getRawPath();
      } else {
        title =
            item.rawText()
                .lines()
                .map(String::strip)
                .filter(line -> !line.isEmpty())
                .findFirst()
                .orElse(Capture.UNTITLED_DISPLAY_TITLE);
      }
      if (title.codePointCount(0, title.length()) > 300) {
        title = title.substring(0, title.offsetByCodePoints(0, 300));
      }
    }
    return title;
  }

  private record QueryCandidate(String term, boolean fromTag, String origin) {}

  private record CandidateMatch(
      String documentId,
      String title,
      String matchedBy,
      String reason,
      int totalScore,
      int bestHitScore,
      Instant updatedAt) {}
}
