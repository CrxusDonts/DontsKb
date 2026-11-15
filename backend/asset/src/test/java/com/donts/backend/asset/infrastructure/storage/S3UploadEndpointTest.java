package com.donts.backend.asset.infrastructure.storage;

import static org.assertj.core.api.Assertions.*;

import org.junit.jupiter.api.Test;

class S3UploadEndpointTest {
  @Test
  void publicUploadEndpointIsIndependentFromInternalContainerEndpoint() {
    S3StorageProperties properties = properties("http://seaweedfs:8333");
    properties.setUploadEndpoint("https://uploads.example.test");
    assertThat(properties.validatedEndpoint().getHost()).isEqualTo("seaweedfs");
    assertThat(properties.validatedUploadEndpoint().getHost()).isEqualTo("uploads.example.test");
  }

  @Test
  void uploadEndpointDefaultsToLocalEndpointAndPermitsLoopbackHttp() {
    for (String endpoint :
        new String[] {"http://localhost:19000", "http://127.0.0.1:19000", "http://[::1]:19000"}) {
      S3StorageProperties properties = properties(endpoint);
      assertThat(properties.validatedUploadEndpoint().getScheme()).isEqualTo("http");
      assertThat(properties.validatedUploadEndpoint().getPort()).isEqualTo(19000);
    }
  }

  @Test
  void browserEndpointRejectsPublicHttpAndSensitiveOrAmbiguousUrisWithoutEchoingInput() {
    for (String endpoint :
        new String[] {
          "http://uploads.example.test",
          "http://seaweedfs:8333",
          "http://127.256.0.1:19000",
          "https://test-access:test-secret@uploads.example.test",
          "https://uploads.example.test/path",
          "https://uploads.example.test?secret=test-secret",
          "https://uploads.example.test#test-secret",
          "bad test-secret"
        }) {
      S3StorageProperties properties = properties("http://localhost:19000");
      properties.setUploadEndpoint(endpoint);
      assertThatThrownBy(properties::validatedUploadEndpoint)
          .isInstanceOf(IllegalStateException.class)
          .hasMessageNotContaining("test-secret");
    }
  }

  @Test
  void defaultPublicUploadEndpointMustAlsoUseHttps() {
    S3StorageProperties properties = properties("http://storage.example.test");
    assertThat(properties.validatedEndpoint().getScheme()).isEqualTo("http");
    assertThatThrownBy(properties::validatedUploadEndpoint)
        .isInstanceOf(IllegalStateException.class);
  }

  private S3StorageProperties properties(String endpoint) {
    S3StorageProperties properties = new S3StorageProperties();
    properties.setEndpoint(endpoint);
    properties.setBucket("private-assets");
    properties.setAccessKey("test-access");
    properties.setSecretKey("test-secret");
    return properties;
  }
}
