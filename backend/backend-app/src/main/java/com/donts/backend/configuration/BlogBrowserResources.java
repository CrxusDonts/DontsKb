package com.donts.backend.configuration;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Duration;
import java.util.Arrays;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.resource.PathResourceResolver;

/** 浏览器构建产物随软件打包；公开资源也可由 opaque 预览 iframe 读取。 */
@Configuration
public class BlogBrowserResources implements WebMvcConfigurer {
  @Override
  public void addResourceHandlers(ResourceHandlerRegistry registry) {
    registry
        .addResourceHandler("/blog-assets/assets/**")
        .addResourceLocations("classpath:/static/blog-assets/assets/")
        .setCacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable())
        .resourceChain(true)
        .addResolver(publicFiles());
    registry
        .addResourceHandler("/blog-assets/**")
        .addResourceLocations("classpath:/static/blog-assets/")
        .setCacheControl(CacheControl.noStore())
        .resourceChain(true)
        .addResolver(publicFiles());
  }

  private static PathResourceResolver publicFiles() {
    return new PathResourceResolver() {
      @Override
      protected Resource getResource(String path, Resource location) throws IOException {
        // The Vite manifest is a server-side index, not a browser resource.
        if (Arrays.stream(path.split("/")).anyMatch(segment -> segment.startsWith("."))) {
          return null;
        }
        return super.getResource(path, location);
      }
    };
  }

  @Override
  public void addInterceptors(InterceptorRegistry registry) {
    registry
        .addInterceptor(
            new HandlerInterceptor() {
              @Override
              public boolean preHandle(
                  HttpServletRequest request, HttpServletResponse response, Object handler) {
                response.setHeader("X-Content-Type-Options", "nosniff");
                response.setHeader("Access-Control-Allow-Origin", "*");
                return true;
              }
            })
        .addPathPatterns("/blog-assets/**");
  }
}
