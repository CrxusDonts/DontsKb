package com.donts.backend.capture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.capture.application.CaptureService;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureAction;
import com.donts.backend.capture.domain.model.CaptureCreationReceipt;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.CaptureQuery;
import com.donts.backend.capture.domain.model.CaptureSource;
import com.donts.backend.capture.domain.model.OrganizationState;
import com.donts.backend.capture.domain.preview.repository.PreviewRepository;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class CaptureFlowTest {
  /**
   * 收集持久化外部边界，分类、状态机与用例均执行真实实现。
   */
  private final CaptureRepository repository = mock(CaptureRepository.class);

  /**
   * 可选附件公共入口，纯文字收集不要求启用附件模块。
   */
  @SuppressWarnings("unchecked")
  private final ObjectProvider<AssetApi> assets = mock(ObjectProvider.class);

  /**
   * 知识模块公共边界，禁止收集用例导入其内部实现。
   */
  private final KnowledgeApi knowledge = mock(KnowledgeApi.class);

  /**
   * 服务端固定业务时刻。
   */
  private final Instant now = Instant.parse("2026-11-07T08:00:00Z");

  /**
   * 真实收集用例。
   */
  private final CaptureService service =
      new CaptureService(
          repository,
          assets,
          knowledge,
          Clock.fixed(now, ZoneOffset.UTC),
          mock(PreviewRepository.class));

  @Test
  void creationReceiptUsesPersistableMicrosecondPrecision() {
    Instant fractional = Instant.parse("2026-11-07T08:00:00.123456789Z");
    CaptureService preciseService =
        new CaptureService(
            repository,
            assets,
            knowledge,
            Clock.fixed(fractional, ZoneOffset.UTC),
            mock(PreviewRepository.class));
    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.findCreation("alice", operation())).thenReturn(Optional.empty());

    assertThat(preciseService.create("alice", input("时间精度", null, List.of())).createdAt())
        .isEqualTo(Instant.parse("2026-11-07T08:00:00.123456Z"));
  }

  @Test
  void classifiesLinkQuoteNoteAndImageWithoutChangingRawMaterial() {
    CaptureInput link = input(" https://example.com/article?private=1 ", null, List.of());
    CaptureInput quote = input("原始摘录\n下一行", "https://example.com/article", List.of());
    CaptureInput image = input("", null, List.of("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"));
    assertThat(Capture.create("alice", link, now).kind()).isEqualTo(CaptureKind.LINK);
    Capture quoted = Capture.create("alice", quote, now);
    assertThat(quoted.kind()).isEqualTo(CaptureKind.QUOTE);
    assertThat(quoted.rawText()).isEqualTo("原始摘录\n下一行");
    assertThat(Capture.create("alice", input("想法", null, List.of()), now).kind())
        .isEqualTo(CaptureKind.NOTE);
    assertThat(Capture.create("alice", image, now).kind()).isEqualTo(CaptureKind.IMAGE);
  }

  @Test
  void createsTextWithoutAssetProviderAndRecordsImmutableCreationReceipt() {
    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.findCreation("alice", operation())).thenReturn(Optional.empty());
    CaptureInput input = input("原始想法", null, List.of());

    assertThat(service.create("alice", input).rawText()).isEqualTo("原始想法");

    verify(repository).insert(any(Capture.class));
    verify(repository).recordCreation(anyString(), anyString(), anyString(), any(Capture.class));
    verify(assets, never()).getIfAvailable();
  }

  @Test
  void replaysOriginalCreationAfterLaterEditsAndRejectsOperationReuse() {
    CaptureInput input = input("最初内容", null, List.of());
    Capture original = Capture.create("alice", input, now);
    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.findCreation("alice", operation())).thenReturn(Optional.empty());
    service.create("alice", input);
    ArgumentCaptor<String> digest = ArgumentCaptor.forClass(String.class);
    verify(repository)
        .recordCreation(anyString(), anyString(), digest.capture(), any(Capture.class));
    when(repository.findCreation("alice", operation()))
        .thenReturn(Optional.of(new CaptureCreationReceipt(digest.getValue(), original)));

    assertThat(service.create("alice", input).revision()).isEqualTo(1);
    assertThat(service.create("alice", input).rawText()).isEqualTo("最初内容");
    assertThatThrownBy(() -> service.create("alice", input("另一请求", null, List.of())))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
    verify(repository, times(1)).insert(any(Capture.class));
    verify(assets, never()).getIfAvailable();
  }

  @Test
  void validatesEveryAssetInOneOwnedBatchBeforeAnyCaptureWrite() {
    String assetId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.findCreation("alice", operation())).thenReturn(Optional.empty());
    AssetApi api = mock(AssetApi.class);
    when(assets.getIfAvailable()).thenReturn(api);
    when(api.listOwned("alice", List.of(assetId))).thenReturn(List.of());

    assertThatThrownBy(() -> service.create("alice", input("图片", null, List.of(assetId))))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    verify(api).listOwned("alice", List.of(assetId));
    verify(repository, never()).insert(any(Capture.class));
  }

  @Test
  void editsOnlyUserFieldsWithCasAndKeepsSourceAndAssetsImmutable() {
    Capture original = prepare("原文");
    when(repository.update(any(Capture.class), anyLong())).thenReturn(true);

    assertThat(service.edit("alice", original.id(), 1, true, " 新标题 ", true, null).userTitle())
        .isEqualTo("新标题");
    assertThatThrownBy(() -> service.edit("alice", original.id(), 2, true, "旧版本", false, null))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.REVISION_CONFLICT));
    Capture changed = original.edit(1, true, null, true, "备注", now);
    assertThat(changed.rawText()).isEqualTo(original.rawText());
    assertThat(changed.sourceUrl()).isEqualTo(original.sourceUrl());
    assertThat(changed.assetIds()).isEqualTo(original.assetIds());
    assertThat(changed.revision()).isEqualTo(2);
  }

  @Test
  void archiveAndTrashAreIndependentAndRestorePreservesMaterialAndPriorState() {
    Capture original = Capture.create("alice", input("原始内容", null, List.of()), now);
    Capture archived = original.transition(1, CaptureAction.ARCHIVE, now);
    assertThat(archived.organizationState()).isEqualTo(OrganizationState.ARCHIVED);
    assertThat(archived.archivedFrom()).isEqualTo(OrganizationState.PENDING);
    Capture trash = archived.transition(2, CaptureAction.TRASH, now);
    assertThat(trash.trashedAt()).isEqualTo(now);
    assertThat(trash.organizationState()).isEqualTo(OrganizationState.ARCHIVED);
    Capture restored = trash.transition(3, CaptureAction.RESTORE, now);
    assertThat(restored.trashedAt()).isNull();
    Capture unarchived = restored.transition(4, CaptureAction.UNARCHIVE, now);
    assertThat(unarchived.organizationState()).isEqualTo(OrganizationState.PENDING);
    assertThat(unarchived.archivedFrom()).isNull();
    assertThat(unarchived.rawText()).isEqualTo(original.rawText());
    assertThat(unarchived.revision()).isEqualTo(5);
  }

  @Test
  void replacesLinksOnlyAfterActiveOwnershipValidationAndIncrementsCaptureNotDocuments() {
    Capture capture = prepare("整理材料");
    String document = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    KnowledgeApi.DocumentReference reference =
        new KnowledgeApi.DocumentReference(document, "已有页", 8, false);
    when(knowledge.requireActiveDocuments("alice", List.of(document)))
        .thenReturn(List.of(reference));
    when(knowledge.listOwnedDocuments("alice", List.of(document))).thenReturn(List.of(reference));
    when(repository.update(any(Capture.class), anyLong())).thenReturn(true);

    assertThat(
            service.replaceLinks("alice", capture.id(), 1, List.of(document)).organizationState())
        .isEqualTo("organized");

    verify(knowledge).requireActiveDocuments("alice", List.of(document));
    verify(repository).replaceDocumentLinks("alice", capture.id(), List.of(document));
  }

  @Test
  void failedCasDoesNotReplaceLinksAndMissingCaptureNeverExposesForeignData() {
    Capture capture = prepare("材料");
    when(repository.update(any(Capture.class), anyLong())).thenReturn(false);
    String captureId = capture.id();
    List<String> noDocuments = List.of();
    assertThatThrownBy(() -> service.replaceLinks("alice", captureId, 1, noDocuments))
        .isInstanceOf(BusinessException.class);
    verify(repository, never()).replaceDocumentLinks(anyString(), anyString(), any());
    when(repository.findOwned("bob", capture.id())).thenReturn(Optional.empty());
    assertThatThrownBy(() -> service.get("bob", capture.id()))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
  }

  @Test
  void listHasRealTotalAndValidatedFiltersInsteadOfTruncatingAllCaptures() {
    CaptureQuery query =
        new CaptureQuery(
            OrganizationState.ARCHIVED, false, CaptureKind.NOTE, CaptureSource.WEB, "%_字面", 2, 20);
    when(repository.countOwned("alice", query)).thenReturn(46L);
    when(repository.listOwned("alice", query)).thenReturn(List.of());

    assertThat(service.list("alice", query).total()).isEqualTo(46);
    assertThat(service.list("alice", query).page()).isEqualTo(2);
    assertThatThrownBy(() -> new CaptureQuery(null, false, null, null, "", 0, 20))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> new CaptureQuery(null, false, null, null, "", 1, 51))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void rejectsEmptyUnsafeOrUnboundedMaterialAndDuplicateAssetIds() {
    assertThatThrownBy(() -> input(" ", null, List.of())).isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> input("材料", "javascript:alert(1)", List.of()))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> input("材料", "https://user:secret@example.com", List.of()))
        .isInstanceOf(BusinessException.class);
    String oversized = "x".repeat(20_001);
    List<String> noAssets = List.of();
    assertThatThrownBy(() -> input(oversized, null, noAssets))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> input("\ud800", null, List.of()))
        .isInstanceOf(BusinessException.class);
    String asset = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    List<String> duplicateAssets = List.of(asset, asset);
    assertThatThrownBy(() -> input("材料", null, duplicateAssets))
        .isInstanceOf(BusinessException.class);
  }

  private Capture prepare(String text) {
    Capture capture = Capture.create("alice", input(text, null, List.of()), now);
    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.findOwned("alice", capture.id())).thenReturn(Optional.of(capture));
    return capture;
  }

  private CaptureInput input(String text, String url, List<String> assets) {
    return new CaptureInput(operation(), text, CaptureSource.WEB, url, null, null, assets);
  }

  private String operation() {
    return "cccccccc-cccc-cccc-cccc-cccccccccccc";
  }
}
