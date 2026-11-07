package com.donts.backend.knowledge.tag;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.tag.TagService;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.infrastructure.persistence.tag.MybatisTags;
import com.donts.backend.knowledge.infrastructure.persistence.tag.TagMapper;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.springframework.dao.DuplicateKeyException;

class TagFlowTest {
  /**
   * 本组功能回归的固定服务端时间。
   */
  private final Clock clock = Clock.fixed(Instant.parse("2026-11-07T00:00:00Z"), ZoneOffset.UTC);

  /**
   * 标签数据库边界，实际应用、领域及持久化适配逻辑均真实执行。
   */
  private final TagMapper mapper = mock(TagMapper.class);

  /**
   * 既有文档用例的存储边界，用于验证真实归属/活动文档检查。
   */
  private final DocumentRepository documents = mock(DocumentRepository.class);

  /**
   * 仅用于构造文档读取用例的跨模块边界，不替换标签业务规则。
   */
  private final DocumentAssetValidator assetValidator = mock(DocumentAssetValidator.class);

  /**
   * 组合真实文档读取与标签流程的被测入口。
   */
  private final TagService service =
      new TagService(
          new MybatisTags(mapper), new DocumentService(documents, clock, assetValidator), clock);

  @Test
  void createsNormalizedOwnedTagUsingServerTime() {
    when(mapper.lockOwner("alice")).thenReturn("alice");
    when(mapper.insert(any())).thenReturn(1);

    Tag created = service.create("alice", "  阅读  ");

    assertThat(created.id()).isNotBlank();
    assertThat(created.ownerId()).isEqualTo("alice");
    assertThat(created.name()).isEqualTo("阅读");
    assertThat(created.createdAt()).isEqualTo(Instant.parse("2026-11-07T00:00:00Z"));
    ArgumentCaptor<Tag> stored = ArgumentCaptor.forClass(Tag.class);
    verify(mapper).insert(stored.capture());
    assertThat(stored.getValue().name()).isEqualTo("阅读");
  }

  @Test
  void rejectsInvalidNamesBeforeWritingAndCountsCodePoints() {
    String[] invalidNames = {
      null, " ", "字".repeat(51), "含\n换行", "含" + (char) 0, "孤立" + (char) 0xD800, "孤立" + (char) 0xDC00
    };
    for (String name : invalidNames) {
      assertError(ErrorCode.INVALID_INPUT, () -> service.create("alice", name));
    }
    verifyNoInteractions(mapper);
    when(mapper.lockOwner("alice")).thenReturn("alice");
    when(mapper.insert(any())).thenReturn(1);
    assertThat(service.create("alice", "😀".repeat(50)).name()).isEqualTo("😀".repeat(50));
  }

  @Test
  void mapsDatabaseNameUniquenessViolationToTagExists() {
    when(mapper.lockOwner("alice")).thenReturn("alice");
    when(mapper.insert(any())).thenThrow(new DuplicateKeyException("test-only duplicate"));

    assertError(ErrorCode.TAG_EXISTS, () -> service.create("alice", "重复名称"));
  }

  @Test
  void renamesAfterOwnerLockAndKeepsIdentityAndCreationTime() {
    when(mapper.lockOwner("alice")).thenReturn("alice");
    when(mapper.findOwned("alice", "tag-a")).thenReturn(tag("tag-a", "Alpha"));
    when(mapper.rename(any())).thenReturn(1);

    Tag changed = service.rename("alice", "tag-a", "  新名称  ");

    assertThat(changed)
        .isEqualTo(new Tag("tag-a", "alice", "新名称", Instant.parse("2026-11-06T00:00:00Z")));
    InOrder order = inOrder(mapper);
    order.verify(mapper).lockOwner("alice");
    order.verify(mapper).findOwned("alice", "tag-a");
    order.verify(mapper).rename(changed);
  }

