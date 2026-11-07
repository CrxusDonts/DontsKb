const initialParams = new URLSearchParams(location.search);
const requestedScene = initialParams.get('scene');
const initialScene = ['simple', 'active', 'queue', 'approval', 'result', 'context', 'capture', 'connections', 'memory', 'empty', 'error'].includes(requestedScene) ? requestedScene : 'active';

const state = {
  scene: initialScene,
  theme: initialParams.get('theme') === 'dark' ? 'dark' : 'light',
  viewport: initialParams.get('viewport') === 'mobile' ? 'mobile' : 'desktop',
  details: false,
  planOpen: true,
  mode: 'queue',
  modeMenu: false,
  input: '',
  queued: initialScene === 'queue' ? ['另外补充一份最低成本方案，先不要修改文章。'] : [],
  steered: '',
  removedContexts: new Set(),
  stopping: false,
  stopped: false,
  conflict: false,
  testing: false,
  connected: true,
  offline: true,
  simpleExtras: [],
  memoryDraft: '',
  memories: [
    { text: '研究结果优先给出结论、对比表和可核验来源。', source: '来自「本地模型部署调研」· 2026-11-06' },
    { text: '文章修改默认先展示建议稿，不直接保存正式正文。', source: '由你手动添加 · 2026-11-03' },
    { text: '技术笔记使用中文，命令和配置键保留原文。', source: '来自「写作偏好讨论」· 2026-10-28' },
  ],
};

const sceneNames = {
  simple: '简单问答', active: '复杂任务执行中', queue: '排队与引导', approval: '内容修改审批',
  result: '任务结果与回执', context: '文章情境侧栏', capture: '收集箱情境侧栏',
  connections: 'MCP 与分级授权', memory: '长期记忆管理', empty: '空状态', error: '失败与断线恢复',
};

