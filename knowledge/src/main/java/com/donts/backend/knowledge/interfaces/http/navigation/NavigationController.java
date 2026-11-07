package com.donts.backend.knowledge.interfaces.http.navigation;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.navigation.NavigationService;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.interfaces.http.navigation.dto.DocumentTreeNode;
import com.donts.backend.knowledge.interfaces.http.navigation.dto.MoveDocumentRequest;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/document-tree")
@RequiredArgsConstructor
public class NavigationController {
  /**
   * 页面树读取与移动的事务用例入口。
   */
  private final NavigationService navigation;

  /**
   * 服务端会话提供的可信身份，不接受请求自报归属。
   */
  private final CurrentActor actor;

  @GetMapping
  public ApiResponse<List<DocumentTreeNode>> list() {
    return ApiResponse.success(treeNodes(navigation.list(actor.requireUserId())));
  }

  @PutMapping("/{id}/position")
  public ApiResponse<List<DocumentTreeNode>> move(
      @PathVariable String id, @RequestBody MoveDocumentRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(
        treeNodes(navigation.move(ownerId, id, request.parentId(), request.position())));
  }

  private List<DocumentTreeNode> treeNodes(List<NavigationNode> nodes) {
    return nodes.stream()
        .map(
            node -> new DocumentTreeNode(node.id(), node.title(), node.parentId(), node.position()))
        .toList();
  }
}
