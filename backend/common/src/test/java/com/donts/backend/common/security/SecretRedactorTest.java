package com.donts.backend.common.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import java.util.List;
import org.junit.jupiter.api.Test;

class SecretRedactorTest {

  private static String sample(String prefix, String body) {
    return prefix + body;
  }

  @Test
  void redactsAllStructuredProviderTokensAndPrivateKeys() {
    List<String> secrets =
        List.of(
            sample("sk-", "AbCdEfGhIjKlMnOpQrStUvWxYz012345"),
            sample("sk-proj-", "aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789"),
            sample("sk-svcacct-", "1234567890abcdefGHIJKL"),
            sample("sk-admin-", "9876543210fedcbaXYZ123"),
            sample("sk-ant-api03-", "AbCdEf1234567890GhIjKlMnOpQrStUv"),
            sample("sk-or-v1-", "0123456789abcdef".repeat(4)),
            sample("sk-", "secret-value-1234"),
            sample("pk-lf-", "550e8400-e29b-41d4-a716-446655440000"),
            sample("sk-lf-", "87654321-bbbb"),
            sample("AIza", "SyDummyKeyValue1234567890123456"),
            sample("AIza", "SyFakeKeyValue99999999999"),
            sample("e2b_", "9f8e7d6c5b4a32109f8e7d6c5b4a32109f8e7d6c"),
            sample("e2b_", "test_token_12345"),
            sample("tvly-dev-", "aB3dE5fG7hI9jK1lM3nO5pQ7"),
            sample("tvly-prod-", "9876543210abcdef123456"),
            sample("tvly-", "test-key-12345"),
            sample("ghp_", "1234567890abcdefABCDEF1234567890ab"),
            sample("github_pat_", "11ABCDEF0123456789_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789"),
            sample("AKIA", "IOSFODNN7EXAMPLE"),
            sample(
                "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.",
                "eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkFsaWNlIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c"));

    for (String secret : secrets) {
      String input = "prefix " + secret + " suffix.";
      String redacted = SecretRedactor.redact(input);
      assertThat(redacted)
          .as("secret should be redacted: %s", secret)
          .isEqualTo("prefix [redacted] suffix.");
      assertThat(SecretRedactor.containsSecret(input))
          .as("secret should be detected: %s", secret)
          .isTrue();
      assertThat(SecretRedactor.containsSecret(redacted))
          .as("redacted output should not still trigger containsSecret: %s", redacted)
          .isFalse();
    }

    String pemHeader = "-----BEGIN " + "RSA PRIVATE KEY-----";
    String pemFooter = "-----END " + "RSA PRIVATE KEY-----";
    String pemWithContext =
        "before " + pemHeader + "\nMIIEpAIBAAKCAQEA123456\n" + pemFooter + " after";
    assertThat(SecretRedactor.redact(pemWithContext)).isEqualTo("before [redacted] after");
    assertThat(SecretRedactor.containsSecret(pemWithContext)).isTrue();

    String genericPemHeader = "-----BEGIN " + "PRIVATE KEY-----";
    String truncatedPem = genericPemHeader + "\nMIIEpAIBAAKCAQEA";
    assertThat(SecretRedactor.redact(truncatedPem)).isEqualTo("[redacted]");
    assertThat(SecretRedactor.containsSecret(genericPemHeader)).isTrue();
  }

  @Test
  void redactsHeadersBearerQueryParamsUserinfoAndAssignmentsCleanly() {
    String raw =
        "400 INVALID_ARGUMENT Basic authentication failed "
            + "Authorization: Bearer secret-jwt-token, "
            + "Authorization: Basic cGstbGYtMTIzNDpzay1sZi01Njc4, "
            + "Proxy-Authorization: Basic dXNlcjpwYXNzMTIz, "
            + "X-Proxy-Authorization: Bearer proxy-secret-999, "
            + "X-Goog-Api-Key: custom-google-value, "
            + "X-Api-Key=custom-api-value, "
            + "Bearer standalone-bearer-xyz, "
            + "{\"apiKey\":\"json-secret-value\",\"access_token\":\"tok-999\",\"refresh_token\":\"ref-888\"}, "
            + "password=private-pass, secret='single-quoted', cookie=sid_12345, "
            + "https://alice:hunter2@example.test/v1?key=query-key&token=query-tok&sig=abc123&X-Amz-Signature=amz99&X-Goog-Credential=goog88&foo=bar&design=clean&assign=alice";

    String scrubbed = SecretRedactor.redact(raw);

    assertThat(scrubbed)
        .contains(
            "400 INVALID_ARGUMENT Basic authentication failed",
            "\"apiKey\":\"[redacted]\"",
            "\"access_token\":\"[redacted]\"",
            "\"refresh_token\":\"[redacted]\"",
            "secret='[redacted]'",
            "https://[redacted]@example.test/v1?key=[redacted]&token=[redacted]&sig=[redacted]&X-Amz-Signature=[redacted]&X-Goog-Credential=[redacted]&foo=bar&design=clean&assign=alice")
        .doesNotContain(
            "secret-jwt-token",
            "cGstbGYtMTIzNDpzay1sZi01Njc4",
            "dXNlcjpwYXNzMTIz",
            "proxy-secret-999",
            "custom-google-value",
            "custom-api-value",
            "standalone-bearer-xyz",
            "json-secret-value",
            "tok-999",
            "ref-888",
            "private-pass",
            "single-quoted",
            "sid_12345",
            "hunter2",
            "query-key",
            "query-tok",
            "abc123",
            "amz99",
            "goog88");
    assertThat(SecretRedactor.redact(scrubbed)).isEqualTo(scrubbed);
    assertThat(SecretRedactor.containsSecret(scrubbed)).isFalse();
  }

