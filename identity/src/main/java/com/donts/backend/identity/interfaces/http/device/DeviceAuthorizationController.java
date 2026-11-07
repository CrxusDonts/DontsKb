package com.donts.backend.identity.interfaces.http.device;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.identity.api.IdentityApi.LoginResult;
import com.donts.backend.identity.application.device.DeviceAuthorizationService;
import com.donts.backend.identity.application.device.dto.DeviceDecision;
import com.donts.backend.identity.application.device.dto.DeviceGrant;
import com.donts.backend.identity.application.device.dto.DeviceInspection;
import com.donts.backend.identity.application.device.dto.DevicePollResult;
import com.donts.backend.identity.application.device.dto.DeviceSessionView;
import com.donts.backend.identity.interfaces.http.device.dto.DeviceAuthorizationRequest;
import com.donts.backend.identity.interfaces.http.device.dto.DeviceDecisionRequest;
import com.donts.backend.identity.interfaces.http.device.dto.DeviceInspectionRequest;
import com.donts.backend.identity.interfaces.http.device.dto.DeviceTokenRequest;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
@RequiredArgsConstructor
public class DeviceAuthorizationController {
  /** 设备挑战、可信决定和会话撤销的完整用例入口。 */
  private final DeviceAuthorizationService devices;

  /** 只有已登录请求才能决定授权或管理所属设备。 */
  private final CurrentActor actor;

  @PostMapping("/device/authorize")
  public ApiResponse<DeviceGrant> authorize(
      @RequestBody DeviceAuthorizationRequest input, HttpServletRequest request) {
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(devices.authorize(input.displayName(), request.getRemoteAddr()));
  }

  @PostMapping("/device/token")
  public ApiResponse<LoginResult> token(
      @RequestBody DeviceTokenRequest input,
      HttpServletRequest request,
      HttpServletResponse response) {
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    DevicePollResult result = devices.poll(input.deviceCode(), request.getRemoteAddr());
    // 用例事务已提交轮询时间或一次性消费，再将等待状态转为统一HTTP错误。
    if (result.failure() != null) {
      if (result.failure() == ErrorCode.AUTHORIZATION_PENDING
          || result.failure() == ErrorCode.SLOW_DOWN) {
        response.setHeader(HttpHeaders.RETRY_AFTER, "5");
      }
      throw new BusinessException(result.failure());
    }
    return ApiResponse.success(result.credentials());
  }

  @PostMapping("/device/inspect")
  public ApiResponse<DeviceInspection> inspect(@RequestBody DeviceInspectionRequest input) {
    String owner = actor.requireUserId();
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(devices.inspect(owner, input.userCode()));
  }

  @PostMapping("/device/decision")
  public ApiResponse<DeviceDecision> decide(@RequestBody DeviceDecisionRequest input) {
    String owner = actor.requireUserId();
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(devices.decide(owner, input.userCode(), input.decision()));
  }

  @GetMapping("/devices")
  public ApiResponse<PageResult<DeviceSessionView>> list(
      @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int pageSize) {
    return ApiResponse.success(devices.list(actor.requireUserId(), page, pageSize));
  }

  @PostMapping("/devices/{id}/revoke")
  public ApiResponse<Void> revoke(@PathVariable String id) {
    devices.revoke(actor.requireUserId(), id);
    return ApiResponse.success(null);
  }
}
