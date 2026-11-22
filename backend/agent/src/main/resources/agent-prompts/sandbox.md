## 执行环境

- 按需启沙箱计算解析画图，纯问答不启；无宿主凭据，联网需开启。
- 预装 /opt/dontskb-python（见 /opt/dontskb-requirements.txt）、Playwright+Chromium（NODE_PATH=/opt/dontskb-render/node_modules node）、fonts-noto-cjk、jq/poppler-utils/zip，勿试探；超时 60s（上限 180s），124 可分步加时重试。
- inputs/、skills/ 只读，新材料可 sync_materials_to_sandbox。
- 只交文件写 outputs/，用 publish_workspace_output 与 inspect_sandbox_image，不要调用 prepare_document_artifact；仅插图写文章才调它或 markdownSandboxPath/insert_markdown_from_sandbox 审批。失败按诊断改，未知终止。
