package com.donts.backend.configuration;

import com.donts.backend.blog.api.PublicBlogPaths;
import com.donts.backend.common.http.SecurityHttpHeaders;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.identity.api.IdentityApi;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Clock;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
@Slf4j
public class BackendConfiguration {
  /**
   * 需要统一挂载认证与安全响应头拦截器的业务接口前缀。
   */
  private static final String API_PATH_PATTERN = "/api/**";

  /**
   * 密码登录入口路径，匿名可调用以换取会话。
   */
  private static final String LOGIN_PATH = "/api/v1/auth/login";

  /**
   * 退出登录入口路径，不触发会话滑动续期。
   */
  private static final String LOGOUT_PATH = "/api/v1/auth/logout";

  /**
   * 设备授权握手触发路径。
   */
  private static final String DEVICE_AUTHORIZE_PATH = "/api/v1/auth/device/authorize";

  /**
   * 设备授权令牌轮询路径。
   */
  private static final String DEVICE_TOKEN_PATH = "/api/v1/auth/device/token";

  /**
   * 启动时用于触发首账号初始化的配置键名。
   */
  private static final String INITIALIZE_USER_PROPERTY = "backend.initialize-user";

  /**
   * 首账号初始化密码读取的环境变量名。
   */
  private static final String INITIAL_PASSWORD_ENV = "BACKEND_INITIAL_PASSWORD";

  @Bean
  Clock businessClock() {
    return Clock.systemUTC();
  }

  @Bean
  PasswordEncoder passwordEncoder() {
    return new BCryptPasswordEncoder(12);
  }

  @Bean
  WebMvcConfigurer authentication(CurrentActor actor, IdentityApi identity) {
    return new WebMvcConfigurer() {
      @Override
      public void addInterceptors(InterceptorRegistry registry) {
        registry
            .addInterceptor(
                new HandlerInterceptor() {
                  @Override
                  public boolean preHandle(
                      HttpServletRequest request, HttpServletResponse response, Object handler) {
                    response.setHeader(
                        HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
                    response.setHeader(
                        SecurityHttpHeaders.X_CONTENT_TYPE_OPTIONS, SecurityHttpHeaders.NOSNIFF);
                    // 仅显式公开博客读取可匿名；所有发布管理和其他业务继续要求可信会话。
                    String method = request.getMethod();
                    String path = request.getServletPath();
                    boolean publicRead =
                        (HttpMethod.GET.matches(method) || HttpMethod.HEAD.matches(method))
                            && (path.startsWith(PublicBlogPaths.PUBLIC_BLOG_API_PREFIX)
                                || path.startsWith(PublicBlogPaths.PUBLIC_SHARE_API_PREFIX));
                    boolean deviceHandshake =
                        HttpMethod.POST.matches(method)
                            && (DEVICE_AUTHORIZE_PATH.equals(path)
                                || DEVICE_TOKEN_PATH.equals(path));
                    if (!publicRead
                        && !deviceHandshake
                        && !oauthCallback(request.getMethod(), path)) {
                      actor.requireUserId();
                      if (!LOGOUT_PATH.equals(path)) {
                        identity
                            .renewCurrentSessionIfNeeded()
                            .ifPresent(
                                expiresAt ->
                                    response.setHeader(
                                        SecurityHttpHeaders.X_SESSION_EXPIRES_AT,
                                        expiresAt.toString()));
                      }
                    }
                    return true;
                  }
                })
            .addPathPatterns(API_PATH_PATTERN)
            .excludePathPatterns(LOGIN_PATH);
      }
    };
  }

  private static boolean oauthCallback(String method, String path) {
    return "GET".equals(method) && "/api/v1/agent/mcp/oauth/callback".equals(path);
  }

  @Bean
  @ConditionalOnProperty(name = INITIALIZE_USER_PROPERTY)
  ApplicationRunner initializeAccount(IdentityApi identity, Environment environment) {
    return arguments -> {
      // 密码只从进程环境读取，不进入启动参数、配置文件和日志。
      String username = environment.getRequiredProperty(INITIALIZE_USER_PROPERTY);
      String password = System.getenv(INITIAL_PASSWORD_ENV);
      identity.initialize(username, password);
      log.info("账号初始化完成；已有账号不会被覆盖。");
    };
  }
}
