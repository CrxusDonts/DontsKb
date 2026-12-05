package com.donts.backend.agent.application.content.artifact.dto;

import java.util.List;

/**
 * 远端作品或图表渲染的完整结构化结果，保留渲染页面、外链拦截标记与受控诊断列表。
 *
 * @param pages 按序渲染出的位图页面列表
 * @param externalBlocked 离线渲染期间是否拦截了外链资源请求
 * @param errors 离线渲染期间捕获的有界页面与控制台错误列表
 */
public record RenderOutcome(
    List<RenderedPage> pages, boolean externalBlocked, List<String> errors) {
  public RenderOutcome {
    pages = pages == null ? List.of() : List.copyOf(pages);
    errors = errors == null ? List.of() : List.copyOf(errors);
  }
}
