package com.donts.backend.knowledge.navigation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.application.navigation.NavigationService;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import java.util.Collections;
import java.util.List;
import java.util.stream.IntStream;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

class NavigationFlowTest {
  /**
   * 模拟页面树存储，保留规范化、归属和移动规则。
   */
  private final NavigationRepository repository = mock(NavigationRepository.class);

  /**
   * 被测页面树服务。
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
    verify(repository).saveOwned("alice", List.of(node("b", null, 0), node("a", null, 1)));
  }

  @Test
  void reordersSiblingsWithoutLeavingHolesOrChangingOtherBranches() {
    prepare(
        List.of(entry("a", null, 0), entry("b", "a", 0), entry("c", "a", 1), entry("d", null, 1)));

    List<NavigationNode> changed = service.move("alice", "b", "a", 1);

    assertThat(changed)
        .containsExactly(
            node("a", null, 0), node("d", null, 1), node("c", "a", 0), node("b", "a", 1));
    verify(repository).saveOwned("alice", List.of(node("c", "a", 0), node("b", "a", 1)));
  }

  @Test
  void unchangedMoveStillNormalizesGapsAndImplicitRootsButSkipsStableRows() {
    prepare(List.of(entry("a", null, 0), entry("b", null, 5), entry("c", null, null)));
    assertThat(service.move("alice", "a", null, 0))
        .containsExactly(node("a", null, 0), node("b", null, 1), node("c", null, 2));
    verify(repository).saveOwned("alice", List.of(node("b", null, 1), node("c", null, 2)));
  }

  @Test
  void swappingTwoNeighborsAtCapacityWritesOnlyTwoRows() {
    prepare(IntStream.range(0, 10_000).mapToObj(i -> entry("page-" + i, null, i)).toList());
    assertThat(service.move("alice", "page-1", null, 0)).hasSize(10_000);
    verify(repository)
        .saveOwned("alice", List.of(node("page-1", null, 0), node("page-0", null, 1)));
  }

  @Test
  void normalizedNoOpDoesNotWriteNavigation() {
    prepare(List.of(entry("a", null, 0), entry("b", "a", 0)));
    assertThat(service.move("alice", "b", "a", 0)).hasSize(2);
    verify(repository, never()).saveOwned(anyString(), anyList());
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
