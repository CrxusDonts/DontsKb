package com.donts.backend.bootstrap;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;

class MigrationBaselineContractTest {
  private static final Pattern CREATE_TABLE = Pattern.compile("(?m)^CREATE TABLE public\\.");
  private static final Pattern CREATE_VIEW = Pattern.compile("(?m)^CREATE VIEW public\\.");

  @Test
  void packagesOnlyTheConsolidatedSingleFile81TableBaseline() throws Exception {
    var resources =
        new PathMatchingResourcePatternResolver().getResources("classpath*:db/migration/V*__*.sql");
    assertThat(resources)
        .extracting(resource -> resource.getFilename())
        .containsExactly("V1__initial_schema.sql");

    String sql = resources[0].getContentAsString(StandardCharsets.UTF_8);
    assertThat(countMatches(CREATE_TABLE, sql)).isEqualTo(81);
    assertThat(countMatches(CREATE_VIEW, sql)).isEqualTo(8);
    assertThat(sql)
        .contains("CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;")
        .contains("IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector')")
        .doesNotContain("SET transaction_timeout")
        .doesNotContain("\\restrict");
  }

  private static int countMatches(Pattern pattern, String input) {
    int count = 0;
    Matcher matcher = pattern.matcher(input);
    while (matcher.find()) {
      count++;
    }
    return count;
  }
}
