package com.donts.backend.agent;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.infrastructure.persistence.model.ModelProfileMapper;
import com.donts.backend.agent.infrastructure.persistence.model.MybatisModelProfileStore;
import org.junit.jupiter.api.Test;

class ModelProfilePersistenceBoundaryTest {
  @Test
  void updatingProfileDoesNotWriteTheRetiredSingleModelHead() {
    var mapper = mock(ModelProfileMapper.class);
    when(mapper.updateProfile(anyString(), any())).thenReturn(1);
    when(mapper.advance(anyString(), anyLong())).thenReturn(1);
    var profile =
        ModelProfileView.builder()
            .id("profile")
            .revision(2)
            .configurationVersionId("v2")
            .name("model")
            .options(ModelExecutionOptions.defaults())
            .build();
    var configuration = ModelConfiguration.builder().id("v2").ownerId("owner").build();
    new MybatisModelProfileStore(mapper).save("owner", 1, profile, configuration);
    verify(mapper).connection(configuration);
    verify(mapper).model(configuration);
    verify(mapper).version(configuration);
    verify(mapper).updateProfile("owner", profile);
    verify(mapper).profileVersion(eq("owner"), eq(profile), anyString(), anyString());
    verify(mapper).advance("owner", 1);
    verifyNoMoreInteractions(mapper);
  }
}
