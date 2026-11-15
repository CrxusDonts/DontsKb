package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileCommand;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelDefaults;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ModelProfilesTest {
  @Test
  void creatingAProfileRequiresItsOwnKeyAndDoesNotSelectItAsDefault() {
    var store = mock(ModelProfileStore.class);
    var credentials = mock(ModelCredentials.class);
    var defaults = mock(ModelDefaults.class);
    when(credentials.available()).thenReturn(true);
    when(credentials.encrypt(eq("owner"), anyString(), eq("synthetic-key")))
        .thenReturn("encrypted");
    when(store.operation(anyString(), anyString())).thenReturn(Optional.empty());
    when(store.activeCount("owner")).thenReturn(0);
    var service = new ModelProfiles(store, credentials, defaults);
    var command =
        ModelProfileCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(0L)
            .name("A")
            .baseUrl("https://provider.example/v1")
            .modelName("model-a")
            .apiKey("synthetic-key")
            .enabled(true)
            .build();
    var created = service.create("owner", command);
    assertThat(created.name()).isEqualTo("A");
    assertThat(created.hasApiKey()).isTrue();
    assertThat(created.toString()).doesNotContain("synthetic-key", "encrypted");
    verify(store, never()).selectDefault(anyString(), any(), anyLong());
    assertThatThrownBy(
            () ->
                service.create(
                    "owner",
                    command.toBuilder()
                        .operationId(UUID.randomUUID().toString())
                        .apiKey(null)
                        .build()))
        .isInstanceOf(RuntimeException.class);
  }

  @Test
  void updatingOneProfileReusesOnlyItsOwnKeyAndPreservesOtherProfiles() {
    var store = mock(ModelProfileStore.class);
    var credentials = mock(ModelCredentials.class);
    var defaults = mock(ModelDefaults.class);
    when(credentials.available()).thenReturn(true);
    var old =
        ModelProfileView.builder()
            .id("00000000-0000-4000-8000-000000000002")
            .revision(1)
            .configurationVersionId("old-b")
            .name("B")
            .baseUrl("https://b.example/v1")
            .modelName("model-b")
            .enabled(true)
            .hasApiKey(true)
            .options(ModelExecutionOptions.defaults())
            .build();
    var config =
        ModelConfiguration.builder()
            .id("old-b")
            .ownerId("owner")
            .revision(4)
            .baseUrl(old.baseUrl())
            .modelName(old.modelName())
            .enabled(true)
            .credential("cipher-b")
            .build();
    when(store.find("owner", "00000000-0000-4000-8000-000000000002")).thenReturn(Optional.of(old));
    when(store.configuration("owner", "old-b")).thenReturn(Optional.of(config));
    when(credentials.decrypt("owner", "old-b", "cipher-b")).thenReturn("b-key");
    when(credentials.encrypt(eq("owner"), anyString(), eq("b-key"))).thenReturn("new-cipher");
    when(store.nextConfigurationRevision("owner")).thenReturn(8L);
    var command =
        ModelProfileCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(1L)
            .name("B2")
            .baseUrl("https://b.example/v1")
            .modelName("model-b")
            .enabled(true)
            .build();
    var updated =
        new ModelProfiles(store, credentials, defaults)
            .update("owner", "00000000-0000-4000-8000-000000000002", command);
    assertThat(updated.id()).isEqualTo("00000000-0000-4000-8000-000000000002");
    assertThat(updated.revision()).isEqualTo(2);
    assertThat(updated.configurationVersionId()).isNotEqualTo("old-b");
    verify(credentials).decrypt("owner", "old-b", "cipher-b");
    verify(store, never()).selectDefault(anyString(), any(), anyLong());
    verify(store, never()).find(eq("owner"), eq("a"));
  }

  @Test
  void catalogCursorIsOwnerScopedAndBoundToTheCatalogRevision() {
    var store = mock(ModelProfileStore.class);
    var credentials = mock(ModelCredentials.class);
    var defaults = mock(ModelDefaults.class);
    when(store.lock("owner")).thenReturn(7L);
    when(store.list(eq("owner"), isNull(), eq(2)))
        .thenReturn(
            java.util.List.of(
                ModelProfileView.builder().id("00000000-0000-4000-8000-000000000001").build(),
                ModelProfileView.builder().id("00000000-0000-4000-8000-000000000002").build()));
    when(store.head("owner"))
        .thenReturn(new com.donts.backend.agent.application.model.dto.ModelCatalogHead(null, null));
    var service = new ModelProfiles(store, credentials, defaults);
    var page = service.list("owner", null, 1);
    assertThat(page.items()).hasSize(1);
    assertThat(page.revision()).isEqualTo(7);
    assertThat(page.nextCursor()).isNotBlank();
    verify(store)
        .insertCursor(eq("owner"), eq(page.nextCursor()), eq(7L), eq(page.items().getFirst().id()));
    assertThatThrownBy(() -> service.list("other", page.nextCursor(), 1))
        .isInstanceOf(RuntimeException.class);
    when(store.cursor("owner", page.nextCursor()))
        .thenReturn(
            Optional.of(
                new com.donts.backend.agent.application.model.dto.ModelCatalogCursor(
                    6, page.items().getFirst().id())));
    assertThatThrownBy(() -> service.list("owner", page.nextCursor(), 1))
        .isInstanceOf(RuntimeException.class);
  }

  @Test
  void archivingDefaultRequiresAndAtomicallySelectsAUsableReplacement() {
    var store = mock(ModelProfileStore.class);
    var credentials = mock(ModelCredentials.class);
    var defaults = mock(ModelDefaults.class);
    var first =
        ModelProfileView.builder()
            .id("00000000-0000-4000-8000-000000000001")
            .revision(1)
            .configurationVersionId("version-a")
            .name("A")
            .enabled(true)
            .build();
    var second =
        ModelProfileView.builder()
            .id("00000000-0000-4000-8000-000000000002")
            .revision(2)
            .configurationVersionId("version-b")
            .name("B")
            .enabled(true)
            .build();
    when(store.lock("owner")).thenReturn(3L);
    when(store.find("owner", first.id())).thenReturn(Optional.of(first));
    when(store.find("owner", second.id())).thenReturn(Optional.of(second));
    when(store.head("owner"))
        .thenReturn(
            new com.donts.backend.agent.application.model.dto.ModelCatalogHead(
                "personal", first.id()));
    var service = new ModelProfiles(store, credentials, defaults);
    var missing =
        new com.donts.backend.agent.application.model.dto.ModelArchiveCommand(
            UUID.randomUUID().toString(), 1L, 3L, null);
    assertThatThrownBy(() -> service.archive("owner", first.id(), missing))
        .isInstanceOf(RuntimeException.class);
    verify(store, never()).archive(anyString(), any(), anyLong(), any());
    var replacement =
        new com.donts.backend.agent.application.model.dto.ModelSelection(
            "personal", second.id(), "version-b", 2L, 3L);
    var command =
        new com.donts.backend.agent.application.model.dto.ModelArchiveCommand(
            UUID.randomUUID().toString(), 1L, 3L, replacement);
    assertThat(service.archive("owner", first.id(), command).archived()).isTrue();
    verify(store).archive(eq("owner"), eq(first), eq(3L), eq(replacement));
  }

  @Test
  void admissionRejectsAStaleProfileVersion() throws Exception {
    var store = mock(ModelProfileStore.class);
    var credentials = mock(ModelCredentials.class);
    var defaults = mock(ModelDefaults.class);
    var service = new ModelProfiles(store, credentials, defaults);
    when(store.lock("owner")).thenReturn(2L);
    var profile =
        ModelProfileView.builder()
            .id("profile")
            .revision(2)
            .configurationVersionId("new-version")
            .enabled(true)
            .build();
    when(store.find("owner", "profile")).thenReturn(Optional.of(profile));
    var selection =
        new com.donts.backend.agent.application.model.dto.ModelSelection(
            "personal", "profile", "old-version", 1L, 2L);
    var method =
        ModelProfiles.class.getMethod(
            "resolveForAdmission",
            String.class,
            com.donts.backend.agent.application.model.dto.ModelSelection.class);
    assertThatThrownBy(() -> method.invoke(service, "owner", selection))
        .hasCauseInstanceOf(com.donts.backend.common.error.BusinessException.class);
  }

  @Test
  void dispatchKeepsSelectionWhenOnlyCatalogRevisionChanges() throws Exception {
    var store = mock(ModelProfileStore.class);
    var service = new ModelProfiles(store, mock(ModelCredentials.class), mock(ModelDefaults.class));
    when(store.lock("owner")).thenReturn(8L);
    var profile =
        ModelProfileView.builder()
            .id("profile")
            .revision(1)
            .name("A")
            .configurationVersionId("version-a")
            .enabled(true)
            .build();
    when(store.find("owner", "profile")).thenReturn(Optional.of(profile));
    var selection =
        new com.donts.backend.agent.application.model.dto.ModelSelection(
            "personal", "profile", "version-a", 1L, 4);
    var method =
        ModelProfiles.class.getMethod(
            "resolveForDispatch",
            String.class,
            com.donts.backend.agent.application.model.dto.ModelSelection.class);
    var result =
        (com.donts.backend.agent.application.model.dto.ModelView)
            method.invoke(service, "owner", selection);
    assertThat(result.version()).isEqualTo("version-a");
  }

  @Test
  void undeclaredVisionCapabilityIsUnknown() throws Exception {
    var view = ModelProfileView.builder().build();
    assertThat(ModelProfileView.class.getMethod("supportsVision").invoke(view)).isNull();
  }

  @Test
  void noDefaultDoesNotSelectAnExistingPersonalProfile() {
    var store = mock(ModelProfileStore.class);
    when(store.head("owner"))
        .thenReturn(new com.donts.backend.agent.application.model.dto.ModelCatalogHead(null, null));
    var profiles =
        new ModelProfiles(store, mock(ModelCredentials.class), mock(ModelDefaults.class));
    assertThat(profiles.defaultSelection("owner")).isEmpty();
    verify(store, never()).find(anyString(), anyString());
  }

  @Test
  void profileEndpointsRespectDeploymentNetworkPolicy() {
    var credentials = mock(ModelCredentials.class);
    when(credentials.available()).thenReturn(true);
    when(credentials.encrypt(anyString(), anyString(), anyString())).thenReturn("cipher");
    var network = mock(ModelDefaults.class);
    var profiles = new ModelProfiles(mock(ModelProfileStore.class), credentials, network);
    var command =
        ModelProfileCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(0L)
            .name("Local")
            .modelName("model")
            .apiKey("synthetic")
            .enabled(true)
            .build();
    for (String endpoint :
        java.util.List.of(
            "http://models.example/v1",
            "http://localhost/v1",
            "http://127.0.0.1/v1",
            "https://user:password@models.example/v1",
            "https://models.example/v1?q=1",
            "https://models.example/v1#fragment")) {
      assertThatThrownBy(
              () -> profiles.create("owner", command.toBuilder().baseUrl(endpoint).build()))
          .as(endpoint)
          .isInstanceOf(RuntimeException.class);
    }
    when(network.allowsLoopbackHttp()).thenReturn(true);
    for (String endpoint :
        java.util.List.of("https://models.example/v1", "http://127.0.0.1/v1", "http://[::1]/v1")) {
      assertThat(
              profiles.create("owner", command.toBuilder().baseUrl(endpoint).build()).hasApiKey())
          .isTrue();
    }
  }

  @Test
  void emptyCatalogSerializesAnExplicitUnsetDefaultWithoutDeployment() {
    var catalog =
        com.donts.backend.agent.application.model.dto.ModelCatalogView.builder()
            .revision(0)
            .items(java.util.List.of())
            .build();
    assertThat(com.donts.backend.common.json.JsonUtils.toJson(catalog))
        .contains("\"defaultSource\":null")
        .doesNotContain("deployment");
  }
}
