package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.application.AssetService;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.asset.interfaces.http.AssetController;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.CurrentActor;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.http.ContentDisposition;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.JsonNode;

class AssetProtocolTest {
  /**
   * 模拟附件元数据读写。
   */
  private final AssetRepository repository = mock(AssetRepository.class);

  /**
   * 模拟对象存储。
   */
  private final ObjectStorage storage = mock(ObjectStorage.class);

  /**
   * 模拟服务端身份，不从 HTTP 参数读取归属。
   */
  private final CurrentActor actor = mock(CurrentActor.class);

  /**
   * 组合附件服务和 HTTP 控制器。
   */
  private final AssetController controller =
      new AssetController(
          new AssetService(
              repository,
              storage,
              Clock.systemUTC(),
              new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class)),
          actor);

  @Test
  void metadataReturnsOnlyPublicFieldsAndDownloadsAsSafeUtf8Attachment() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    byte[] original = "<script>private</script>".getBytes(StandardCharsets.UTF_8);
    Asset stored = Asset.create("alice", "私有附件.html", "text/html", original, Instant.now());
    when(repository.findOwned("alice", stored.id())).thenReturn(Optional.of(stored));
    ApiResponse<AssetView> created = controller.get(stored.id());
    JsonNode envelope = JsonUtils.fromJson(JsonUtils.toJson(created), JsonNode.class);
    assertThat(envelope.propertyNames()).containsExactlyInAnyOrder("code", "desc", "data");
    assertThat(envelope.get("code").asString()).isEqualTo("success");
    assertThat(envelope.get("data").propertyNames())
        .containsExactlyInAnyOrder("id", "fileName", "contentType", "size", "sha256", "createdAt");
    assertThat(Instant.parse(envelope.get("data").get("createdAt").asString())).isNotNull();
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
  void removedMultipartUploadRouteRejectsRawProxyRequests() throws Exception {
    MockMvc mvc = MockMvcBuilders.standaloneSetup(controller).build();
    mvc.perform(
            multipart("/api/v1/assets")
                .file(new MockMultipartFile("file", "safe.txt", "text/plain", new byte[] {1})))
        .andExpect(status().isNotFound());
    verifyNoInteractions(actor, repository, storage);
  }
}
