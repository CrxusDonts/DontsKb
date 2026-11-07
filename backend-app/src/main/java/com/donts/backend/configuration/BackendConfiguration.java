package com.donts.backend.configuration;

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
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
@Slf4j
public class BackendConfiguration {
  @Bean
  Clock businessClock() {
    return Clock.systemUTC();
  }

  @Bean
  PasswordEncoder passwordEncoder() {
    return new BCryptPasswordEncoder(12);
  }

  @Bean
  WebMvcConfigurer authentication(CurrentActor actor) {
    return new WebMvcConfigurer() {
      @Override
      public void addInterceptors(InterceptorRegistry registry) {
        registry
            .addInterceptor(
                new HandlerInterceptor() {
                  @Override
                  public boolean preHandle(
                      HttpServletRequest request, HttpServletResponse response, Object handler) {
                    response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
                    response.setHeader("X-Content-Type-Options", "nosniff");
                    // 仅显式公开博客读取可匿名；所有发布管理和其他业务继续要求可信会话。
                    boolean publicRead =
                        (request.getMethod().equals("GET") || request.getMethod().equals("HEAD"))
                            && request.getServletPath().startsWith("/api/v1/public/blog/");
                    boolean deviceHandshake =
                        request.getMethod().equals("POST")
                            && (request.getServletPath().equals("/api/v1/auth/device/authorize")
                                || request.getServletPath().equals("/api/v1/auth/device/token"));
                    if (!publicRead && !deviceHandshake) {
                      actor.requireUserId();
                    }
                    return true;
                  }
                })
            .addPathPatterns("/api/**")
            .excludePathPatterns("/api/v1/auth/login");
      }
    };
  }

  @Bean
  @ConditionalOnProperty(name = "backend.initialize-user")
  ApplicationRunner initializeAccount(IdentityApi identity, Environment environment) {
    return arguments -> {
      // 密码只从进程环境读取，不进入启动参数、配置文件和日志。
      String username = environment.getRequiredProperty("backend.initialize-user");
      String password = System.getenv("BACKEND_INITIAL_PASSWORD");
      identity.initialize(username, password);
      log.info("账号初始化完成；已有账号不会被覆盖。");
    };
  }
}
