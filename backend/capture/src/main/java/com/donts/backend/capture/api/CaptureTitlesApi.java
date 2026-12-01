package com.donts.backend.capture.api;

import java.util.List;
import java.util.Map;

/** 为有界的当前页读取同一账号未回收卡片的显示标题，无需加载追记、附件或全文快照。 */
public interface CaptureTitlesApi {
  Map<String, String> displayTitles(String owner, List<String> ids);
}
