package com.donts.backend.identity.interfaces.http.preferences;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.identity.application.preferences.PreferencesService;
import com.donts.backend.identity.domain.preferences.model.Preferences;
import com.donts.backend.identity.interfaces.http.preferences.dto.PatchPreferencesRequest;
import com.donts.backend.identity.interfaces.http.preferences.dto.PreferencesResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/settings/preferences")
@RequiredArgsConstructor
public class PreferencesController {
  /** 账号通用偏好用例，不承接 Agent 或本机面板配置。 */
  private final PreferencesService preferences;

  /** 会话中的可信账号，不接受请求自报 owner。 */
  private final CurrentActor actor;

  @GetMapping
  public ApiResponse<PreferencesResponse> get() {
    Preferences result = preferences.get(actor.requireUserId());
    return ApiResponse.success(response(result));
  }

  @PatchMapping
  public ApiResponse<PreferencesResponse> patch(@RequestBody PatchPreferencesRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Preferences result =
        preferences.patch(
            ownerId, request.getTheme(), request.getDocumentFont(), request.getDocumentWidth());
    return ApiResponse.success(response(result));
  }

  private PreferencesResponse response(Preferences value) {
    return new PreferencesResponse(
        value.theme().getCode(), value.documentFont().getCode(), value.documentWidth().getCode());
  }
}
