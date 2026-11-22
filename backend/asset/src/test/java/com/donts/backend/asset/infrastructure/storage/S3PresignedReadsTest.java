package com.donts.backend.asset.infrastructure.storage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.core.exception.SdkClientException;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

class S3PresignedReadsTest {
  @Test
  void presignGetGeneratesShortLivedPathStyleReadUriUsingConfiguredPresigner() {
    S3StorageProperties properties = storageProperties();
    AssetStorageConfiguration configuration = new AssetStorageConfiguration();
    try (S3Presigner presigner = configuration.assetS3Presigner(properties)) {
      PresignedReadStorage storage = configuration.assetPresignedReadStorage(presigner, properties);

      URI minUrl = storage.presignGet("objects/first-key", Duration.ofSeconds(1));
      URI sixtySecondsUrl = storage.presignGet("objects/first-key", Duration.ofSeconds(60));
      URI maxUrl = storage.presignGet("objects/second-key", Duration.ofSeconds(120));

      assertThat(sixtySecondsUrl.getHost()).isEqualTo("uploads.example.test");
      assertThat(sixtySecondsUrl.getPath()).isEqualTo("/private-assets/objects/first-key");
      Map<String, String> sixtyQuery = query(sixtySecondsUrl);
      assertThat(sixtyQuery).containsEntry("X-Amz-Expires", "60");
      assertThat(sixtyQuery.get("X-Amz-SignedHeaders").split(";")).containsExactly("host");
      assertThat(query(minUrl)).containsEntry("X-Amz-Expires", "1");
      assertThat(query(maxUrl)).containsEntry("X-Amz-Expires", "120");
      assertThat(sixtyQuery.get("X-Amz-Signature"))
          .isNotEqualTo(query(maxUrl).get("X-Amz-Signature"));
    }
  }

  @Test
  void presignGetRejectsBlankObjectKeyAndOutOfRangeValidityBeforeCallingPresigner() {
    S3Presigner presigner = mock(S3Presigner.class);
    S3PresignedReads storage = new S3PresignedReads(presigner, "private-assets");

    for (String invalidKey : new String[] {null, "", "   "}) {
      assertThatThrownBy(() -> storage.presignGet(invalidKey, Duration.ofSeconds(60)))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    }

    for (Duration invalidValidity :
        new Duration[] {
          null,
          Duration.ZERO,
          Duration.ofSeconds(-1),
          Duration.ofMillis(999),
          Duration.ofSeconds(121),
          Duration.ofSeconds(120, 1)
        }) {
      assertThatThrownBy(() -> storage.presignGet("objects/valid-key", invalidValidity))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    }

    verifyNoInteractions(presigner);
  }

  @Test
  @SuppressWarnings("unchecked")
  void presignGetWrapsSdkExceptionsAsDependencyUnavailableWithoutExposingCauseMessage() {
    S3Presigner presigner = mock(S3Presigner.class);
    S3PresignedReads storage = new S3PresignedReads(presigner, "private-assets");

    SdkClientException clientFailure = SdkClientException.create("presigner-offline-secret");
    when(presigner.presignGetObject(any(Consumer.class))).thenThrow(clientFailure);

    assertThatThrownBy(() -> storage.presignGet("objects/key", Duration.ofSeconds(60)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> {
              assertThat(error.getCode()).isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE);
              assertThat(error.getCause()).isSameAs(clientFailure);
              assertThat(error.getMessage()).doesNotContain("presigner-offline-secret");
            });

    S3Exception s3Failure =
        (S3Exception) S3Exception.builder().statusCode(500).message("s3-error").build();
    when(presigner.presignGetObject(any(Consumer.class))).thenThrow(s3Failure);

    assertThatThrownBy(() -> storage.presignGet("objects/key", Duration.ofSeconds(60)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> {
              assertThat(error.getCode()).isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE);
              assertThat(error.getCause()).isSameAs(s3Failure);
            });
  }

  private S3StorageProperties storageProperties() {
    S3StorageProperties properties = new S3StorageProperties();
    properties.setEndpoint("http://seaweedfs:8333");
    properties.setUploadEndpoint("https://uploads.example.test");
    properties.setBucket("private-assets");
    properties.setAccessKey("test-access");
    properties.setSecretKey("test-secret");
    return properties;
  }

  private Map<String, String> query(URI uri) {
    Map<String, String> result = new HashMap<>();
    for (String pair : uri.getRawQuery().split("&")) {
      String[] parts = pair.split("=", 2);
      result.put(
          URLDecoder.decode(parts[0], StandardCharsets.UTF_8),
          URLDecoder.decode(parts[1], StandardCharsets.UTF_8));
    }
    return result;
  }
}
