package com.donts.backend;

import java.util.Arrays;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.ConfigurableApplicationContext;

@SpringBootApplication
public class DontsBackendApplication {
  /**
   * 首账号初始化命令行参数的固定前缀，触发无 Web 端口启动模式。
   */
  private static final String INITIALIZE_USER_ARG_PREFIX = "--backend.initialize-user=";

  public static void main(String[] args) {
    // 初始化账号使用同一套迁移和依赖配置，但不启动 Web 端口。
    boolean initializing =
        Arrays.stream(args).anyMatch(argument -> argument.startsWith(INITIALIZE_USER_ARG_PREFIX));
    SpringApplication application = new SpringApplication(DontsBackendApplication.class);
    if (initializing) {
      application.setWebApplicationType(WebApplicationType.NONE);
    }
    ConfigurableApplicationContext context = application.run(args);
    if (initializing) {
      System.exit(SpringApplication.exit(context));
    }
  }
}
