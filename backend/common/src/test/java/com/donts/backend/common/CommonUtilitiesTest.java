package com.donts.backend.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.common.digest.DigestUtils;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.search.SearchQueryText;
import com.donts.backend.common.sql.SqlPatterns;
import com.donts.backend.common.validation.UuidValidator;
import java.security.MessageDigest;
import org.junit.jupiter.api.Test;

class CommonUtilitiesTest {
  @Test
  void digestUtilsComputesExpectedSha256Hex() {
    assertThat(DigestUtils.sha256Hex("abc"))
        .isEqualTo("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    MessageDigest streaming = DigestUtils.newSha256();
    streaming.update("a".getBytes());
    streaming.update("bc".getBytes());
    assertThat(DigestUtils.hex(streaming))
        .isEqualTo("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  }

  @Test
  void uuidValidatorRejectsShortAndNonCanonicalFormats() {
    assertThat(UuidValidator.isCanonical("1-2-3-4-5")).isFalse();
    assertThat(UuidValidator.isCanonical(null)).isFalse();
    assertThat(UuidValidator.requireCanonical("AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"))
        .isEqualTo("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    assertThatThrownBy(() -> UuidValidator.requireCanonical("1-2-3-4-5"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThatThrownBy(
            () -> UuidValidator.requireCanonicalLowercase("AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }

  @Test
  void sqlPatternsEscapesLikeWildcardsAndLowercases() {
    assertThat(SqlPatterns.containsLike("A\\B%C_d")).isEqualTo("%a\\\\b\\%c\\_d%");
  }

  @Test
  void searchQueryTextNormalizesAndRejectsControlOrSurrogateChars() {
    assertThat(SearchQueryText.normalize("  hello 世界  ")).isEqualTo("hello 世界");
    assertThatThrownBy(() -> SearchQueryText.normalize("   "))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThatThrownBy(() -> SearchQueryText.normalize("bad\u0000text"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThatThrownBy(() -> SearchQueryText.normalize("a".repeat(201)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThatThrownBy(() -> SearchQueryText.normalize("bad\uD800pair"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }
}
