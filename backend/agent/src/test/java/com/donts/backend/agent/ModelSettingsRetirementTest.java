package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

class ModelSettingsRetirementTest {
  @Test
  void retiredSingleModelEndpointIsNotRegistered() throws Exception {
    var scan = new ClassPathScanningCandidateComponentProvider(false);
    scan.addIncludeFilter(new AnnotationTypeFilter(RestController.class));
    var paths =
        scan.findCandidateComponents("com.donts.backend.agent.interfaces.http.model").stream()
            .map(
                component -> {
                  try {
                    return Class.forName(component.getBeanClassName())
                        .getAnnotation(RequestMapping.class);
                  } catch (ClassNotFoundException error) {
                    throw new IllegalStateException(error);
                  }
                })
            .filter(java.util.Objects::nonNull)
            .flatMap(mapping -> java.util.Arrays.stream(mapping.value()))
            .toList();
    assertThat(paths)
        .contains("/api/v1/agent/model-profiles")
        .doesNotContain("/api/v1/agent/model-settings");
  }

  @Test
  void retiredModelListEndpointIsNotRegistered() {
    var controller = com.donts.backend.agent.interfaces.http.conversation.AgentController.class;
    var old =
        java.util.Arrays.stream(controller.getDeclaredMethods())
            .map(
                method ->
                    method.getAnnotation(org.springframework.web.bind.annotation.GetMapping.class))
            .filter(java.util.Objects::nonNull)
            .flatMap(mapping -> java.util.Arrays.stream(mapping.value()))
            .toList();
    assertThat(old).doesNotContain("/models");
  }
}
