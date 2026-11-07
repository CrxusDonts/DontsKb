package com.donts.backend.knowledge.navigation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.application.navigation.NavigationService;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import java.util.Collections;
import java.util.List;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

class NavigationFlowTest {
  /**
   * 树存储边界替身，规范化、归属和移动规则执行真实实现。
   */
  private final NavigationRepository repository = mock(NavigationRepository.class);

  /**
   * 被测页面树用例入口。
   */
  private final NavigationService service = new NavigationService(repository);

  @Test
  void listsEveryOwnedDocumentWithStableImplicitRootsAndContiguousPositions() {
    when(repository.listOwned("alice", 10_001))
        .thenReturn(
            List.of(
                entry("older", null, null),
                entry("ordered", null, 8),
                entry("newer", null, null),
                entry("child", "ordered", 3)));

    assertThat(service.list("alice"))
        .containsExactly(
            node("ordered", null, 0),
            node("older", null, 1),
            node("newer", null, 2),
            node("child", "ordered", 0));
    verify(repository, never()).saveOwned(anyString(), anyList());
  }

  @Test
  void movesRootUnderAnotherDocumentAndSerializesBeforeReadingTree() {
    prepare(List.of(entry("a", null, null), entry("b", null, null), entry("c", "b", 0)));

    List<NavigationNode> changed = service.move("alice", "a", "b", 0);

    assertThat(changed).containsExactly(node("b", null, 0), node("a", "b", 0), node("c", "b", 1));
    InOrder order = inOrder(repository);
    order.verify(repository).lockOwner("alice");
    order.verify(repository).listOwned("alice", 10_001);
    order.verify(repository).saveOwned("alice", changed);
  }

  @Test
  void movesChildBackToRootAndKeepsItsOwnDescendantsAttached() {
    prepare(List.of(entry("a", null, 0), entry("b", "a", 0), entry("c", "b", 0)));

    List<NavigationNode> changed = service.move("alice", "b", null, 0);

    assertThat(changed).containsExactly(node("b", null, 0), node("a", null, 1), node("c", "b", 0));
    verify(repository).saveOwned("alice", changed);
  }

  @Test
  void reordersSiblingsWithoutLeavingHolesOrChangingOtherBranches() {
    prepare(
        List.of(entry("a", null, 0), entry("b", "a", 0), entry("c", "a", 1), entry("d", null, 1)));

    List<NavigationNode> changed = service.move("alice", "b", "a", 1);

    assertThat(changed)
        .containsExactly(
            node("a", null, 0), node("d", null, 1), node("c", "a", 0), node("b", "a", 1));
    verify(repository).saveOwned("alice", changed);
  }

  @Test
  void rejectsSelfParentAndDescendantCyclesBeforeWriting() {
    prepare(List.of(entry("a", null, 0), entry("b", "a", 0), entry("c", "b", 0)));

    assertError(ErrorCode.INVALID_INPUT, () -> service.move("alice", "a", "a", 0));
    assertError(ErrorCode.INVALID_INPUT, () -> service.move("alice", "a", "c", 0));
    verify(repository, never()).saveOwned(anyString(), anyList());
  }

  @Test
  void treatsForeignDocumentsAndParentsAsMissingWithoutWriting() {
    prepare(List.of(entry("a", null, 0)));

    assertError(ErrorCode.NOT_FOUND, () -> service.move("alice", "foreign-document", null, 0));
    assertError(ErrorCode.NOT_FOUND, () -> service.move("alice", "a", "foreign-parent", 0));
    verify(repository, never()).saveOwned(anyString(), anyList());
  }

  @Test
  void rejectsNegativeAndOutOfRangePositionsForBothSameAndDifferentParents() {
    prepare(List.of(entry("a", null, 0), entry("b", null, 1)));

    assertError(ErrorCode.INVALID_INPUT, () -> service.move("alice", "a", null, -1));
    assertError(ErrorCode.INVALID_INPUT, () -> service.move("alice", "a", null, 2));
    assertError(ErrorCode.INVALID_INPUT, () -> service.move("alice", "a", "b", 1));
    verify(repository, never()).saveOwned(anyString(), anyList());
  }

  @Test
  void treeLimitRejectsBothReadsAndMovesBeforeAnyPartialWrite() {
    prepare(Collections.nCopies(10_001, entry("overflow", null, null)));

    assertError(ErrorCode.INVALID_INPUT, () -> service.list("alice"));
    assertError(ErrorCode.INVALID_INPUT, () -> service.move("alice", "overflow", null, 0));
    verify(repository, never()).saveOwned(anyString(), anyList());
  }

  @Test
  void missingOwnerCannotLoadOrChangeAnyNavigationData() {
    when(repository.lockOwner("missing-owner")).thenReturn(false);

    assertError(ErrorCode.NOT_FOUND, () -> service.move("missing-owner", "a", null, 0));
    verify(repository, never()).listOwned(anyString(), anyInt());
    verify(repository, never()).saveOwned(anyString(), anyList());
  }

  @Test
  void storageFailurePropagatesToRollBackTheWholeMove() {
    prepare(List.of(entry("a", null, 0), entry("b", null, 1)));
    doThrow(new IllegalStateException("storage unavailable"))
        .when(repository)
        .saveOwned(anyString(), anyList());

    assertThatThrownBy(() -> service.move("alice", "b", null, 0))
        .isInstanceOf(IllegalStateException.class);
  }

  private void prepare(List<NavigationEntry> entries) {
    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.listOwned("alice", 10_001)).thenReturn(entries);
  }

  private NavigationEntry entry(String id, String parentId, Integer position) {
    return new NavigationEntry(id, "标题 " + id, parentId, position);
  }

  private NavigationNode node(String id, String parentId, int position) {
    return new NavigationNode(id, "标题 " + id, parentId, position);
  }

  private void assertError(ErrorCode code, ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class, error -> assertThat(error.getCode()).isEqualTo(code));
  }
}
