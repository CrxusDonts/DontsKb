package com.donts.backend.asset.interfaces.http;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.application.upload.DirectUploadService;
import com.donts.backend.asset.application.upload.dto.AssetUploadInput;
import com.donts.backend.asset.application.upload.dto.AssetUploadTicket;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.http.SecurityHttpHeaders;
import com.donts.backend.identity.api.CurrentActor;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/assets/uploads")
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
public class DirectUploadController {
  /**
   * 直传会话用例，HTTP 不接收原始对象字节。
   */
  private final DirectUploadService uploads;

  /**
   * 可信会话身份，所有上传操作都限定本人。
   */
  private final CurrentActor actor;

  @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
  public ApiResponse<AssetUploadTicket> prepare(
      @RequestBody AssetUploadInput input, HttpServletResponse response) {
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    AssetUploadTicket ticket = uploads.prepare(actor.requireUserId(), input);
    response.setStatus(HttpServletResponse.SC_CREATED);
    response.setHeader(HttpHeaders.LOCATION, "/api/v1/assets/uploads/" + ticket.asset().id());
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    return ApiResponse.success(ticket);
  }

  @GetMapping("/{id}")
  public ApiResponse<AssetUploadTicket> get(@PathVariable String id, HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    AssetUploadTicket ticket = uploads.get(actor.requireUserId(), id);
    return ApiResponse.success(ticket);
  }

  @PostMapping("/{id}/complete")
  public ApiResponse<AssetView> complete(@PathVariable String id, HttpServletResponse response) {
    AssetView asset = uploads.complete(actor.requireUserId(), id);
    response.setStatus(HttpServletResponse.SC_CREATED);
    response.setHeader(HttpHeaders.LOCATION, "/api/v1/assets/" + asset.id());
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    return ApiResponse.success(asset);
  }
}
