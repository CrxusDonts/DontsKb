package com.donts.backend.capture.application;

import com.donts.backend.capture.api.CaptureManageApi;
import com.donts.backend.capture.api.dto.CaptureAssetItem;
import com.donts.backend.capture.api.dto.CaptureCardSummary;
import com.donts.backend.capture.api.dto.CaptureDetail;
import com.donts.backend.capture.api.dto.CaptureEnrichmentSummary;
import com.donts.backend.capture.api.dto.CaptureEntryItem;
import com.donts.backend.capture.api.dto.CaptureListPageView;
import com.donts.backend.capture.api.dto.CaptureSnapshotDetail;
import com.donts.backend.capture.api.dto.CaptureSnapshotSummary;
import com.donts.backend.capture.api.dto.CaptureStatsSummary;
import com.donts.backend.capture.api.dto.CaptureTagCountItem;
import com.donts.backend.capture.api.dto.CaptureTagItem;
import com.donts.backend.capture.api.dto.CreateCaptureCommand;
import com.donts.backend.capture.api.dto.ListCapturesQuery;
import com.donts.backend.capture.api.dto.PromoteCaptureCommand;
import com.donts.backend.capture.api.dto.PromotedDocument;
import com.donts.backend.capture.api.dto.UpdateCaptureCommand;
import com.donts.backend.capture.application.dto.CaptureAssetView;
import com.donts.backend.capture.application.dto.CaptureCardView;
import com.donts.backend.capture.application.dto.CaptureCreateResult;
import com.donts.backend.capture.application.dto.CaptureDetailView;
import com.donts.backend.capture.application.dto.CaptureEnrichmentView;
import com.donts.backend.capture.application.dto.CaptureEntryView;
import com.donts.backend.capture.application.dto.CaptureListPage;
import com.donts.backend.capture.application.dto.CapturePromoteResult;
import com.donts.backend.capture.application.dto.CaptureSnapshotDetailView;
import com.donts.backend.capture.application.dto.CaptureSnapshotSummaryView;
import com.donts.backend.capture.application.dto.CaptureStatsView;
import com.donts.backend.capture.application.dto.CaptureTagListView;
import com.donts.backend.capture.application.dto.CaptureTagView;
import com.donts.backend.capture.application.snapshot.CaptureSnapshotService;
import com.donts.backend.capture.domain.model.CaptureCreationInput;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.CaptureListQuery;
import com.donts.backend.capture.domain.model.CapturePatch;
import com.donts.backend.capture.domain.model.CaptureViewType;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Service;

/**
 * 收集箱跨模块管理公共契约实现，复用既有查询、命令与快照服务，不暴露物理删除能力。
 */
@Service
@RequiredArgsConstructor
public class CaptureManageFacade implements CaptureManageApi {
  /**
   * 列表查询缺省单页条数，与 HTTP 控制器保持一致。
   */
  private static final int DEFAULT_LIST_LIMIT = 24;

  /**
   * 收集命令服务。
   */
  private final CaptureCommandService commands;

  /**
   * 收集查询服务。
   */
  private final CaptureQueryService queries;

  /**
   * 网页快照按需刷新服务。
   */
  private final CaptureSnapshotService snapshots;

  @Override
  public CaptureListPageView list(String ownerId, ListCapturesQuery query) {
    String owner = requireOwner(ownerId);
    ListCapturesQuery effective = query == null ? ListCapturesQuery.builder().build() : query;
    CaptureViewType viewType = CaptureViewType.fromCode(effective.view());
    CaptureKind kindFilter =
        StringUtils.isBlank(effective.kind())
            ? null
            : CaptureKind.fromCode(effective.kind().strip());
    int limit = effective.limit() == null ? DEFAULT_LIST_LIMIT : effective.limit();
    CaptureListQuery domainQuery =
        new CaptureListQuery(
            viewType, kindFilter, effective.tag(), effective.query(), effective.cursor(), limit);
    CaptureListPage page = queries.list(owner, domainQuery);
    List<CaptureCardSummary> items =
        page.items().stream().map(CaptureManageFacade::toCard).toList();
    return new CaptureListPageView(items, page.nextCursor());
  }

  @Override
  public CaptureStatsSummary stats(String ownerId) {
    String owner = requireOwner(ownerId);
    CaptureStatsView view = queries.stats(owner);
    return new CaptureStatsSummary(view.total(), view.pinned(), view.archived(), view.trashed());
  }

