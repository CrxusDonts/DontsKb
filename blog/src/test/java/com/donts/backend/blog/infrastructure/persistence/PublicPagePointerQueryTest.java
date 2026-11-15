package com.donts.backend.blog.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

class PublicPagePointerQueryTest {
  @Test
  void accessQueryChecksCurrentPointersWithoutReadingSnapshot() {
    var configuration = new Configuration();
    configuration.addMapper(PublishingMapper.class);
    var statement =
        configuration.getMappedStatement(PublishingMapper.class.getName() + ".publicPageExists");
    var parameters = new HashMap<String, Object>();
    parameters.put("site", "site");
    parameters.put("slug", "article");
    String article = statement.getBoundSql(parameters).getSql();
    assertThat(article)
        .contains(
            "s.current_version_id",
            "sv.site_id=s.id",
            "sv.owner_id=s.owner_id",
            "p.current_version_id",
            "p.fixed_slug",
            "pv.owner_id=s.owner_id")
        .doesNotContain("snapshot");
    parameters.put("slug", null);
    String site = statement.getBoundSql(parameters).getSql();
    assertThat(site)
        .contains("s.current_version_id")
        .doesNotContain("publishing_posts", "snapshot");
  }
}
