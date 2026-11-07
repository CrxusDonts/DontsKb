package com.donts.backend.asset.interfaces.http;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.multipart.MultipartHttpServletRequest;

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

  @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  public ApiResponse<AssetView> upload(
      @RequestParam("file") MultipartFile file,
      MultipartHttpServletRequest request,
      HttpServletResponse response)
      throws IOException {
    String ownerId = actor.requireUserId();
    if (request.getMultiFileMap().size() != 1
        || request.getFiles("file").size() != 1
        || !request.getParameterMap().isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (file.getSize() > Asset.MAX_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    byte[] bytes;
    try (InputStream stream = file.getInputStream()) {
      bytes = stream.readNBytes(Asset.MAX_BYTES + 1);
    }
    if (bytes.length > Asset.MAX_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    if (bytes.length != file.getSize()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    AssetView uploaded =
        assets.upload(ownerId, file.getOriginalFilename(), file.getContentType(), bytes);
    response.setStatus(HttpServletResponse.SC_CREATED);
    response.setHeader(HttpHeaders.LOCATION, "/api/v1/assets/" + uploaded.id());
    response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    return ApiResponse.success(uploaded);
  }

  @GetMapping("/{id}")
  public ApiResponse<AssetView> get(@PathVariable String id) {
    return ApiResponse.success(assets.get(actor.requireUserId(), id));
  }

  @GetMapping("/{id}/content")
  public void content(@PathVariable String id, HttpServletResponse response) throws IOException {
    // 先完成归属与完整性检查再提交响应；二进制内容是业务 JSON 包装的明确例外。
    AssetDownload download = assets.read(actor.requireUserId(), id);
    byte[] bytes = download.bytes();
    response.setContentType(MediaType.APPLICATION_OCTET_STREAM_VALUE);
    response.setContentLengthLong(bytes.length);
    response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader(
        "Content-Disposition",
        ContentDisposition.attachment()
            .filename(download.metadata().fileName(), StandardCharsets.UTF_8)
            .build()
            .toString());
    response.getOutputStream().write(bytes);
  }
}