  @Override
  public CaptureDetail get(String ownerId, String captureId) {
    String owner = requireOwner(ownerId);
    return toDetail(queries.get(owner, captureId));
  }

  @Override
  public List<CaptureTagCountItem> listTags(String ownerId) {
    String owner = requireOwner(ownerId);
    CaptureTagListView listView = queries.listTags(owner);
    return listView.items().stream()
        .map(item -> new CaptureTagCountItem(item.name(), item.count()))
        .toList();
  }

  @Override
  public CaptureDetail create(String ownerId, CreateCaptureCommand command) {
    String owner = requireOwner(ownerId);
    if (command == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String operationId =
        StringUtils.isBlank(command.clientOperationId())
            ? UUID.randomUUID().toString()
            : command.clientOperationId();
    CaptureCreationInput input =
        CaptureCreationInput.builder()
            .clientOperationId(operationId)
            .rawText(command.rawText())
            .sourceUrl(command.sourceUrl())
            .title(command.title())
            .entry(command.entry())
            .tags(command.tags())
            .assetIds(command.assetIds())
            .clientSnapshot(null)
            .build();
    CaptureCreateResult created = commands.create(owner, input);
    return toDetail(created.capture());
  }

  @Override
  public CaptureDetail update(String ownerId, String captureId, UpdateCaptureCommand command) {
    String owner = requireOwner(ownerId);
    if (command == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (command.clearTitle() && command.title() != null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    boolean titleProvided = command.clearTitle() || command.title() != null;
    String nextTitle = command.clearTitle() ? null : command.title();
    CapturePatch patch =
        new CapturePatch(
            titleProvided, nextTitle, command.pinned(), command.archived(), command.baseRevision());
    return toDetail(commands.patch(owner, captureId, patch));
  }

  @Override
  public CaptureDetail addEntry(String ownerId, String captureId, String body) {
    String owner = requireOwner(ownerId);
    return toDetail(commands.addEntry(owner, captureId, body));
  }

  @Override
  public CaptureDetail updateEntry(String ownerId, String captureId, String entryId, String body) {
    String owner = requireOwner(ownerId);
    return toDetail(commands.updateEntry(owner, captureId, entryId, body));
  }

  @Override
  public CaptureDetail deleteEntry(String ownerId, String captureId, String entryId) {
    String owner = requireOwner(ownerId);
    return toDetail(commands.deleteEntry(owner, captureId, entryId));
  }

  @Override
  public CaptureDetail addTag(String ownerId, String captureId, String tagName) {
    String owner = requireOwner(ownerId);
    return toDetail(commands.addTag(owner, captureId, tagName));
  }

  @Override
  public CaptureDetail removeTag(String ownerId, String captureId, String tagName) {
    String owner = requireOwner(ownerId);
    return toDetail(commands.removeTag(owner, captureId, tagName));
  }

  @Override
  public CaptureDetail trash(String ownerId, String captureId) {
    String owner = requireOwner(ownerId);
    return toDetail(commands.trash(owner, captureId));
  }

  @Override
  public CaptureDetail restore(String ownerId, String captureId) {
    String owner = requireOwner(ownerId);
    return toDetail(commands.restore(owner, captureId));
  }

  @Override
  public PromotedDocument promote(String ownerId, String captureId, PromoteCaptureCommand command) {
    String owner = requireOwner(ownerId);
    String opId = command == null ? null : command.clientOperationId();
    String title = command == null ? null : command.title();
    String parentId = command == null ? null : command.parentId();
    Integer position = command == null ? null : command.position();
    CapturePromoteResult result =
        commands.promoteToDocument(owner, captureId, opId, title, parentId, position);
    return new PromotedDocument(result.documentId(), result.title());
  }

  @Override
  public CaptureDetail refreshSnapshot(String ownerId, String captureId) {
    String owner = requireOwner(ownerId);
    return toDetail(snapshots.refreshSnapshot(owner, captureId));
  }

  private static String requireOwner(String ownerId) {
    if (StringUtils.isBlank(ownerId)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ownerId;
  }

  private static CaptureCardSummary toCard(CaptureCardView view) {
    List<CaptureAssetItem> assets =
        view.assets().stream().map(CaptureManageFacade::toAsset).toList();
    List<CaptureTagItem> tags = view.tags().stream().map(CaptureManageFacade::toTag).toList();
    CaptureSnapshotSummary snapshot = toSnapshotSummary(view.snapshot());
    CaptureEnrichmentSummary enrichment = toEnrichment(view.enrichment());
    CaptureEntryItem latestEntry = toEntry(view.latestEntry());
    return CaptureCardSummary.builder()
        .id(view.id())
        .kind(view.kind())
        .rawText(view.rawText())
        .sourceUrl(view.sourceUrl())
        .sourceHostname(view.sourceHostname())
        .title(view.title())
        .displayTitle(view.displayTitle())
        .pinned(view.pinned())
        .archived(view.archived())
        .revision(view.revision())
        .assets(assets)
        .tags(tags)
        .snapshot(snapshot)
        .enrichment(enrichment)
        .entryCount(view.entryCount())
        .latestEntry(latestEntry)
        .trashedAt(view.trashedAt())
        .createdAt(view.createdAt())
        .updatedAt(view.updatedAt())
        .build();
  }

  private static CaptureDetail toDetail(CaptureDetailView view) {
    List<CaptureAssetItem> assets =
        view.assets().stream().map(CaptureManageFacade::toAsset).toList();
    List<CaptureTagItem> tags = view.tags().stream().map(CaptureManageFacade::toTag).toList();
    CaptureSnapshotDetail snapshot = toSnapshotDetail(view.snapshot());
    CaptureEnrichmentSummary enrichment = toEnrichment(view.enrichment());
    List<CaptureEntryItem> entries =
        view.entries().stream().map(CaptureManageFacade::toEntry).toList();
    return CaptureDetail.builder()
        .id(view.id())
        .kind(view.kind())
        .rawText(view.rawText())
        .sourceUrl(view.sourceUrl())
        .sourceHostname(view.sourceHostname())
        .title(view.title())
        .displayTitle(view.displayTitle())
        .pinned(view.pinned())
        .archived(view.archived())
        .revision(view.revision())
        .assets(assets)
        .tags(tags)
        .snapshot(snapshot)
        .enrichment(enrichment)
        .entryCount(view.entryCount())
        .entries(entries)
        .trashedAt(view.trashedAt())
        .createdAt(view.createdAt())
        .updatedAt(view.updatedAt())
        .build();
  }

  private static CaptureAssetItem toAsset(CaptureAssetView view) {
    return new CaptureAssetItem(view.assetId(), view.position(), view.width(), view.height());
  }

  private static CaptureTagItem toTag(CaptureTagView view) {
    return new CaptureTagItem(view.name(), view.origin());
  }

  private static CaptureEntryItem toEntry(CaptureEntryView view) {
    if (view == null) {
      return null;
    }
    return new CaptureEntryItem(view.id(), view.body(), view.createdAt(), view.updatedAt());
  }

  private static CaptureEnrichmentSummary toEnrichment(CaptureEnrichmentView view) {
    if (view == null) {
      return null;
    }
    return CaptureEnrichmentSummary.builder()
        .status(view.status())
        .summary(view.summary())
        .imageCaption(view.imageCaption())
        .modelName(view.modelName())
        .basis(view.basis())
        .errorCode(view.errorCode())
        .enrichedAt(view.enrichedAt())
        .build();
  }

  private static CaptureSnapshotSummary toSnapshotSummary(CaptureSnapshotSummaryView view) {
    if (view == null) {
      return null;
    }
    return CaptureSnapshotSummary.builder()
        .status(view.status())
        .origin(view.origin())
        .title(view.title())
        .description(view.description())
        .siteName(view.siteName())
        .author(view.author())
        .coverAssetId(view.coverAssetId())
        .coverWidth(view.coverWidth())
        .coverHeight(view.coverHeight())
        .hasReadableContent(view.hasReadableContent())
        .errorCode(view.errorCode())
        .fetchedAt(view.fetchedAt())
        .build();
  }

  private static CaptureSnapshotDetail toSnapshotDetail(CaptureSnapshotDetailView view) {
    if (view == null) {
      return null;
    }
    return CaptureSnapshotDetail.builder()
        .status(view.status())
        .origin(view.origin())
        .title(view.title())
        .description(view.description())
        .siteName(view.siteName())
        .author(view.author())
        .coverAssetId(view.coverAssetId())
        .coverWidth(view.coverWidth())
        .coverHeight(view.coverHeight())
        .readableMarkdown(view.readableMarkdown())
        .hasReadableContent(view.hasReadableContent())
        .errorCode(view.errorCode())
        .fetchedAt(view.fetchedAt())
        .build();
  }
}
