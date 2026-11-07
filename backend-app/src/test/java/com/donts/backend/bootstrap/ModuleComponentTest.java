package com.donts.backend.bootstrap;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.context.annotation.ClassPathBeanDefinitionScanner;

class ModuleComponentTest {
  @Test
  void allModulesCanRegisterComponentsWithoutBeanNameCollisions() {
    DefaultListableBeanFactory registry = new DefaultListableBeanFactory();
    new ClassPathBeanDefinitionScanner(registry).scan("com.donts.backend");
    assertThat(registry.getBeanDefinitionCount()).isGreaterThan(10);
  }
}
