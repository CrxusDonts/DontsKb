package com.donts.backend.capture.interfaces.http;

import com.donts.backend.capture.application.CaptureCommandService;
import com.donts.backend.capture.application.CaptureQueryService;
import com.donts.backend.capture.application.dto.CaptureCreateResult;
import com.donts.backend.capture.application.dto.CaptureDetailView;
import com.donts.backend.capture.application.dto.CaptureListPage;
import com.donts.backend.capture.application.dto.CapturePromoteResult;
import com.donts.backend.capture.application.dto.CaptureStatsView;
import com.donts.backend.capture.application.dto.CaptureTagListView;
import com.donts.backend.capture.application.enrichment.CaptureEnrichmentService;
import com.donts.backend.capture.application.snapshot.CaptureSnapshotService;
import com.donts.backend.capture.domain.model.CaptureCreationInput;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.CaptureListQuery;
import com.donts.backend.capture.domain.model.CapturePatch;
import com.donts.backend.capture.domain.model.CaptureViewType;
import com.donts.backend.capture.domain.model.ClientSnapshotDraft;
import com.donts.backend.capture.interfaces.http.dto.AddTagRequest;
import com.donts.backend.capture.interfaces.http.dto.CaptureEntryRequest;
import com.donts.backend.capture.interfaces.http.dto.ClientSnapshotRequest;
import com.donts.backend.capture.interfaces.http.dto.CreateCaptureRequest;
import com.donts.backend.capture.interfaces.http.dto.PatchCaptureRequest;
import com.donts.backend.capture.interfaces.http.dto.PromoteDocumentRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 收集引擎 v2 对外 HTTP 控制器：统一由当前可信登录态推导归属账号，并返回标准 {@link ApiResponse}。
 */
@RestController
@RequestMapping("/api/v1/captures")
@RequiredArgsConstructor
public class CaptureController {
  /**
   * 单卡路由路径常量。
   */
  private static final String CARD_PATH = "/{id}";

  /**
   * 单卡轻量追记集合路径常量。
   */
  private static final String ENTRIES_PATH = "/{id}/entries";

  /**
   * 卡片主表写入命令服务。
   */
  private final CaptureCommandService commands;

  /**
   * 收集箱只读查询服务。
   */
  private final CaptureQueryService queries;

  /**
   * 网页快照按需刷新服务。
   */
  private final CaptureSnapshotService snapshots;

  /**
   * AI 理解按需重跑服务。
   */
  private final CaptureEnrichmentService enrichments;

  /**
   * 当前请求已认证主体上下文。
   */
  private final CurrentActor actor;

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  public ApiResponse<CaptureCreateResult> create(
      @RequestBody CreateCaptureRequest request, HttpServletResponse response) {
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ClientSnapshotDraft snapshotDraft = toSnapshotDraft(request.getClientSnapshot());
    CaptureCreationInput.CaptureCreationInputBuilder inputBuilder = CaptureCreationInput.builder();
    inputBuilder.clientOperationId(request.getClientOperationId());
    inputBuilder.rawText(request.getRawText());
    inputBuilder.sourceUrl(request.getSourceUrl());
    inputBuilder.title(request.getTitle());
    inputBuilder.entry(request.getEntry());
    inputBuilder.tags(request.getTags());
    inputBuilder.assetIds(request.getAssetIds());
    inputBuilder.clientSnapshot(snapshotDraft);
    CaptureCreationInput input = inputBuilder.build();

    CaptureCreateResult result = commands.create(actor.requireUserId(), input);
    response.setHeader(HttpHeaders.LOCATION, "/api/v1/captures/" + result.id());
    return ApiResponse.success(result);
  }

  @GetMapping
  public ApiResponse<CaptureListPage> list(
      @RequestParam(name = "view", defaultValue = "all") String view,
      @RequestParam(name = "kind", required = false) String kind,
      @RequestParam(name = "tag", required = false) String tag,
      @RequestParam(name = "q", required = false) String q,
      @RequestParam(name = "cursor", required = false) String cursor,
      @RequestParam(name = "limit", defaultValue = "24") int limit) {
    CaptureViewType viewType = CaptureViewType.fromCode(view);
    CaptureKind kindFilter =
        kind == null || kind.isBlank() ? null : CaptureKind.fromCode(kind.strip());
    CaptureListQuery query = new CaptureListQuery(viewType, kindFilter, tag, q, cursor, limit);
    return ApiResponse.success(queries.list(actor.requireUserId(), query));
  }

  @GetMapping("/tags")
  public ApiResponse<CaptureTagListView> listTags() {
    return ApiResponse.success(queries.listTags(actor.requireUserId()));
  }

  @GetMapping("/stats")
  public ApiResponse<CaptureStatsView> stats() {
    return ApiResponse.success(queries.stats(actor.requireUserId()));
  }

