package com.donts.backend.asset.interfaces.http;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.http.SecurityHttpHeaders;
import com.donts.backend.identity.api.CurrentActor;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/assets")
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
public class AssetController {
  /**
   * 附件公开用例入口，不允许 HTTP 直接访问桶或内部对象键。
   */
  private final AssetApi assets;

  /**
   * 从服务端会话取得的可信上传与读取归属。
   */
  private final CurrentActor actor;

  @GetMapping("/{id}")
  public ApiResponse<AssetView> get(@PathVariable String id) {
    AssetView asset = assets.get(actor.requireUserId(), id);
    return ApiResponse.success(asset);
  }

  @GetMapping("/{id}/content")
  public void content(@PathVariable String id, HttpServletResponse response) throws IOException {
    // 先完成归属与完整性检查再提交响应；二进制内容是业务 JSON 包装的明确例外。
    AssetDownload download = assets.read(actor.requireUserId(), id);
    byte[] bytes = download.bytes();
    response.setContentType(MediaType.APPLICATION_OCTET_STREAM_VALUE);
    response.setContentLengthLong(bytes.length);
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    response.setHeader(SecurityHttpHeaders.X_CONTENT_TYPE_OPTIONS, SecurityHttpHeaders.NOSNIFF);
    ContentDisposition disposition =
        ContentDisposition.attachment()
            .filename(download.metadata().fileName(), StandardCharsets.UTF_8)
            .build();
    response.setHeader(HttpHeaders.CONTENT_DISPOSITION, disposition.toString());
    response.getOutputStream().write(bytes);
  }
}
