package com.donts.backend.blog.interfaces.http;

import com.donts.backend.common.json.JsonUtils;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/** 使用构建产物的 manifest，避免将打包哈希写死在模板中。 */
@Component("blogAssets")
public class BlogAssets {
  private Map<?, ?> manifest;

  private synchronized Map<?, ?> manifest() {
    if (manifest == null) {
      try {
        ClassPathResource resource =
            new ClassPathResource("static/blog-assets/.vite/manifest.json");
        manifest =
            JsonUtils.fromJson(resource.getContentAsString(StandardCharsets.UTF_8), Map.class);
      } catch (IOException | RuntimeException ex) {
        throw new IllegalStateException("Blog asset manifest is missing or invalid", ex);
      }
    }
    return manifest;
  }

  private Map<?, ?> entry(String name) {
    Object value = manifest().get("src/entries/" + name + ".ts");
    if (!(value instanceof Map<?, ?> map) || !(map.get("file") instanceof String))
      throw new IllegalStateException("Missing blog asset entry: " + name);
    return map;
  }

  public String script(String name) {
    return path((String) entry(name).get("file"));
  }

  public List<String> css() {
    Object value = entry("blog").get("css");
    if (!(value instanceof List<?> list) || list.isEmpty())
      throw new IllegalStateException("Missing blog CSS");
    return list.stream().map(item -> path((String) item)).toList();
  }

  private static String path(String value) {
    if (!value.matches("[A-Za-z0-9_./-]+") || value.contains("..") || value.startsWith("/"))
      throw new IllegalStateException("Invalid blog asset path");
    return "/blog-assets/" + value;
  }
}
