package com.donts.backend.agent.application.content.artifact.dto;

/**
 * @param name 原作品的页面名
 * @param xml  安全解码后的完整单页模型，非节选
 */
public record SourcePage(String name, String xml) {
  @Override
  public String toString() {
    return "SourcePage[name=" + name + ", xml=REDACTED]";
  }
}
