package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import java.util.List;

/**
 * 研究任务的完成检查结果。
 *
 * @param covered     回答是否覆盖当前目标
 * @param grounded    回答是否具有已读取材料依据
 * @param limitations 回答是否清楚说明限制
 * @param missing     未满足的完成条件列表，缺少检查结果时包含对应原因
 */
public record RubricCheck(
    boolean covered, boolean grounded, boolean limitations, List<String> missing) {
  public RubricCheck {
    missing = missing == null ? List.of("缺少检查结果") : List.copyOf(missing);
  }

  public boolean passed() {
    return ResearchPolicy.passed(covered, grounded, limitations, missing);
  }
}