  @GetMapping(CARD_PATH)
  public ApiResponse<CaptureDetailView> get(@PathVariable("id") String id) {
    return ApiResponse.success(queries.get(actor.requireUserId(), id));
  }

  @PatchMapping(CARD_PATH)
  public ApiResponse<CaptureDetailView> patch(
      @PathVariable("id") String id, @RequestBody PatchCaptureRequest request) {
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    boolean clearTitle = Boolean.TRUE.equals(request.getClearTitle());
    if (clearTitle && request.getTitle() != null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    boolean titleProvided = clearTitle || request.getTitle() != null;
    String nextTitle = clearTitle ? null : request.getTitle();
    CapturePatch patch =
        new CapturePatch(
            titleProvided,
            nextTitle,
            request.getPinned(),
            request.getArchived(),
            request.getBaseRevision());
    return ApiResponse.success(commands.patch(actor.requireUserId(), id, patch));
  }

  @PostMapping("/{id}/tags")
  public ApiResponse<CaptureDetailView> addTag(
      @PathVariable("id") String id, @RequestBody AddTagRequest request) {
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(commands.addTag(actor.requireUserId(), id, request.getName()));
  }

  @DeleteMapping("/{id}/tags/{name}")
  public ApiResponse<CaptureDetailView> removeTag(
      @PathVariable("id") String id, @PathVariable("name") String name) {
    return ApiResponse.success(commands.removeTag(actor.requireUserId(), id, name));
  }

  @PostMapping(ENTRIES_PATH)
  @ResponseStatus(HttpStatus.CREATED)
  public ApiResponse<CaptureDetailView> addEntry(
      @PathVariable("id") String id, @RequestBody CaptureEntryRequest request) {
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(commands.addEntry(actor.requireUserId(), id, request.getBody()));
  }

  @PatchMapping(ENTRIES_PATH + "/{entryId}")
  public ApiResponse<CaptureDetailView> updateEntry(
      @PathVariable("id") String id,
      @PathVariable("entryId") String entryId,
      @RequestBody CaptureEntryRequest request) {
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(
        commands.updateEntry(actor.requireUserId(), id, entryId, request.getBody()));
  }

  @DeleteMapping(ENTRIES_PATH + "/{entryId}")
  public ApiResponse<CaptureDetailView> deleteEntry(
      @PathVariable("id") String id, @PathVariable("entryId") String entryId) {
    return ApiResponse.success(commands.deleteEntry(actor.requireUserId(), id, entryId));
  }

  @PostMapping("/{id}/trash")
  public ApiResponse<CaptureDetailView> trash(@PathVariable("id") String id) {
    return ApiResponse.success(commands.trash(actor.requireUserId(), id));
  }

  @PostMapping("/{id}/restore")
  public ApiResponse<CaptureDetailView> restore(@PathVariable("id") String id) {
    return ApiResponse.success(commands.restore(actor.requireUserId(), id));
  }

  @DeleteMapping(CARD_PATH)
  public ApiResponse<Void> deletePermanently(@PathVariable("id") String id) {
    commands.deletePermanently(actor.requireUserId(), id);
    return ApiResponse.success(null);
  }

  @PostMapping("/{id}/refresh-snapshot")
  public ApiResponse<CaptureDetailView> refreshSnapshot(@PathVariable("id") String id) {
    return ApiResponse.success(snapshots.refreshSnapshot(actor.requireUserId(), id));
  }

  @PostMapping("/{id}/re-enrich")
  public ApiResponse<CaptureDetailView> reEnrich(@PathVariable("id") String id) {
    return ApiResponse.success(enrichments.reEnrich(actor.requireUserId(), id));
  }

  @PostMapping("/{id}/promote-document")
  @ResponseStatus(HttpStatus.CREATED)
  public ApiResponse<CapturePromoteResult> promoteToDocument(
      @PathVariable("id") String id,
      @RequestBody(required = false) PromoteDocumentRequest request,
      HttpServletResponse response) {
    String opId = request == null ? null : request.getClientOperationId();
    String title = request == null ? null : request.getTitle();
    String parentId = request == null ? null : request.getParentId();
    Integer position = request == null ? null : request.getPosition();
    CapturePromoteResult result =
        commands.promoteToDocument(actor.requireUserId(), id, opId, title, parentId, position);
    response.setHeader(HttpHeaders.LOCATION, "/api/v1/documents/" + result.documentId());
    return ApiResponse.success(result);
  }

  private static ClientSnapshotDraft toSnapshotDraft(ClientSnapshotRequest request) {
    if (request == null) {
      return null;
    }
    ClientSnapshotDraft.ClientSnapshotDraftBuilder builder = ClientSnapshotDraft.builder();
    builder.title(request.getTitle());
    builder.description(request.getDescription());
    builder.siteName(request.getSiteName());
    builder.author(request.getAuthor());
    builder.coverImageUrl(request.getCoverImageUrl());
    builder.readableMarkdown(request.getReadableMarkdown());
    return builder.build();
  }
}
