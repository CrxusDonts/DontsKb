package com.donts.backend.asset.infrastructure.storage;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.SignedUpload;
import com.donts.backend.asset.domain.model.UploadedObject;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.core.exception.SdkClientException;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.*;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

class S3DirectUploadStorageTest {
  @Test
  void signatureBindsObjectLengthTypeAndConditionalCreationWithBrowserSafeHeaders() {
    Asset asset =
        Asset.create("owner", "name.txt", "text/plain", new byte[] {1, 2, 3}, Instant.EPOCH);
    try (S3Presigner presigner = presigner()) {
      S3DirectUploadStorage storage =
          new S3DirectUploadStorage(mock(S3Client.class), presigner, "private-assets");
      SignedUpload upload = storage.sign(asset, Duration.ofSeconds(42));
      Map<String, String> query = query(upload.url());
      assertThat(upload.url().getHost()).isEqualTo("uploads.example.test");
      assertThat(upload.url().getPath()).isEqualTo("/private-assets/" + asset.objectKey());
      assertThat(query).containsEntry("X-Amz-Expires", "42");
      assertThat(query.get("X-Amz-SignedHeaders").split(";"))
          .containsExactlyInAnyOrder("host", "content-length", "content-type", "if-none-match");
      assertThat(upload.headers())
          .containsExactlyInAnyOrderEntriesOf(
              Map.of("content-type", "text/plain", "if-none-match", "*"));
    }
  }

  @Test
  void differentDeclaredLengthChangesSignature() {
    Asset first = Asset.create("owner", "name.txt", "text/plain", new byte[] {1}, Instant.EPOCH);
    Asset second =
        new Asset(
            first.id(),
            first.ownerId(),
            first.objectKey(),
            first.fileName(),
            first.contentType(),
            2,
            first.sha256(),
            first.state(),
            first.createdAt());
    try (S3Presigner presigner = presigner()) {
      S3DirectUploadStorage storage =
          new S3DirectUploadStorage(mock(S3Client.class), presigner, "private-assets");
      String firstSignature =
          query(storage.sign(first, Duration.ofMinutes(1)).url()).get("X-Amz-Signature");
      String secondSignature =
          query(storage.sign(second, Duration.ofMinutes(1)).url()).get("X-Amz-Signature");
      assertThat(firstSignature).isNotEqualTo(secondSignature);
    }
  }

  @Test
  void signedUploadDoesNotExposeCapabilitiesAndCopiesHeaders() {
    Map<String, String> headers = new HashMap<>();
    headers.put("content-type", "text/plain");
    SignedUpload upload =
        new SignedUpload(
            URI.create("https://uploads.example.test/?sensitive=signature-value"), headers);
    headers.put("x-secret", "header-secret");
    assertThat(upload.headers()).doesNotContainKey("x-secret");
    assertThat(upload.toString())
        .doesNotContain("signature-value", "text/plain", "uploads.example.test");
  }

  @Test
  void inspectReturnsRemoteMetadata() {
    S3Client client = mock(S3Client.class);
    when(client.headObject(any(HeadObjectRequest.class)))
        .thenAnswer(
            invocation -> {
              HeadObjectRequest request = invocation.getArgument(0);
              return request.bucket().equals("private-assets")
                      && request.key().equals("objects/prepared")
                  ? HeadObjectResponse.builder().contentLength(3L).contentType("text/plain").build()
                  : HeadObjectResponse.builder()
                      .contentLength(0L)
                      .contentType("wrong/type")
                      .build();
            });
    S3DirectUploadStorage storage =
        new S3DirectUploadStorage(client, mock(S3Presigner.class), "private-assets");
    assertThat(storage.inspect("objects/prepared"))
        .isEqualTo(Optional.of(new UploadedObject(3, "text/plain")));
  }

  @Test
  void missingObjectIsEmptyButAuthorizationAndNetworkFailuresRemainDependencyFailures() {
    S3Client client = mock(S3Client.class);
    S3DirectUploadStorage storage =
        new S3DirectUploadStorage(client, mock(S3Presigner.class), "private-assets");
    when(client.headObject(any(HeadObjectRequest.class)))
        .thenThrow(NoSuchKeyException.builder().message("absent").statusCode(404).build());
    assertThat(storage.inspect("objects/absent")).isEmpty();
    when(client.headObject(any(HeadObjectRequest.class)))
        .thenThrow(S3Exception.builder().statusCode(404).build());
    assertThat(storage.inspect("objects/absent")).isEmpty();
    when(client.headObject(any(HeadObjectRequest.class)))
        .thenThrow(S3Exception.builder().statusCode(403).build());
    assertThatThrownBy(() -> storage.inspect("objects/denied"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE));
    when(client.headObject(any(HeadObjectRequest.class)))
        .thenThrow(SdkClientException.create("offline"));
    assertThatThrownBy(() -> storage.inspect("objects/offline"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE));
  }

  private S3Presigner presigner() {
    S3StorageProperties properties = new S3StorageProperties();
    properties.setEndpoint("http://seaweedfs:8333");
    properties.setUploadEndpoint("https://uploads.example.test");
    properties.setBucket("private-assets");
    properties.setAccessKey("test-access");
    properties.setSecretKey("test-secret");
    return new AssetStorageConfiguration().assetS3Presigner(properties);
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
