package com.donts.backend.knowledge.interfaces.http.navigationstate;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.navigationstate.NavigationStateService;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationItem;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationSnapshot;
import com.donts.backend.knowledge.interfaces.http.navigationstate.dto.FavoriteReceipt;
import com.donts.backend.knowledge.interfaces.http.navigationstate.dto.FavoriteRequest;
import com.donts.backend.knowledge.interfaces.http.navigationstate.dto.NavigationItemResponse;
import com.donts.backend.knowledge.interfaces.http.navigationstate.dto.NavigationResponse;
import com.donts.backend.knowledge.interfaces.http.navigationstate.dto.VisitReceipt;
import java.time.Instant;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequiredArgsConstructor
public class NavigationStateController {
  /**
   * 收藏和最近访问的事务用例。
   */
  private final NavigationStateService navigation;

  /**
   * 会话中的可信账号，不接收请求自报的归属。
   */
  private final CurrentActor actor;

  @GetMapping("/api/v1/navigation")
  public ApiResponse<NavigationResponse> list() {
    NavigationSnapshot snapshot = navigation.list(actor.requireUserId());
    return ApiResponse.success(
        new NavigationResponse(items(snapshot.favorites()), items(snapshot.recent())));
  }

  @PutMapping("/api/v1/documents/{id}/favorite")
  public ApiResponse<FavoriteReceipt> favorite(
      @PathVariable String id, @RequestBody FavoriteRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    navigation.favorite(ownerId, id, request.favorite());
    return ApiResponse.success(new FavoriteReceipt(id, request.favorite()));
  }

  @PostMapping("/api/v1/documents/{id}/visit")
  public ApiResponse<VisitReceipt> visit(@PathVariable String id) {
    Instant visitedAt = navigation.visit(actor.requireUserId(), id);
    return ApiResponse.success(new VisitReceipt(id, visitedAt));
  }

  private List<NavigationItemResponse> items(List<NavigationItem> items) {
    return items.stream()
        .map(
            item ->
                new NavigationItemResponse(
                    item.id(),
                    item.title(),
                    item.revision(),
                    item.updatedAt(),
                    item.parentId(),
                    item.position(),
                    item.visitedAt()))
        .toList();
  }
}