  @Test
  void duplicateRenameIsConflictWithoutDeletingAssociations() {
    when(mapper.lockOwner("alice")).thenReturn("alice");
    when(mapper.findOwned("alice", "tag-a")).thenReturn(tag("tag-a", "Alpha"));
    when(mapper.rename(any())).thenThrow(new DuplicateKeyException("test-only duplicate"));

    assertError(ErrorCode.TAG_EXISTS, () -> service.rename("alice", "tag-a", "Beta"));
    verify(mapper, never()).deleteDocumentTags(anyString(), anyString());
  }

  @Test
  void deletesOnlyTheOwnedTagAfterOwnerLock() {
    when(mapper.lockOwner("alice")).thenReturn("alice");
    when(mapper.findOwned("alice", "tag-a")).thenReturn(tag("tag-a", "Alpha"));
    when(mapper.deleteOwned("alice", "tag-a")).thenReturn(1);

    service.delete("alice", "tag-a");

    InOrder order = inOrder(mapper);
    order.verify(mapper).lockOwner("alice");
    order.verify(mapper).findOwned("alice", "tag-a");
    order.verify(mapper).deleteOwned("alice", "tag-a");
    verifyNoInteractions(documents);
  }

  @Test
  void replacesTagsAfterLockedDocumentOwnershipCheckAndReturnsStableTagOrder() {
    Document document = document();
    prepareDocument(document);
    when(mapper.findOwnedByIds("alice", List.of("tag-b", "tag-a")))
        .thenReturn(List.of(tag("tag-a", "Alpha"), tag("tag-b", "Beta")));
    when(mapper.insertDocumentTags("alice", document.id(), List.of("tag-b", "tag-a")))
        .thenReturn(2);

    assertThat(service.replaceDocumentTags("alice", document.id(), List.of("tag-b", "tag-a")))
        .extracting(Tag::name)
        .containsExactly("Alpha", "Beta");
    InOrder order = inOrder(mapper, documents);
    order.verify(mapper).lockOwner("alice");
    order.verify(documents).findOwned("alice", document.id());
    order.verify(mapper).findOwnedByIds("alice", List.of("tag-b", "tag-a"));
    order.verify(mapper).activeDocumentExists("alice", document.id());
    order.verify(mapper).deleteDocumentTags("alice", document.id());
    order.verify(mapper).insertDocumentTags("alice", document.id(), List.of("tag-b", "tag-a"));
  }

  @Test
  void acceptsExactlyTwentyUniqueTags() {
    Document document = document();
    prepareDocument(document);
    List<String> ids = new ArrayList<>();
    List<Tag> selected = new ArrayList<>();
    for (int index = 0; index < 20; index++) {
      ids.add("tag-" + index);
      selected.add(tag("tag-" + index, "标签 " + index));
    }
    when(mapper.findOwnedByIds("alice", ids)).thenReturn(selected);
    when(mapper.insertDocumentTags("alice", document.id(), ids)).thenReturn(20);

    assertThat(service.replaceDocumentTags("alice", document.id(), ids)).hasSize(20);
    verify(mapper).deleteDocumentTags("alice", document.id());
  }

  @Test
  void emptyReplacementClearsAssociationsWithoutAnEmptyInQuery() {
    Document document = document();
    prepareDocument(document);

    assertThat(service.replaceDocumentTags("alice", document.id(), List.of())).isEmpty();
    verify(mapper).deleteDocumentTags("alice", document.id());
    verify(mapper, never()).findOwnedByIds(anyString(), anyList());
    verify(mapper, never()).insertDocumentTags(anyString(), anyString(), anyList());
  }

  @Test
  void rejectsMissingDuplicateNullOrTooManyTagIdsWithoutChangingAssociations() {
    Document document = document();
    prepareDocument(document);
    List<List<String>> invalid =
        Arrays.asList(
            null,
            List.of("tag-a", "tag-a"),
            Arrays.asList("tag-a", null),
            Collections.nCopies(21, "tag-a"),
            List.of(" "));

    for (List<String> ids : invalid) {
      assertError(
          ErrorCode.INVALID_INPUT, () -> service.replaceDocumentTags("alice", document.id(), ids));
    }
    verify(mapper, never()).findOwnedByIds(anyString(), anyList());
    verify(mapper, never()).deleteDocumentTags(anyString(), anyString());
  }

