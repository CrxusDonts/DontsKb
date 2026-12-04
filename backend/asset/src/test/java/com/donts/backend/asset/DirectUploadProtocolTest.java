package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.application.upload.DirectUploadService;
import com.donts.backend.asset.application.upload.dto.AssetUploadInput;
import com.donts.backend.asset.application.upload.dto.AssetUploadTicket;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.DirectUpload;
import com.donts.backend.asset.domain.model.DirectUploadStatus;
import com.donts.backend.asset.domain.model.SignedUpload;
import com.donts.backend.asset.domain.repository.DirectUploads;
import com.donts.backend.asset.domain.storage.DirectUploadStorage;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.asset.interfaces.http.DirectUploadController;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.CurrentActor;
import java.net.URI;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.JsonNode;

class DirectUploadProtocolTest {
  @Test
  void jsonPreparationAndRepeatedConfirmationKeepCreatedStatusLocationAndSafeEnvelope() {
    Instant now = Instant.parse("2026-11-08T00:00:00Z");
    Asset asset = Asset.create("alice", "file.bin", null, new byte[] {1}, now);
    DirectUploads repository = mock(DirectUploads.class);
    DirectUploadStorage direct = mock(DirectUploadStorage.class);
    ObjectStorage storage = mock(ObjectStorage.class);
    CurrentActor actor = mock(CurrentActor.class);
    when(actor.requireUserId()).thenReturn("alice");
    DirectUpload pending =
        new DirectUpload(
            "0f82645d-0fac-4fa8-8d03-56c9109ac289",
            asset,
            DirectUploadStatus.PENDING,
            now.plusSeconds(600));
    when(repository.reserve(eq(pending.operationId()), any(), any(), any())).thenReturn(pending);
    when(direct.sign(eq(asset), any()))
        .thenReturn(
            new SignedUpload(
                URI.create("https://s3.example/upload?signature=capability"),
                Map.of("If-None-Match", "*")));
    DirectUploadService service =
        new DirectUploadService(repository, direct, storage, Clock.fixed(now, ZoneOffset.UTC));
    DirectUploadController controller = new DirectUploadController(service, actor);
    MockHttpServletResponse preparation = new MockHttpServletResponse();
    ApiResponse<AssetUploadTicket> ticket =
        controller.prepare(
            new AssetUploadInput(
                pending.operationId(),
                asset.fileName(),
                asset.contentType(),
                asset.size(),
                asset.sha256()),
            preparation);
    assertThat(preparation.getStatus()).isEqualTo(201);
    assertThat(preparation.getHeader("Location")).isEqualTo("/api/v1/assets/uploads/" + asset.id());
    assertThat(preparation.getHeader("Cache-Control")).isEqualTo("no-store");
    JsonNode json = JsonUtils.fromJson(JsonUtils.toJson(ticket), JsonNode.class);
    assertThat(json.propertyNames()).containsExactlyInAnyOrder("code", "desc", "data");
    assertThat(json.get("data").propertyNames())
        .containsExactlyInAnyOrder("asset", "status", "method", "url", "headers", "expiresAt");
    assertThat(json.get("data").get("url").asString()).contains("signature=capability");
    assertThat(json.get("data").get("headers").get("If-None-Match").asString()).isEqualTo("*");
    assertThat(json.get("data").get("expiresAt").asString()).isEqualTo("2026-11-08T00:10:00Z");
    assertThat(JsonUtils.toJson(ticket)).doesNotContain("ownerId", "objectKey");

    when(repository.findOwned("alice", asset.id()))
        .thenReturn(
            Optional.of(
                new DirectUpload(
                    pending.operationId(),
                    asset,
                    DirectUploadStatus.COMPLETED,
                    pending.expiresAt())));
    for (int retry = 0; retry < 2; retry++) {
      MockHttpServletResponse completion = new MockHttpServletResponse();
      ApiResponse<AssetView> completed = controller.complete(asset.id(), completion);
      assertThat(completion.getStatus()).isEqualTo(201);
      assertThat(completion.getHeader("Location")).isEqualTo("/api/v1/assets/" + asset.id());
      assertThat(completed.data().id()).isEqualTo(asset.id());
    }
    MockHttpServletResponse resumed = new MockHttpServletResponse();
    ApiResponse<AssetUploadTicket> completedResponse = controller.get(asset.id(), resumed);
    AssetUploadTicket completed = completedResponse.data();
    assertThat(completed.url()).isNull();
    assertThat(completed.headers()).isEmpty();
    JsonNode completedJson =
        JsonUtils.fromJson(JsonUtils.toJson(completedResponse), JsonNode.class).get("data");
    assertThat(completedJson.propertyNames())
        .containsExactlyInAnyOrder("asset", "status", "method", "url", "headers", "expiresAt");
    assertThat(completedJson.get("method").isNull()).isTrue();
    assertThat(completedJson.get("url").isNull()).isTrue();
    verifyNoInteractions(storage);
  }

  @Test
  void rejectsNullRequestBodyWithInvalidInput() {
    DirectUploadService uploads = mock(DirectUploadService.class);
    DirectUploadController controller = new DirectUploadController(uploads, () -> "alice");
    assertThatThrownBy(() -> controller.prepare(null, new MockHttpServletResponse()))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    verifyNoInteractions(uploads);
  }
}
