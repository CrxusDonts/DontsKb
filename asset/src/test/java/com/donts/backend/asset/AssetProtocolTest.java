package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.application.AssetService;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.asset.interfaces.http.AssetController;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.CurrentActor;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.ContentDisposition;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.mock.web.MockMultipartHttpServletRequest;
import tools.jackson.databind.JsonNode;

class AssetProtocolTest {
  /**
   * 附件元数据持久化外部边界替身。
   */
  private final AssetRepository repository = mock(AssetRepository.class);

  /**
   * 原始对象存储外部边界替身。
   */
  private final ObjectStorage storage = mock(ObjectStorage.class);

  /**
   * 服务端身份来源替身，不从 HTTP 参数接受归属。
   */
  private final CurrentActor actor = mock(CurrentActor.class);

  /**
   * 组合真实业务规则与 HTTP 协议映射的控制器。
   */
  private final AssetController controller =
      new AssetController(new AssetService(repository, storage, Clock.systemUTC()), actor);

  @Test
  void multipartCreationReturnsOnlyMetadataAndDownloadsAsSafeUtf8Attachment() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    byte[] original = "<script>private</script>".getBytes(StandardCharsets.UTF_8);
    MockMultipartFile file = new MockMultipartFile("file", "私有附件.html", "text/html", original);
    MockMultipartHttpServletRequest request = new MockMultipartHttpServletRequest();
    request.addFile(file);
    MockHttpServletResponse createdResponse = new MockHttpServletResponse();
    ApiResponse<AssetView> created = controller.upload(file, request, createdResponse);
    assertThat(createdResponse.getStatus()).isEqualTo(201);
    assertThat(createdResponse.getHeader("Location"))
        .isEqualTo("/api/v1/assets/" + created.data().id());
    JsonNode envelope = JsonUtils.fromJson(JsonUtils.toJson(created), JsonNode.class);
    assertThat(envelope.propertyNames()).containsExactlyInAnyOrder("code", "desc", "data");
    assertThat(envelope.get("code").asString()).isEqualTo("success");
    assertThat(envelope.get("data").propertyNames())
        .containsExactlyInAnyOrder("id", "fileName", "contentType", "size", "sha256", "createdAt");
    assertThat(Instant.parse(envelope.get("data").get("createdAt").asString())).isNotNull();
    ArgumentCaptor<Asset> saved = ArgumentCaptor.forClass(Asset.class);
    verify(repository).insert(saved.capture());
    Asset stored = saved.getValue();
    when(repository.findOwned("alice", stored.id())).thenReturn(Optional.of(stored));
    when(storage.read(stored.objectKey(), stored.size())).thenReturn(original);

    MockHttpServletResponse download = new MockHttpServletResponse();
    controller.content(stored.id(), download);
    assertThat(download.getContentAsByteArray()).containsExactly(original);
    assertThat(download.getContentType()).isEqualTo("application/octet-stream");
    assertThat(download.getHeader("Cache-Control")).isEqualTo("no-store");
    assertThat(download.getHeader("X-Content-Type-Options")).isEqualTo("nosniff");
    ContentDisposition disposition =
        ContentDisposition.parse(download.getHeader("Content-Disposition"));
    assertThat(disposition.getType()).isEqualTo("attachment");
    assertThat(disposition.getFilename()).isEqualTo("私有附件.html");
    assertThat(download.getHeader("Content-Disposition")).contains("filename*=UTF-8''");
  }

  @Test
  void rejectsMultipleFilesAndAdditionalFormFieldsBeforeObjectWrite() {
    when(actor.requireUserId()).thenReturn("alice");
    MockMultipartFile file =
        new MockMultipartFile("file", "safe.txt", "text/plain", new byte[] {1});
    MockMultipartHttpServletRequest request = new MockMultipartHttpServletRequest();
    request.addFile(file);
    request.addFile(new MockMultipartFile("other", "second.txt", "text/plain", new byte[] {2}));
    assertThatThrownBy(() -> controller.upload(file, request, new MockHttpServletResponse()))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));

    MockMultipartHttpServletRequest extraField = new MockMultipartHttpServletRequest();
    extraField.addFile(file);
    extraField.addParameter("objectKey", "client-cannot-select-this");
    assertThatThrownBy(() -> controller.upload(file, extraField, new MockHttpServletResponse()))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    verify(repository, never()).insert(any());
  }
}