  @Test
  void masksExactKnownSecretsLongestFirstAndIgnoresShortOrBlankEntries() {
    String text = "error with runtime-secret-value-extended and runtime-secret-value and short";
    List<String> known =
        java.util.Arrays.asList(
            null,
            "",
            "   ",
            "short",
            "1234567",
            "runtime-secret-value",
            "runtime-secret-value-extended");

    String masked = SecretRedactor.redact(text, known);

    assertThat(masked).isEqualTo("error with [redacted] and [redacted] and short");

    String regexMeta = "leak p@ss$w0rd+[42]* here";
    assertThat(SecretRedactor.redact(regexMeta, List.of("p@ss$w0rd+[42]*")))
        .isEqualTo("leak [redacted] here");
  }

  @Test
  void producesZeroFalsePositivesOnBenignIdentifiersAndLowEntropyPlaceholders() {
    List<String> benignInputs =
        List.of(
            "mermaid_unverified_e2b_unavailable",
            "mermaid_unverified_e2b_not_configured",
            "e2b_unavailable",
            "e2b_not_configured",
            "e2b_sandbox_verification_unavailable",
            "token_limit",
            "token_limit=4096",
            "max_tokens: 8192",
            "key_not_found",
            "task-manager",
            "disk-cache",
            "mask-rcnn",
            "desk-lamp",
            "sk-aaaaaaaaaaaaaaaaaaaa",
            "e2b_0000000000000000",
            "AKIAAAAAAAAAAAAAAAAA",
            "https://example.test/docs?design=clean&assign=alice&monkey=banana&page=2",
            "喜欢中文简洁回答，写技术博客按场景到实现递进");

    for (String benign : benignInputs) {
      assertThat(SecretRedactor.redact(benign))
          .as("benign text must remain unchanged: %s", benign)
          .isEqualTo(benign);
      assertThat(SecretRedactor.containsSecret(benign))
          .as("benign text must not be flagged as secret: %s", benign)
          .isFalse();
    }
  }

  @Test
  void containsSecretDetectsConversationalChineseAndEnglishCredentials() {
    for (String sensitive :
        List.of(
            "记住我的登录密码是示例口令",
            "记住我的验证码：123456",
            "我的密钥=my-secret-value",
            "令牌为abc98765",
            "Please remember my API key is demo-test-value",
            "password=private",
            "sk-proj-sensitive",
            "https://example.com/a?X-Amz-Signature=abc")) {
      assertThat(SecretRedactor.containsSecret(sensitive))
          .as("should detect secret: %s", sensitive)
          .isTrue();
    }
    assertThat(SecretRedactor.containsSecret(null)).isFalse();
    assertThat(SecretRedactor.containsSecret("   ")).isFalse();
    assertThat(SecretRedactor.redact(null)).isEmpty();
  }

  @Test
  void computesExactShannonEntropy() {
    assertThat(SecretRedactor.shannonEntropy(null)).isEqualTo(0.0);
    assertThat(SecretRedactor.shannonEntropy("")).isEqualTo(0.0);
    assertThat(SecretRedactor.shannonEntropy("aaaaaaaaaa")).isEqualTo(0.0);
    assertThat(SecretRedactor.shannonEntropy("abababab")).isCloseTo(1.0, within(1e-9));
    assertThat(SecretRedactor.shannonEntropy("0123456789abcdef")).isCloseTo(4.0, within(1e-9));
  }
}
