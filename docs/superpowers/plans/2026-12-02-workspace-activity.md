# 工作区首页活动

按已确认的 [桌面稿](https://stitch.google.com/projects/15015550691301240412?node-id=35e4d2d67e1b444692ed2bec508ed942) 和 [手机稿](https://stitch.google.com/projects/15015550691301240412?node-id=992b9ae0fe214b3d8f966c2be471f1ba)，两组数据共用自然日范围。使用 Java、React 和 Flutter 现有技术栈。

1. 服务端在账号范围内读取现存可访问文档的保存历史、收集创建和 Agent 活动。按日与区间独立去重，按已记录的模型请求尝试统计已知用量与未知次数。用专用 PostgreSQL 验证时区、去重、归属与明细。
2. 更新服务端 OpenAPI，生成客户端类型。概要 GET /api/v1/workspace/activity 接受 range（7d、30d、all）与 timeZone。当天明细 GET /api/v1/workspace/activity/day 接受 date、timeZone、page，分页打开文档、收集或会话。
3. Web 在 WorkspaceHome 接入按账号、时区和范围缓存的查询，Flutter 在 WorkspaceHome 接入相同端点。默认近 30 天；宽屏并排、窄屏堆叠，图上选择日期后按需读取明细。切换请求期间避免串数据，加载失败提供重试，空记录使用明确空态。
4. 验证三个时间范围、当天详情分页与导航、窄屏首屏和可访问性，补充用户可查的统计口径。
