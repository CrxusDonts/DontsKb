package com.donts.backend.knowledge.navigationstate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.navigationstate.NavigationStateService;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationSnapshot;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationStateEntry;
import com.donts.backend.knowledge.domain.navigationstate.repository.NavigationStateRepository;
import com.donts.backend.knowledge.interfaces.http.navigationstate.NavigationStateController;
import com.donts.backend.knowledge.interfaces.http.navigationstate.dto.FavoriteRequest;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

class NavigationStateFlowTest {
  /**
   * 数据库边界替身；列表规范化和业务流程执行真实实现。
   */
  private final NavigationStateRepository repository = mock(NavigationStateRepository.class);

  /**
   * 固定业务时刻，用于核对导航时间而不是修改正文修订。
   */
  private final Instant now = Instant.parse("2026-11-07T08:00:00Z");

  /**
   * 真实导航状态用例。
   */
  private final NavigationStateService service =
      new NavigationStateService(repository, Clock.fixed(now, ZoneOffset.UTC));

  @Test
  void visitReceiptUsesPersistableMicrosecondPrecision() {
    Instant fractional = Instant.parse("2026-11-07T08:00:00.123456789Z");
    NavigationStateService preciseService =
        new NavigationStateService(repository, Clock.fixed(fractional, ZoneOffset.UTC));
    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.visit(eq("alice"), eq("doc"), any(Instant.class))).thenReturn(true);

    assertThat(preciseService.visit("alice", "doc"))
        .isEqualTo(Instant.parse("2026-11-07T08:00:00.123456Z"));
  }

  @Test
  void listsFavoritesAndRecentUsingOneActiveSnapshotAndNormalizedTreePositions() {
    when(repository.listActive("alice", 10_001))
        .thenReturn(
            List.of(
                entry("implicit", null, null, now.minusSeconds(20), now),
                entry("root", null, 5, now, null),
                entry("child", "root", 8, null, now.minusSeconds(1))));

    NavigationSnapshot result = service.list("alice");

    assertThat(result.favorites())
        .extracting(item -> item.id())
        .containsExactly("root", "implicit");
    assertThat(result.recent()).extracting(item -> item.id()).containsExactly("implicit", "child");
    assertThat(result.favorites().get(0).position()).isZero();
    assertThat(result.favorites().get(1).position()).isEqualTo(1);
    assertThat(result.recent().get(1).parentId()).isEqualTo("root");
    assertThat(result.recent().get(1).position()).isZero();
    assertThat(result.recent().get(0).revision()).isEqualTo(7);
    verify(repository, never()).lockOwner("alice");
  }

  @Test
  void recentKeepsTwentyMostRecentVisitsWithoutTruncatingFavorites() {
    List<NavigationStateEntry> entries = new ArrayList<>();
    for (int index = 0; index < 25; index++) {
      entries.add(entry("doc-" + index, null, null, now, now.minusSeconds(index)));
    }
    when(repository.listActive("alice", 10_001)).thenReturn(entries);

    NavigationSnapshot result = service.list("alice");

    assertThat(result.favorites()).hasSize(25);
    assertThat(result.recent()).hasSize(20);
    assertThat(result.recent().getLast().id()).isEqualTo("doc-19");
  }

  @Test
  void favoriteAndVisitSerializeWithTrashAndOnlyPatchTheirOwnState() {
    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.favorite("alice", "doc", now)).thenReturn(true);
    when(repository.favorite("alice", "doc", null)).thenReturn(true);
    when(repository.visit("alice", "doc", now)).thenReturn(true);

    service.favorite("alice", "doc", true);
    assertThat(service.visit("alice", "doc")).isEqualTo(now);
    service.favorite("alice", "doc", false);

    InOrder order = inOrder(repository);
    order.verify(repository).lockOwner("alice");
    order.verify(repository).favorite("alice", "doc", now);
    order.verify(repository).lockOwner("alice");
    order.verify(repository).visit("alice", "doc", now);
    order.verify(repository).lockOwner("alice");
    order.verify(repository).favorite("alice", "doc", null);
  }

  @Test
  void missingOwnerOrInactiveDocumentCannotWriteAndStorageFailureIsNotSuccess() {
    when(repository.lockOwner("missing")).thenReturn(false);
    assertThatThrownBy(() -> service.favorite("missing", "doc", true))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    verify(repository, never()).favorite("missing", "doc", now);

    when(repository.lockOwner("alice")).thenReturn(true);
    when(repository.visit("alice", "foreign-or-trashed", now)).thenReturn(false);
    assertThatThrownBy(() -> service.visit("alice", "foreign-or-trashed"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    when(repository.favorite("alice", "doc", now))
        .thenThrow(new IllegalStateException("unavailable"));
    assertThatThrownBy(() -> service.favorite("alice", "doc", true))
        .isInstanceOf(IllegalStateException.class);
  }

  @Test
  void controllerUsesTrustedOwnerAndExplicitNullsInUnifiedJson() {
    CurrentActor actor = mock(CurrentActor.class);
    when(actor.requireUserId()).thenReturn("alice");
    when(repository.listActive("alice", 10_001))
        .thenReturn(List.of(entry("root", null, null, now, null)));
    NavigationStateController controller = new NavigationStateController(service, actor);

    String json = JsonUtils.toJson(controller.list());

    assertThat(json).contains("\"code\":\"success\"", "\"parentId\":null", "\"visitedAt\":null");
    assertThat(json).contains("\"recent\":[]", "\"position\":0");
    assertThatThrownBy(() -> JsonUtils.fromJson("{}", FavoriteRequest.class))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(() -> JsonUtils.fromJson("{\"favorite\":null}", FavoriteRequest.class))
        .isInstanceOf(RuntimeException.class);
    verify(repository, never()).listActive("someone-else", 10_001);
  }

  private NavigationStateEntry entry(
      String id, String parentId, Integer position, Instant favoritedAt, Instant visitedAt) {
    return new NavigationStateEntry(
        id, "标题" + id, 7, now, parentId, position, favoritedAt, visitedAt);
  }
}
