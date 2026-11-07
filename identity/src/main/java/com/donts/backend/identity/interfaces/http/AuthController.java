package com.donts.backend.identity.interfaces.http;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.IdentityApi;
import com.donts.backend.identity.interfaces.http.dto.LoginRequest;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
@RequiredArgsConstructor
public class AuthController {
  /** 认证模块公开用例入口。 */
  private final IdentityApi identity;

  @PostMapping("/login")
  public ApiResponse<IdentityApi.LoginResult> login(
      @RequestBody LoginRequest request,
      HttpServletRequest servletRequest,
      HttpServletResponse servletResponse) {
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    servletResponse.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
    return ApiResponse.success(
        identity.login(request.username(), request.password(), servletRequest.getRemoteAddr()));
  }

  @GetMapping("/me")
  public ApiResponse<IdentityApi.UserView> me() {
    return ApiResponse.success(identity.currentUser());
  }

  @PostMapping("/logout")
  public ApiResponse<Void> logout() {
    identity.logout();
    return ApiResponse.success(null);
  }
}