function icon(name, extra = '') {
  return `<svg class="icon ${extra}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

function badge(text, kind = '') {
  return `<span class="status-badge ${kind}">${text}</span>`;
}

function renderRail(active = 'agent') {
  return `<nav class="global-rail" aria-label="工作区导航">
    <span class="rail-logo">D</span>
    <button class="rail-button" aria-label="文章" data-action="scene" data-value="context">${icon('file', 'large')}</button>
    <button class="rail-button" aria-label="收集箱" data-action="scene" data-value="capture">${icon('inbox', 'large')}</button>
    <button class="rail-button ${active === 'agent' ? 'is-active' : ''}" aria-label="Agent" data-action="scene" data-value="active">${icon('agent', 'large')}</button>
    <span class="rail-spacer"></span>
    <button class="rail-button" aria-label="连接设置" data-action="scene" data-value="connections">${icon('settings', 'large')}</button>
    <span class="avatar">DS</span>
  </nav>`;
}

function historyItem(scene, title, meta, status = '') {
  return `<button class="history-item ${state.scene === scene ? 'is-active' : ''}" data-action="scene" data-value="${scene}">
    <span class="history-item-title"><span class="status-dot ${status}"></span><span>${title}</span></span>
    <span class="history-item-meta"><span>${meta}</span><span>11:42</span></span>
  </button>`;
}

function renderHistory() {
  return `<aside class="agent-history">
    <div class="history-heading"><h1>Agent</h1><button class="icon-button" aria-label="更多">${icon('more')}</button></div>
    <button class="new-task-button" data-action="scene" data-value="empty">${icon('plus', 'small')}新建任务</button>
    <label class="search-box">${icon('search', 'small')}<input aria-label="搜索会话" placeholder="搜索会话" /></label>
    <div class="history-filters"><button class="filter-chip is-active">全部</button><button class="filter-chip">进行中</button><button class="filter-chip">待确认</button><button class="filter-chip">已完成</button></div>
    <div class="history-list">
      <div class="history-group-label">今天</div>
      ${historyItem('active', '本地模型部署调研', '进行中 · 2/4 步', 'active')}
      ${historyItem('approval', '修改部署注意事项', '等待你确认', 'warning')}
      ${historyItem('result', '整理收集箱资料', '已完成 · 3 项修改', 'success')}
      ${historyItem('simple', '解释 baseRevision', '简单问答')}
      <div class="history-group-label">本周</div>
      ${historyItem('queue', '移动端知识工作流', '1 条排队追问', 'active')}
      ${historyItem('error', '网页资料核验', '连接受阻', 'warning')}
    </div>
  </aside>`;
}

function topbar(title, subtitle, status = '', statusKind = '') {
  return `<header class="task-topbar">
    <button class="icon-button mobile-menu" aria-label="打开会话列表" data-action="toast" data-message="移动端会话列表以全屏页面呈现">${icon('menu')}</button>
    <div class="task-topbar-copy"><span class="task-topbar-title">${title}</span><span class="task-topbar-subtitle">${subtitle}</span></div>
    <div class="task-actions">${status ? badge(status, statusKind) : ''}<button class="icon-button" aria-label="任务详情" data-action="toggle-details">${icon('more')}</button></div>
  </header>`;
}

function contextChips() {
  const chips = [
    { id: 'document', label: '本地模型部署.md' },
    { id: 'selection', label: '选区：部署约束' },
  ].filter(chip => !state.removedContexts.has(chip.id));
  if (!chips.length) return '';
  return `<div class="message-contexts">${chips.map(chip => `<span class="context-chip">${icon('file')} ${chip.label}<button aria-label="移除 ${chip.label}" data-action="remove-context" data-value="${chip.id}">${icon('close')}</button></span>`).join('')}</div>`;
}

function userRequest(text = '结合这篇文章和收集到的资料，整理三款本地模型的部署差异，最后给出适合我的建议。') {
  return `<div class="user-message"><div class="user-message-bubble"><p>${text}</p>${contextChips()}</div></div>`;
}

function taskGoal(status = '进行中') {
  return `<section class="task-goal">
    <div class="task-goal-eyebrow">${badge(status, status === '已完成' ? 'success' : status === '待确认' ? 'warning' : 'active')}<span>目标 revision 3</span></div>
    <h2>整理三款本地模型的部署资料</h2>
    <p>形成带来源的对比结论，并生成适合当前设备的部署建议。</p>
    ${status === '进行中' ? `<div class="current-action">${icon('search', 'small')}<span>当前：核对第二篇来源中的显存要求</span></div>` : ''}
  </section>`;
}

function planCard(complete = false) {
  const items = [
    ['读取文章与冻结选区', '已绑定当前文章 revision 42', 'done', '已完成'],
    ['检索并核对三份资料', '6 篇知识材料，3 个网页来源', 'done', '已完成'],
    ['比较显存、量化与部署成本', complete ? '对比表已生成并核验' : '正在核对第二篇来源的测试条件', complete ? 'done' : 'current', complete ? '已完成' : '进行中'],
    ['生成部署建议与结果', complete ? '建议已随结果交付' : '等待前一步完成', complete ? 'done' : '', complete ? '已完成' : '待处理'],
  ];
  return `<section class="plan-card">
    <button class="plan-toggle" data-action="toggle-plan" aria-expanded="${state.planOpen}">
      ${icon(complete ? 'check' : 'agent')}<span class="plan-toggle-copy">任务计划 <span class="plan-count">${complete ? '4/4 步' : '2/4 步'}</span></span>${icon('chevron', `plan-chevron ${state.planOpen ? 'is-open' : ''}`)}
    </button>
    ${state.planOpen ? `<div class="plan-items">${items.map(([title, detail, kind, label]) => `<div class="plan-item"><span class="plan-state ${kind}">${kind === 'done' ? '✓' : ''}</span><div class="plan-item-copy"><strong>${title}</strong><span>${detail}</span></div><span class="plan-item-status">${label}</span></div>`).join('')}</div>` : ''}
  </section>`;
}

function activitySection() {
  return `<section class="activity-section">
    <div class="section-label"><span>关键活动</span><button class="inline-disclosure" data-action="toggle-details">执行详情 ${icon('chevron', 'small')}</button></div>
    <div class="activity-list">
      <div class="activity-row"><div><strong>检索知识库</strong><p>找到 6 篇相关材料，读取其中 4 篇的实际段落。</p></div><span class="activity-time">18 秒</span></div>
      <div class="activity-row"><div><strong>并行核对三份网页资料</strong><p>搜索摘要与原文分开记录；1 个来源未通过正文提取。</p></div><span class="activity-time">27 秒</span></div>
      <div class="activity-row is-current"><div><strong>核对显存与量化条件</strong><p>正在比较 16 GB 统一内存下的可运行配置。</p></div><span class="activity-time">现在</span></div>
    </div>
  </section>`;
}

function queuedCards() {
  return state.queued.map((text, index) => `<div class="queued-card">${icon('clock')}<div><strong>排队中的下一任务</strong><p>${escapeHtml(text)}</p></div><button class="icon-button" aria-label="撤销排队" data-action="remove-queue" data-value="${index}">${icon('close', 'small')}</button></div>`).join('');
}

function activeContent(withQueue = false) {
  return `${taskGoal()}${userRequest()}${state.steered ? userRequest(escapeHtml(state.steered)) : ''}${planCard()}${activitySection()}${withQueue ? queuedCards() : ''}`;
}

function simpleContent() {
  const extras = state.simpleExtras.map(item => `${userRequest(escapeHtml(item))}<section class="agent-answer"><div class="answer-byline"><span class="agent-glyph">${icon('agent')}</span><span>Agent · 刚刚</span></div><div class="answer-body"><p>我已把这个问题加入当前会话。原型不会调用真实模型；正式实现将在这里返回带来源的回答。</p></div></section>`).join('');
  return `<section class="task-goal"><div class="task-goal-eyebrow">${badge('问答')}<span>轻量对话</span></div><h2>理解文档变更中的 baseRevision</h2></section>
    ${userRequest('baseRevision 是什么？为什么 Agent 修改文章时需要它？')}
    <section class="agent-answer"><div class="answer-byline"><span class="agent-glyph">${icon('agent')}</span><span>Agent · 知识库回答</span></div><div class="answer-body">
      <p><strong>baseRevision 是修改所依据的文章版本。</strong>它让服务器知道：你看到的正文，和 Agent 生成修改时读取的正文，是不是同一版。</p>
      <p>确认修改时，如果文章已经有更高版本，服务器会停止提交并显示冲突，而不是用旧预览覆盖新内容。<span class="citation">1</span></p>
      <h3>你可以把它理解为</h3><ul><li>生成预览时：记录读取到的版本。</li><li>正式确认时：再次检查版本。</li><li>版本不一致时：重新读取并生成预览。</li></ul>
      <div class="source-list"><button class="source-link" data-action="toast" data-message="打开《文档变更 API》">${icon('file', 'small')}文档变更 API ${icon('arrow', 'small')}</button></div>
    </div></section>${extras}`;
}

function approvalCard() {
  if (state.conflict) {
    return `<div class="conflict-banner">${icon('warning')}<div><strong>文章在你确认前已有新版本</strong><p>当前预览基于 revision 42，文章已更新到 revision 43。没有自动合并或覆盖正文。</p></div><button class="button secondary" data-action="regenerate">重新读取</button></div>`;
  }
  return `<section class="approval-card">
    <div class="approval-heading"><span class="approval-icon">${icon('file')}</span><div class="approval-heading-copy"><h3>修改《本地模型部署》</h3><p>补充部署注意事项，并润色「内存与量化」第二节。</p></div>${badge('待确认', 'warning')}</div>
    <div class="approval-summary"><div class="summary-cell"><span>修改范围</span><strong>2 个段落</strong></div><div class="summary-cell"><span>引用来源</span><strong>3 个已核验来源</strong></div><div class="summary-cell"><span>正式写入</span><strong>确认后执行一次</strong></div></div>
    <div class="diff-view"><div class="diff-header"><span>第二节 · 内存与量化</span><span>预览差异</span></div>
      <div class="diff-line removed"><span class="line-number">18</span><span class="line-mark">−</span><span>选择较大的量化模型可以获得更好效果。</span></div>
      <div class="diff-line added"><span class="line-number">18</span><span class="line-mark">+</span><span>16 GB 设备优先从 4-bit 量化开始验证。</span></div>
      <div class="diff-line added"><span class="line-number">19</span><span class="line-mark">+</span><span>为系统和编辑器预留内存，再评估上下文长度。</span></div>
    </div>
    <div class="approval-note">${icon('shield', 'small')}<span>确认时再次检查文章版本与资源归属。拒绝不会修改文章。</span></div>
    <div class="approval-actions"><button class="button primary" data-action="confirm">${icon('check', 'small')}确认修改</button><button class="button secondary" data-action="reject">拒绝并调整</button><button class="secondary-link" data-action="reject">拒绝并停止</button><button class="secondary-link" data-action="conflict">模拟版本冲突</button></div>
  </section>`;
}

function approvalContent() {
  return `${taskGoal('待确认')}${userRequest('把部署注意事项补进文章，并润色第二节。先给我看修改。')}${planCard(true)}${approvalCard()}`;
}

function resultContent() {
  return `${taskGoal('已完成')}${userRequest('把部署注意事项补进文章，并润色第二节。先给我看修改。')}${planCard(true)}
    <section class="result-card"><div class="result-hero"><div class="result-title">${icon('check', 'large')}<h3>修改已执行</h3></div><p>文章《本地模型部署》已更新到 revision 43。所有必要结果均已核实。</p></div>
      <div class="result-body"><h4>本次修改</h4><div class="change-list">
        <div class="change-row">${icon('file')}<div><strong>补充部署注意事项</strong><span>新增 2 个段落 · 来源已保留</span></div>${badge('已写入', 'success')}</div>
        <div class="change-row">${icon('file')}<div><strong>润色「内存与量化」</strong><span>替换 1 个段落 · 未影响其他块</span></div>${badge('已写入', 'success')}</div>
      </div><div class="receipt">${icon('shield', 'small')}<span>权威回执：revision 42 → 43 · 操作已幂等核实</span></div></div>
      <div class="result-actions"><button class="button primary" data-action="scene" data-value="context">打开文章 ${icon('arrow', 'small')}</button><button class="button secondary" data-action="toast" data-message="已展开 revision 43 的版本差异">查看修改</button></div>
    </section>`;
}

function renderDetails() {
  if (!state.details) return '';
  return `<aside class="details-panel"><div class="details-heading"><h2>任务详情</h2><button class="icon-button" aria-label="关闭详情" data-action="toggle-details">${icon('close')}</button></div><div class="details-content">
    <section class="details-section"><h3>目标与范围</h3><p>形成三款本地模型的部署对比，只使用已附加文章、收集材料和公开网页。没有正式写入授权。</p></section>
    <section class="details-section"><h3>材料与来源</h3><div class="detail-list"><div class="detail-row">${icon('file', 'small')}<div><strong>本地模型部署.md</strong><span>revision 42 · 4 个匹配块</span></div></div><div class="detail-row">${icon('link', 'small')}<div><strong>三份网页资料</strong><span>2 份原文已读取 · 1 份提取失败</span></div></div><div class="detail-row">${icon('brain', 'small')}<div><strong>研究笔记</strong><span>3 条证据 · 1 份对比草稿</span></div></div></div></section>
    <section class="details-section"><h3>权限</h3><p>知识读取自动允许；网页读取自动允许；正式文章修改需要逐次确认。</p></section>
    <section class="details-section"><h3>用量</h3><p>模型请求 4/12 · 工具调用 11/32<br />主动执行 68/300 秒</p></section>
    <section class="details-section"><h3>诊断</h3><p class="diagnostic">task_01J... · run_01J...<br />trace 仅在执行详情中展示</p></section>
  </div></aside>`;
}

function composer(running = false) {
  const stopped = state.stopped;
  return `<div class="composer-wrap"><div class="composer">
    <div class="composer-box"><textarea id="composer-input" aria-label="给 Agent 发送消息" placeholder="${running ? '排队追问，或引导当前任务…' : '给 Agent 发送消息…'}">${escapeHtml(state.input)}</textarea>
      <div class="composer-bottom"><button class="composer-tool" data-action="toast" data-message="选择文章、选区、收集卡片或附件">${icon('attachment', 'small')}上下文</button><button class="composer-tool model-tool" data-action="toast" data-message="本次运行开始后固定模型配置">${icon('brain', 'small')}个人模型</button><button class="composer-tool tools-tool" data-action="scene" data-value="connections">${icon('plug', 'small')}3 个连接</button><span class="composer-spacer"></span>
        ${running && !stopped ? `<button class="stop-button" data-action="stop" ${state.stopping ? 'disabled' : ''}>${icon('stop', 'small')}${state.stopping ? '正在停止' : '停止'}</button>` : ''}
        <div class="send-group">${state.modeMenu ? `<div class="send-menu"><button class="${state.mode === 'queue' ? 'is-active' : ''}" data-action="mode" data-value="queue"><strong>排队发送</strong><span>当前任务结束后再处理，不改变目标。</span></button><button class="${state.mode === 'steer' ? 'is-active' : ''}" data-action="mode" data-value="steer"><strong>引导当前任务</strong><span>调整当前工作方向，不扩大写入授权。</span></button></div>` : ''}
          ${running && !stopped ? `<button class="composer-tool" aria-label="发送方式" data-action="mode-menu">${icon('chevron', 'small')}</button>` : ''}<button class="send-button" data-action="send">${running && !stopped ? (state.mode === 'queue' ? '排队发送' : '引导任务') : '发送'}${icon('send', 'small')}</button>
        </div>
      </div>
    </div><p class="composer-hint">${stopped ? '任务已取消，已有成果与回执仍保留。' : 'Enter 发送 · Shift+Enter 换行 · 关闭页面不会停止任务'}</p>
  </div></div>`;
}

function taskScreen(content, options = {}) {
  const running = options.running ?? false;
  return `<div class="task-area"><section class="task-main">${topbar(options.title || '本地模型部署调研', options.subtitle || '研究整理 · 跨端同步', options.status, options.statusKind)}<div class="task-scroll"><div class="task-content">${content}</div></div>${composer(running)}</section>${renderDetails()}</div>`;
}

function workspace(content) {
  return `<div class="workspace">${renderRail()}${renderHistory()}${content}</div>`;
}

function documentHost() {
  return `<section class="document-host"><header class="document-toolbar"><button class="icon-button">${icon('menu')}</button><div><strong>本地模型部署</strong><span>已保存 · revision 43</span></div><button class="button secondary" data-action="toast" data-message="文章与 Agent 使用同一编辑会话">编辑</button></header><div class="document-body"><article class="document-article"><h1>本地模型部署</h1><p>本地模型的选择不仅取决于参数规模，还取决于可用内存、上下文长度和实际工作负载。</p><h2>内存与量化</h2><p>16 GB 设备优先从 4-bit 量化开始验证。为系统和编辑器预留内存，再评估上下文长度。</p><h2>部署注意事项</h2><p>先使用一组真实任务测试生成质量与响应时间，再决定是否提高参数规模。</p></article></div></section>`;
}

function contextPanel(capture = false) {
  const content = capture ? `${taskGoal()}${userRequest('把这三条收集整理成一份模型部署对比，先保留原始引用。')}${planCard()}${activitySection()}` : activeContent(false);
  return `<aside class="context-agent-panel">${topbar(capture ? '整理收集资料' : '文章助手', capture ? '收集箱情境 · 同一会话' : '当前文章 · 同一会话', '进行中', 'active')}<div class="task-scroll"><div class="task-content">${content}</div></div>${composer(true)}</aside>`;
}

function contextScreen(capture = false) {
  const host = capture ? `<section class="capture-host"><div class="capture-host-header"><h1>收集箱</h1>${badge('3 条已选择')}</div><div class="capture-grid"><article class="capture-card">${badge('网页')}<h3>Q4 量化与内存占用</h3><p>记录不同量化等级下的内存需求与测试条件。</p><div class="capture-card-footer"><span>今天 10:24</span><span>已提取正文</span></div></article><article class="capture-card">${badge('笔记')}<h3>当前设备约束</h3><p>16 GB 统一内存，希望同时保留编辑器与浏览器。</p><div class="capture-card-footer"><span>今天 10:31</span><span>手动收集</span></div></article></div></section>` : documentHost();
  return `<div class="context-workspace">${host}${contextPanel(capture)}</div>`;
}

function settingsNav(active) {
  return `<nav class="settings-nav"><h1>Agent 设置</h1><button>${icon('agent')}模型</button><button class="${active === 'connections' ? 'is-active' : ''}" data-action="scene" data-value="connections">${icon('plug')}连接</button><button class="${active === 'connections' ? 'is-active' : ''}" data-action="scene" data-value="connections">${icon('shield')}权限</button><button class="${active === 'memory' ? 'is-active' : ''}" data-action="scene" data-value="memory">${icon('brain')}记忆</button></nav>`;
}

function connectionsContent() {
  return `<div class="settings-content"><header class="settings-title"><h2>MCP 连接与分级授权</h2><p>外部工具由 AgentScope 执行，DontsKb 继续校验 owner、资源归属和授权范围。</p></header>
    <div class="permission-note">${icon('shield')}<span>只读可自动执行；低风险写入可按会话授权；发布、外发和永久删除永远逐次确认。</span></div>
    <section class="connection-card"><div class="connection-heading"><span class="connection-icon">${icon('plug')}</span><div class="connection-copy"><h3>研究工具箱</h3><p>Streamable HTTP · 3 个工具 · ${state.connected ? '连接正常' : '已停用'}</p></div>${badge(state.testing ? '正在测试' : state.connected ? '已连接' : '已停用', state.connected ? 'success' : '')}<div class="connection-actions"><button class="button secondary" data-action="test-connection">${icon('refresh', 'small')}测试</button><button class="button ghost" data-action="toggle-connection">${state.connected ? '停用' : '启用'}</button></div></div>
      <div class="tool-permissions"><div class="permission-row"><div><strong>搜索公开网页</strong><span>readOnlyHint · 查询不附送私有文章</span></div><select aria-label="搜索公开网页权限"><option>自动允许</option><option>逐次确认</option><option>禁用</option></select></div>
        <div class="permission-row"><div><strong>读取网页正文</strong><span>公共 HTTP(S) · 大小与时间预算</span></div><select aria-label="读取网页正文权限"><option>自动允许</option><option>逐次确认</option><option>禁用</option></select></div>
        <div class="permission-row"><div><strong>保存研究草稿</strong><span>仅 Agent 工作材料 · 不发布</span></div><select aria-label="保存研究草稿权限"><option>本次会话允许</option><option>逐次确认</option><option>禁用</option></select></div>
      </div></section>
    <section class="connection-card"><div class="connection-heading"><span class="connection-icon">${icon('plug')}</span><div class="connection-copy"><h3>发布服务</h3><p>高风险外部动作 · 默认逐次确认</p></div>${badge('需要确认', 'warning')}</div><div class="tool-permissions"><div class="permission-row"><div><strong>发布到外部站点</strong><span>不可通过会话授权改为自动</span></div><select aria-label="发布权限"><option>永远逐次确认</option><option>禁用</option></select></div></div></section>
  </div>`;
}

function memoryContent() {
  return `<div class="settings-content"><header class="settings-title"><h2>长期记忆</h2><p>只保留稳定偏好与明确事实。会话工作上下文不会自动变成长期记忆。</p></header><div class="memory-add"><input id="memory-input" aria-label="新增长期记忆" placeholder="添加一条希望 Agent 记住的偏好" value="${escapeHtml(state.memoryDraft)}" /><button class="button primary" data-action="add-memory">${icon('plus', 'small')}添加</button></div>
    <div class="memory-list">${state.memories.map((memory, index) => `<article class="memory-card"><span class="approval-icon">${icon('brain')}</span><div><p>${escapeHtml(memory.text)}</p><span>${memory.source}</span></div><button class="button ghost" data-action="delete-memory" data-value="${index}">删除</button></article>`).join('') || '<div class="permission-note">没有长期记忆。新会话不会读取已删除的内容。</div>'}</div>
  </div>`;
}

function emptyContent() {
  return `<div class="empty-state"><div class="empty-content"><span class="empty-glyph">${icon('agent', 'large')}</span><h2>今天想完成什么？</h2><p>简单问题直接回答；复杂工作会显示目标、进展和最终结果。</p><div class="suggestion-grid"><button class="suggestion-card" data-action="scene" data-value="simple"><strong>问问我的知识库</strong><span>解释一个概念，并保留可跳转的来源。</span></button><button class="suggestion-card" data-action="scene" data-value="active"><strong>整理一组资料</strong><span>比较文章与网页，交付带来源的结论。</span></button><button class="suggestion-card" data-action="scene" data-value="approval"><strong>修改一篇文章</strong><span>先预览差异，确认后才正式写入。</span></button></div></div></div>`;
}

function errorContent() {
  return `${state.offline ? `<div class="offline-banner">${icon('warning')}<div><strong>观察连接已断开，后台任务没有取消</strong><p>重连后先读取任务快照，再续传新事件。</p></div><button class="button secondary" data-action="reconnect">${icon('refresh', 'small')}重新连接</button></div>` : ''}${taskGoal('受阻')}${userRequest('读取三个网页并核对部署数据。')}<div class="error-banner">${icon('warning')}<div><strong>研究工具箱暂时不可用</strong><p>已保留知识库检索结果和两条研究笔记。外部网页尚未核实，没有伪造搜索成功。</p></div><button class="button secondary" data-action="scene" data-value="connections">检查连接</button></div>${activitySection()}`;
}

function render() {
  document.documentElement.dataset.theme = state.theme;
  document.querySelector('[data-action="theme"]').textContent = state.theme === 'light' ? '深色' : '浅色';
  document.querySelectorAll('[data-action="viewport"]').forEach(button => button.classList.toggle('is-active', button.dataset.value === state.viewport));
  const stage = document.getElementById('prototype-stage');
  stage.classList.toggle('is-mobile', state.viewport === 'mobile');
  document.getElementById('scene-select').value = state.scene;

  let content;
  if (state.scene === 'simple') content = workspace(taskScreen(simpleContent(), { title: '解释 baseRevision', subtitle: '简单问答', status: '已完成', statusKind: 'success' }));
  if (state.scene === 'active') content = workspace(taskScreen(activeContent(false), { running: !state.stopped, status: state.stopped ? '已取消' : '进行中', statusKind: state.stopped ? 'danger' : 'active' }));
  if (state.scene === 'queue') content = workspace(taskScreen(activeContent(true), { running: true, title: '本地模型部署调研', subtitle: '1 条排队追问', status: '进行中', statusKind: 'active' }));
  if (state.scene === 'approval') content = workspace(taskScreen(approvalContent(), { title: '修改部署注意事项', subtitle: '内容审批', status: '待确认', statusKind: 'warning' }));
  if (state.scene === 'result') content = workspace(taskScreen(resultContent(), { title: '修改部署注意事项', subtitle: '结果已核实', status: '已完成', statusKind: 'success' }));
  if (state.scene === 'context') content = contextScreen(false);
  if (state.scene === 'capture') content = contextScreen(true);
  if (state.scene === 'connections') content = workspace(`<div class="settings-area">${settingsNav('connections')}<main class="settings-main">${connectionsContent()}</main></div>`);
  if (state.scene === 'memory') content = workspace(`<div class="settings-area">${settingsNav('memory')}<main class="settings-main">${memoryContent()}</main></div>`);
  if (state.scene === 'empty') content = workspace(`<section class="task-main">${topbar('新任务', '选择一种工作方式')}${emptyContent()}</section>`);
  if (state.scene === 'error') content = workspace(taskScreen(errorContent(), { title: '网页资料核验', subtitle: '外部连接受阻', status: '受阻', statusKind: 'danger' }));
  document.getElementById('app').innerHTML = content;
}

let toastTimer;
function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2200);
}

function setScene(scene) {
  state.scene = scene;
  state.details = false;
  state.modeMenu = false;
  state.input = '';
  state.offline = scene === 'error';
  render();
}

function handleSend() {
  const value = state.input.trim();
  if (!value) {
    showToast('请输入问题或任务要求');
    return;
  }
  if (state.scene === 'simple') {
    state.simpleExtras.push(value);
    showToast('已加入当前问答');
  } else if (state.mode === 'steer' && (state.scene === 'active' || state.scene === 'queue')) {
    state.steered = value;
    state.scene = 'active';
    showToast('已引导当前任务，目标 revision 已更新');
  } else if (state.scene === 'active' || state.scene === 'queue') {
    state.queued.push(value);
    state.scene = 'queue';
    showToast('已排队，不会改变当前任务');
  } else {
    state.steered = value;
    state.scene = 'active';
    showToast('已发送调整要求');
  }
  state.input = '';
  state.mode = 'queue';
  state.modeMenu = false;
  render();
}

document.getElementById('scene-select').addEventListener('change', event => setScene(event.target.value));
document.addEventListener('input', event => {
  if (event.target.id === 'composer-input') state.input = event.target.value;
  if (event.target.id === 'memory-input') state.memoryDraft = event.target.value;
});

document.addEventListener('keydown', event => {
  if (event.target.id !== 'composer-input' || event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  handleSend();
});

document.addEventListener('click', event => {
  const trigger = event.target.closest('[data-action]');
  if (!trigger) return;
  const action = trigger.dataset.action;
  const value = trigger.dataset.value;
  if (action === 'theme') { state.theme = state.theme === 'light' ? 'dark' : 'light'; render(); }
  if (action === 'viewport') { state.viewport = value; render(); }
  if (action === 'scene') setScene(value);
  if (action === 'toggle-details') { state.details = !state.details; render(); }
  if (action === 'toggle-plan') { state.planOpen = !state.planOpen; render(); }
  if (action === 'remove-context') { state.removedContexts.add(value); render(); }
  if (action === 'mode-menu') { state.modeMenu = !state.modeMenu; render(); }
  if (action === 'mode') { state.mode = value; state.modeMenu = false; render(); showToast(value === 'queue' ? '默认排队，不改变当前目标' : '将显式引导当前任务'); }
  if (action === 'send') handleSend();
  if (action === 'remove-queue') { state.queued.splice(Number(value), 1); render(); }
  if (action === 'stop') {
    state.stopping = true; render();
    setTimeout(() => { state.stopping = false; state.stopped = true; render(); showToast('任务已取消，已有材料仍然保留'); }, 650);
  }
  if (action === 'confirm') {
    trigger.disabled = true; trigger.textContent = '正在执行并核实…';
    setTimeout(() => { setScene('result'); showToast('修改已执行，回执已核实'); }, 750);
  }
  if (action === 'reject') { state.steered = '先不修改原文，请给出更简短的建议。'; setScene('active'); showToast('已拒绝提案，文章没有变化'); }
  if (action === 'conflict') { state.conflict = true; render(); }
  if (action === 'regenerate') { state.conflict = false; render(); showToast('已基于 revision 43 生成新预览'); }
  if (action === 'reconnect') { state.offline = false; render(); showToast('快照已恢复，事件续传成功'); }
  if (action === 'test-connection') {
    state.testing = true; render();
    setTimeout(() => { state.testing = false; state.connected = true; render(); showToast('连接成功，3 个工具目录已更新'); }, 700);
  }
  if (action === 'toggle-connection') { state.connected = !state.connected; render(); showToast(state.connected ? '连接已启用' : '连接已停用，相关工具不再提供'); }
  if (action === 'delete-memory') { state.memories.splice(Number(value), 1); render(); showToast('长期记忆已删除'); }
  if (action === 'add-memory') {
    const text = state.memoryDraft.trim();
    if (!text) showToast('请输入需要记住的内容');
    else { state.memories.unshift({ text, source: '由你手动添加 · 刚刚' }); state.memoryDraft = ''; render(); showToast('长期记忆已添加'); }
  }
  if (action === 'toast') showToast(trigger.dataset.message || '操作已完成');
});

render();
