package com.donts.backend.blog.application.cache;

import java.util.Optional;

public interface BlogPageCache {
  String generation();

  void invalidate();

  Optional<String> get(String key);

  void put(String key, String html);
}
