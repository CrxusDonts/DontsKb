package com.donts.backend.knowledge.interfaces.http.content;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.knowledge.application.content.ContentAssetService;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/documents/{id}/content-assets")
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
public class ContentAssetController {
  /**
   * 活动文档的正文资源快照读取用例。
   */
  private final ContentAssetService contentAssets;

  /**
   * 由服务端会话提供的可信身份，不接受客户端指定账号。
   */
  private final CurrentActor actor;

  @GetMapping
  public ApiResponse<List<AssetView>> list(@PathVariable String id) {
    return ApiResponse.success(contentAssets.list(actor.requireUserId(), id));
  }
}
