package com.donts.backend;

import java.util.Arrays;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.ConfigurableApplicationContext;

@SpringBootApplication
public class DontsBackendApplication {
  public static void main(String[] args) {
    // 初始化账号使用同一套迁移和依赖配置，但不启动 Web 端口。
    boolean initializing =
        Arrays.stream(args).anyMatch(argument -> argument.startsWith("--backend.initialize-user="));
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
