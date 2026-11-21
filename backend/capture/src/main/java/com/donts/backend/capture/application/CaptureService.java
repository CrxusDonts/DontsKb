package com.donts.backend.capture.application;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.capture.application.dto.CaptureTagListView;
import com.donts.backend.capture.application.dto.CaptureTagSummary;
import com.donts.backend.capture.application.dto.CaptureView;
import com.donts.backend.capture.domain.model.*;
import com.donts.backend.capture.domain.preview.model.CapturePreview;
import com.donts.backend.capture.domain.preview.model.WebMetadata;
import com.donts.backend.capture.domain.preview.repository.PreviewRepository;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentReference;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class CaptureService {
  /**
   * 在同一事务中保存卡片、关联和创建回执。
   */
  private final CaptureRepository captures;

  /**
   * 附件模块为可选依赖；不含资源的收集不尝试解析该 Bean。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 页面归属校验与摘要读取只通过知识模块公开入口。
   */
  private final KnowledgeApi knowledge;

  /**
   * 服务端统一时钟。
   */
  private final Clock clock;

  /**
   * 元数据任务与批量展示投影，远程抓取不在业务写事务中执行。
   */
  private final PreviewRepository previews;

  private static String inputHash(CaptureInput input) {
    List<String> normalizedTags =
        input.tags().stream().map(tag -> tag.toLowerCase(Locale.ROOT)).sorted().toList();
    CreationFingerprint fingerprint =
        new CreationFingerprint(
            input.rawText(),
            input.source().getCode(),
            input.sourceUrl(),
            input.userTitle(),
            input.note(),
            input.assetIds(),
            normalizedTags);
    try {
      MessageDigest hasher = MessageDigest.getInstance("SHA-256");
      String fingerprintJson = JsonUtils.toJson(fingerprint);
      byte[] bytes = fingerprintJson.getBytes(StandardCharsets.UTF_8);
      byte[] digest = hasher.digest(bytes);
      return HexFormat.of().formatHex(digest);
    } catch (NoSuchAlgorithmException error) {
      throw new IllegalStateException("Required SHA-256 digest unavailable", error);
    }
  }

  @Transactional
  public CaptureView create(String ownerId, CaptureInput input) {
    // 1. 账号行锁串行化同操作号重试，在查回执前不访问外部资源。
    if (!captures.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    String requestHash = inputHash(input);
    Optional<CaptureCreationReceipt> previous =
        captures.findCreation(ownerId, input.clientOperationId());
    if (previous.isPresent()) {
      CaptureCreationReceipt receipt = previous.get();
      if (!requestHash.equals(receipt.requestHash())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return views(ownerId, List.of(receipt.capture())).getFirst();
    }

    // 2. 一次完整校验所有私有资源归属，不下载对象字节，不在部分成功后继续写卡片。
    if (!input.assetIds().isEmpty()) {
      AssetApi api = assets.getIfAvailable();
      if (api == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      List<AssetView> found = api.listOwned(ownerId, input.assetIds());
      Set<String> foundIds = new HashSet<>();
      for (AssetView asset : found) {
        foundIds.add(asset.id());
      }
      if (found.size() != input.assetIds().size()
          || !foundIds.equals(new HashSet<>(input.assetIds()))) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
    }

    // 3. 正式材料、资源引用、标签及最初成功回执一起提交，任一步失败回滚本次收集。
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    Capture created = Capture.create(ownerId, input, now);
    captures.insert(created);
    if (!created.tags().isEmpty()) {
      List<String> resolvedTags = captures.replaceTags(ownerId, created.id(), created.tags(), now);
      if (resolvedTags != null && !resolvedTags.isEmpty()) {
        created = created.withCanonicalTags(resolvedTags);
      }
    }
    if (created.sourceUrl() != null) {
      previews.schedule(ownerId, created.id(), clock.instant());
    }
    captures.recordCreation(ownerId, input.clientOperationId(), requestHash, created);
    return views(ownerId, List.of(created)).getFirst();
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
  public CaptureView get(String ownerId, String captureId) {
    Capture capture =
        captures
            .findOwned(ownerId, CaptureInput.id(captureId))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    return views(ownerId, List.of(capture)).getFirst();
  }

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public PageResult<CaptureView> list(String ownerId, CaptureQuery query) {
    // 总数和当前页共享数据库快照，所有筛选由同一已校验查询对象传入。
    long total = captures.countOwned(ownerId, query);
    if (total == 0) {
      return new PageResult<>(List.of(), 0, query.page(), query.pageSize());
    }
    List<Capture> page = captures.listOwned(ownerId, query);
    List<CaptureView> items = views(ownerId, page);
    return new PageResult<>(items, total, query.page(), query.pageSize());
  }

  @Transactional
  public CaptureView edit(
      String ownerId,
      String captureId,
      long baseRevision,
      boolean titleProvided,
      String title,
      boolean noteProvided,
      String note) {
    return edit(
        ownerId, captureId, baseRevision, titleProvided, title, noteProvided, note, false, null);
  }

  @Transactional
  public CaptureView edit(
      String ownerId,
      String captureId,
      long baseRevision,
      boolean titleProvided,
      String title,
      boolean noteProvided,
      String note,
      boolean tagsProvided,
      List<String> tags) {
    // 1. 与关联、回收和归档使用同一账号锁；不存在和其他账号统一拒绝。
    Capture current = lockedCapture(ownerId, captureId);
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    Capture changed =
        current.edit(
            baseRevision, titleProvided, title, noteProvided, note, tagsProvided, tags, now);

    // 2. SQL 再次比较修订，失败不能报告保存成功。
    if (!captures.update(changed, baseRevision)) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    if (tagsProvided) {
      List<String> resolvedTags = captures.replaceTags(ownerId, changed.id(), changed.tags(), now);
      if (resolvedTags != null && (!resolvedTags.isEmpty() || changed.tags().isEmpty())) {
        changed = changed.withCanonicalTags(resolvedTags);
      }
    }
    return views(ownerId, List.of(changed)).getFirst();
  }

  @Transactional
  public CaptureView transition(
      String ownerId, String captureId, long baseRevision, CaptureAction action) {
    Capture current = lockedCapture(ownerId, captureId);
    Capture changed =
        current.transition(baseRevision, action, clock.instant().truncatedTo(ChronoUnit.MICROS));
    if (!captures.update(changed, baseRevision)) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    return views(ownerId, List.of(changed)).getFirst();
  }

  @Transactional
  public CaptureView replaceLinks(
      String ownerId, String captureId, long baseRevision, List<String> documentIds) {
    // 1. 先确认卡片归属、状态和修订，再锁本次新增活动目标；已有回收引用可保留或解除。
    Capture current = lockedCapture(ownerId, captureId);
    Capture changed =
        current.withDocuments(
            baseRevision, documentIds, clock.instant().truncatedTo(ChronoUnit.MICROS));
    List<String> added =
        changed.documentIds().stream().filter(id -> !current.documentIds().contains(id)).toList();
    if (!added.isEmpty()) {
      knowledge.requireActiveDocuments(ownerId, added);
    }

    // 2. 先 CAS 卡片，再在同一事务替换关系；失败不会留下半批关系或修改页面正文。
    if (!captures.update(changed, baseRevision)) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    captures.replaceDocumentLinks(ownerId, changed.id(), changed.documentIds());
    return views(ownerId, List.of(changed)).getFirst();
  }

  private Capture lockedCapture(String ownerId, String captureId) {
    String id = CaptureInput.id(captureId);
    if (!captures.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return captures
        .findOwned(ownerId, id)
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  private List<CaptureView> views(String ownerId, List<Capture> items) {
    // 一批页面引用只读取一次公共 API，避免按卡片或引用形成 N+1；空列表不访问知识模块。
    Set<String> documentIds = new LinkedHashSet<>();
    for (Capture capture : items) {
      documentIds.addAll(capture.documentIds());
    }
    Map<String, DocumentReference> references = new HashMap<>();
    if (!documentIds.isEmpty()) {
      for (DocumentReference reference :
          knowledge.listOwnedDocuments(ownerId, List.copyOf(documentIds))) {
        references.put(reference.id(), reference);
      }
    }
    Map<String, CapturePreview> metadata = new HashMap<>();
    if (!items.isEmpty()) {
      for (CapturePreview preview :
          previews.listOwned(ownerId, items.stream().map(Capture::id).toList())) {
        metadata.put(preview.captureId(), preview);
      }
    }
    return items.stream()
        .map(capture -> view(capture, metadata.get(capture.id()), references))
        .toList();
  }

  private CaptureView view(
      Capture capture, CapturePreview preview, Map<String, DocumentReference> references) {
    WebMetadata parsed = preview == null ? null : preview.metadata();
    String displayTitle = displayTitle(capture, parsed);
    List<DocumentReference> links =
        capture.documentIds().stream()
            .filter(references::containsKey)
            .map(references::get)
            .toList();
    return CaptureView.builder()
        .id(capture.id())
        .kind(capture.kind().getCode())
        .source(capture.source().getCode())
        .rawText(capture.rawText())
        .sourceUrl(capture.sourceUrl())
        .userTitle(capture.userTitle())
        .note(capture.note())
        .displayTitle(displayTitle)
        .assetIds(capture.assetIds())
        .tags(capture.tags())
        .organizationState(capture.organizationState().getCode())
        .archivedFrom(capture.archivedFrom() == null ? null : capture.archivedFrom().getCode())
        .revision(capture.revision())
        .trashedAt(capture.trashedAt())
        .createdAt(capture.createdAt())
        .updatedAt(capture.updatedAt())
        .linkedDocuments(links)
        .previewTitle(parsed == null ? null : parsed.title())
        .previewDescription(parsed == null ? null : parsed.description())
        .previewSiteName(parsed == null ? null : parsed.siteName())
        .previewImageAssetId(null)
        .previewStatus(preview == null ? null : preview.status())
        .previewSourceRevision(capture.sourceUrl() == null ? null : 1L)
        .build();
  }

  private String displayTitle(Capture capture, WebMetadata parsed) {
    String displayTitle = capture.userTitle();
    if (displayTitle == null && capture.kind() == CaptureKind.LINK && parsed != null) {
      displayTitle = parsed.title();
    }
    if (displayTitle == null) {
      if (capture.kind() == CaptureKind.LINK && capture.sourceUrl() != null) {
        URI url = URI.create(capture.sourceUrl());
        displayTitle = url.getScheme() + "://" + url.getRawAuthority() + url.getRawPath();
      } else {
        displayTitle =
            capture
                .rawText()
                .lines()
                .map(String::strip)
                .filter(line -> !line.isEmpty())
                .findFirst()
                .orElse(Capture.UNTITLED_DISPLAY_TITLE);
      }
      if (displayTitle.codePointCount(0, displayTitle.length()) > 300) {
        displayTitle = displayTitle.substring(0, displayTitle.offsetByCodePoints(0, 300));
      }
    }
    return displayTitle;
  }

  /**
   * 创建请求的规范化指纹，只含决定材料语义的字段，不含时间、随机标识或凭据。
   *
   * @param rawText   原始材料
   * @param source    收集入口编码
   * @param sourceUrl 已规范化来源
   * @param userTitle 标题
   * @param note      备注
   * @param assetIds  有序资源引用
   */
  private record CreationFingerprint(
      String rawText,
      String source,
      String sourceUrl,
      String userTitle,
      String note,
      List<String> assetIds,
      List<String> tags) {}
}
