package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.infrastructure.storage.S3ObjectStorage;
import com.donts.backend.asset.infrastructure.storage.S3StorageProperties;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectResponse;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;

class S3StorageTest {
  @Test
  void objectUploadUsesConfiguredBucketAndConditionalCreation() throws Exception {
    S3Client client = mock(S3Client.class);
    S3ObjectStorage storage = new S3ObjectStorage(client, "private-assets");
    byte[] bytes = {1, 2, 3};
    storage.putNew("objects/server-selected-id", "application/octet-stream", bytes);
    ArgumentCaptor<PutObjectRequest> request = ArgumentCaptor.forClass(PutObjectRequest.class);
    ArgumentCaptor<RequestBody> body = ArgumentCaptor.forClass(RequestBody.class);
    verify(client).putObject(request.capture(), body.capture());
    assertThat(request.getValue().bucket()).isEqualTo("private-assets");
    assertThat(request.getValue().ifNoneMatch()).isEqualTo("*");
    assertThat(request.getValue().key()).isEqualTo("objects/server-selected-id");
    try (InputStream stream = body.getValue().contentStreamProvider().newStream()) {
      assertThat(stream.readAllBytes()).containsExactly(bytes);
    }
  }

  @Test
  void boundedReadRejectsDeclaredAndActualLengthCorruption() {
    S3Client client = mock(S3Client.class);
    S3ObjectStorage storage = new S3ObjectStorage(client, "private-assets");
    when(client.getObject(any(GetObjectRequest.class)))
        .thenReturn(
            new ResponseInputStream<>(
                GetObjectResponse.builder().contentLength(3L).build(),
                new ByteArrayInputStream(new byte[] {1, 2, 3})));
    assertThat(storage.read("objects/id", 3)).containsExactly(new byte[] {1, 2, 3});
    when(client.getObject(any(GetObjectRequest.class)))
        .thenReturn(
            new ResponseInputStream<>(
                GetObjectResponse.builder().contentLength(4L).build(),
                new ByteArrayInputStream(new byte[] {1, 2, 3, 4})));
    assertThatThrownBy(() -> storage.read("objects/id", 3))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INTERNAL_ERROR));
    when(client.getObject(any(GetObjectRequest.class)))
        .thenReturn(
            new ResponseInputStream<>(
                GetObjectResponse.builder().contentLength(3L).build(),
                new ByteArrayInputStream(new byte[] {1, 2, 3, 4})));
    assertThatThrownBy(() -> storage.read("objects/id", 3))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INTERNAL_ERROR));
  }

  @Test
  void previouslyStoredObjectsRemainReadableAboveTheNewUploadLimit() {
    S3Client client = mock(S3Client.class);
    S3ObjectStorage storage = new S3ObjectStorage(client, "private-assets");
    byte[] stored = new byte[7 * 1024 * 1024];
    when(client.getObject(any(GetObjectRequest.class)))
        .thenReturn(
            new ResponseInputStream<>(
                GetObjectResponse.builder().contentLength((long) stored.length).build(),
                new ByteArrayInputStream(stored)));
    assertThat(storage.read("objects/committed-before-budget-change", stored.length))
        .isEqualTo(stored);
  }

  @Test
  void explicitConfigurationRejectsCredentialBearingOrInvalidEndpointsWithoutEchoingThem() {
    S3StorageProperties properties = new S3StorageProperties();
    properties.setBucket("private-assets");
    properties.setAccessKey("test-access");
    properties.setSecretKey("test-secret");
    for (String endpoint :
        new String[] {
          "http://test-access:test-secret@localhost:9000",
          "http://localhost:9000/path",
          "http://localhost:9000?secret=test-secret",
          "bad endpoint test-secret"
        }) {
      properties.setEndpoint(endpoint);
      assertThatThrownBy(properties::validatedEndpoint)
          .isInstanceOf(IllegalStateException.class)
          .hasMessageNotContaining("test-secret");
    }
    properties.setEndpoint("http://localhost:9000");
    assertThat(properties.validatedEndpoint().getHost()).isEqualTo("localhost");
  }
}