  @Test
  void missingOrTrashedDocumentRejectsReadsAndReplacementWithoutTagDisclosure() {
    when(mapper.lockOwner("alice")).thenReturn("alice");
    when(documents.findOwned("alice", "unavailable")).thenReturn(Optional.empty());

    assertError(ErrorCode.NOT_FOUND, () -> service.listDocumentTags("alice", "unavailable"));
    assertError(
        ErrorCode.NOT_FOUND,
        () -> service.replaceDocumentTags("alice", "unavailable", List.of("tag-a")));
    verify(mapper, never()).findOwnedByIds(anyString(), anyList());
    verify(mapper, never()).listDocumentTags(anyString(), anyString());
    verify(mapper, never()).deleteDocumentTags(anyString(), anyString());
  }

  @Test
  void foreignOrMissingTagRejectsWholeReplacement() {
    Document document = document();
    prepareDocument(document);
    when(mapper.findOwnedByIds("alice", List.of("tag-a", "foreign")))
        .thenReturn(List.of(tag("tag-a", "Alpha")));

    assertError(
        ErrorCode.NOT_FOUND,
        () -> service.replaceDocumentTags("alice", document.id(), List.of("tag-a", "foreign")));
    verify(mapper, never()).deleteDocumentTags(anyString(), anyString());
  }

  @Test
  void activeDocumentGuardRejectsRaceBeforeDeletingAssociations() {
    Document document = document();
    prepareDocument(document);
    when(mapper.activeDocumentExists("alice", document.id())).thenReturn(false);

    assertError(
        ErrorCode.NOT_FOUND, () -> service.replaceDocumentTags("alice", document.id(), List.of()));
    verify(mapper, never()).deleteDocumentTags(anyString(), anyString());
  }

  @Test
  void partialAssociationInsertFailsRatherThanConfirmingPartialReplacement() {
    Document document = document();
    prepareDocument(document);
    when(mapper.findOwnedByIds("alice", List.of("tag-a")))
        .thenReturn(List.of(tag("tag-a", "Alpha")));
    when(mapper.insertDocumentTags("alice", document.id(), List.of("tag-a"))).thenReturn(0);

    assertError(
        ErrorCode.NOT_FOUND,
        () -> service.replaceDocumentTags("alice", document.id(), List.of("tag-a")));
  }

  @Test
  void boundedTagListsRejectInvalidLimitsAndUnavailableTagsStayHidden() {
    for (int limit : new int[] {0, 101}) {
      assertError(ErrorCode.INVALID_INPUT, () -> service.list("alice", limit));
    }
    verifyNoInteractions(mapper);
    when(mapper.findOwned("alice", "foreign")).thenReturn(null);
    assertError(ErrorCode.NOT_FOUND, () -> service.listDocuments("alice", "foreign", 50));
    verify(mapper, never()).listDocuments(anyString(), anyString(), anyInt());
  }

  private void prepareDocument(Document document) {
    when(mapper.lockOwner("alice")).thenReturn("alice");
    when(documents.findOwned("alice", document.id())).thenReturn(Optional.of(document));
    when(mapper.activeDocumentExists("alice", document.id())).thenReturn(true);
  }

  private Tag tag(String id, String name) {
    return new Tag(id, "alice", name, Instant.parse("2026-11-06T00:00:00Z"));
  }

  private Document document() {
    EditorNode paragraph =
        TiptapNodes.node("paragraph", Map.of("blockId", "p"), null, List.of(), null);
    DocumentContent content =
        new DocumentContent(4, TiptapNodes.node("doc", null, null, List.of(paragraph), null));
    return Document.create("alice", "文档", content, clock.instant());
  }

  private void assertError(ErrorCode code, ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class, error -> assertThat(error.getCode()).isEqualTo(code));
  }
}
