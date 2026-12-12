import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { screens } from './screens.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const input = resolve(option('--input', '/private/tmp/dontskb-visual-audit/final'));
const output = resolve(option('--output', input));
const before = option('--before', '/private/tmp/dontskb-visual-audit/before');
await mkdir(output, { recursive: true });
const measurements = JSON.parse(await readFile(`${input}/measurements.json`, 'utf8'));
const present = new Set(measurements.map(record => record.name));
const titles = Object.fromEntries(
  screens.filter(screen => present.has(screen.name)).map(screen => [screen.name, screen.title]),
);
for (const { name, kind } of measurements) {
  for (const suffix of ['.html', '.png', '-full.png'])
    if (input !== output) await copyFile(`${input}/${name}-${kind}${suffix}`, `${output}/${name}-${kind}${suffix}`);
}
for (const ext of ['html', 'png'])
  await copyFile(`${before}/editor-implementation.${ext}`, `${output}/editor-before.${ext}`);
await writeFile(`${output}/measurements.json`, JSON.stringify(measurements, null, 2));
const nodeFiles = (await readdir(input)).filter(name => name.includes('-node-') && name.endsWith('.png'));
for (const file of nodeFiles) if (input !== output) await copyFile(`${input}/${file}`, `${output}/${file}`);
const data = JSON.stringify({ measurements, titles, nodeFiles }).replaceAll('<', '\\u003c');
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DontsApp · 原稿与实现 HTML 对照</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f8f8f6;color:#1c1f1e;font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}header{padding:24px 28px 16px;border-bottom:1px solid #e6e4df;background:white}h1{margin:0;font-size:24px;font-weight:600}p{margin:8px 0;color:#575d5a}nav{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0 0}button,a,select{font:inherit}select{max-width:min(700px,100%);padding:7px 12px;border:1px solid #e6e4df;border-radius:8px;background:white;color:#1c1f1e}button{cursor:pointer;border:1px solid #e6e4df;border-radius:8px;background:white;color:#575d5a;padding:7px 12px}button[aria-pressed=true]{background:#0f766e;color:white;border-color:#0f766e}button:focus-visible,a:focus-visible{outline:2px solid #0f766e;outline-offset:3px}main{padding:20px 28px}a{color:#0f766e;text-underline-offset:3px}.controls{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px}.controls>div{display:flex;gap:8px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:20px}.pane{min-width:0}.pane h2{font-size:14px;font-weight:600;margin:0 0 8px;display:flex;justify-content:space-between}.preview{border:1px solid #e6e4df;border-radius:12px;overflow:hidden;background:white;position:relative}.preview iframe{border:0;width:1280px;height:900px;transform-origin:top left;display:block}.preview img{width:100%;display:block}.note{font-size:12px;color:#575d5a;margin:14px 0}.palette{display:flex;gap:12px;flex-wrap:wrap;padding:16px 0}.swatch{display:flex;gap:8px;align-items:center;font-size:12px}.swatch i{width:28px;height:28px;border:1px solid #e6e4df;border-radius:7px}table{border-collapse:collapse;width:100%;font-size:12px;background:white}th,td{padding:9px 12px;text-align:left;border-bottom:1px solid #efece6;vertical-align:top}th{font-weight:600}details{margin-top:16px}summary{cursor:pointer;font-weight:600}code{overflow-wrap:anywhere}footer{padding:20px 28px;font-size:12px;color:#575d5a}@media(max-width:760px){.pair{grid-template-columns:1fr}header,main{padding-inline:16px}td,th{padding:8px}h1{font-size:20px}}
</style><header><h1>原稿与实现，放在一起看</h1><p>${Object.keys(titles).length} 份设计稿逐页对照；统一 1280 × 900 视口。HTML 内联样式、字体与本地图片，移除应用脚本和编辑能力。数据来自隔离夹具。</p><nav><button id="previous" aria-label="上一份设计稿">← 上一页</button><label for="pages">逐页对照</label><select id="pages"></select><button id="next" aria-label="下一份设计稿">下一页 →</button><span id="position"></span></nav></header>
<main><div class="controls"><div><button data-mode="html" aria-pressed="true">静态 HTML</button><button data-mode="image" aria-pressed="false">同尺寸截图</button></div><button id="before" aria-pressed="false" hidden>对照本轮修改前</button></div><div class="pair"><section class="pane"><h2>Stitch 原稿 HTML<a id="ref-link" target="_blank">单独打开 HTML</a></h2><div class="preview" id="reference"></div></section><section class="pane"><h2><span id="impl-title">当前实现</span><a id="impl-link" target="_blank">单独打开 HTML</a></h2><div class="preview" id="implementation"></div></section></div>
<p><a id="ref-full" target="_blank">查看原稿全页截图</a> · <a id="impl-full" target="_blank">查看实现全页截图</a></p><p class="note" id="note"></p><div class="palette">${[
  ['底色', '#f8f8f6'],
  ['侧栏', '#f3f3f0'],
  ['纸面', '#ffffff'],
  ['主文字', '#1c1f1e'],
  ['次级文字', '#575d5a'],
  ['描边', '#e6e4df'],
  ['强调', '#0f766e'],
  ['选中', '#e6f4f1'],
]
  .map(
    ([label, color]) => `<span class="swatch"><i style="background:${color}"></i>${label} <code>${color}</code></span>`,
  )
  .join('')}</div>
<details id="nodes" hidden><summary>展开此页全部节点截图</summary><div id="node-images"></div></details><details><summary>查看浏览器实测样式</summary><table><thead><tr><th>部位 / 属性</th><th>原稿</th><th>当前实现</th></tr></thead><tbody id="metrics"></tbody></table></details></main>
<footer>参考项目：<a href="https://stitch.withgoogle.com/projects/466346895814793227" target="_blank">Personal Knowledge Base Platform</a>。原稿中的旧紫色页面按最新暖灰 / 矿物绿规范统一；阅读字体遵循用户偏好。原稿少量头像仍依赖远程 URL。导出不会修改真实文档或配置。</footer>
<script>
const data=${data};const keys=Object.keys(data.titles);let selected=keys.includes(location.hash.slice(1))?location.hash.slice(1):keys[0],mode='html',showBefore=false;
const nav=document.getElementById('pages');for(const [key,title] of Object.entries(data.titles)){const option=document.createElement('option');option.textContent=title;option.value=key;nav.append(option)}const select=key=>{selected=key;showBefore=false;history.replaceState(null,'','#'+key);render()};nav.onchange=()=>select(nav.value);document.getElementById('previous').onclick=()=>select(keys[Math.max(0,keys.indexOf(selected)-1)]);document.getElementById('next').onclick=()=>select(keys[Math.min(keys.length-1,keys.indexOf(selected)+1)]);window.onhashchange=()=>{if(keys.includes(location.hash.slice(1)))select(location.hash.slice(1))};
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{mode=b.dataset.mode;render()};document.getElementById('before').onclick=()=>{showBefore=!showBefore;render()};
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
function size(){for(const frame of document.querySelectorAll('.preview iframe')){const w=frame.parentElement.clientWidth;frame.style.transform='scale('+w/1280+')';frame.parentElement.style.height=(900*w/1280)+'px'}}
function render(){
 nav.value=selected;document.getElementById('position').textContent=(keys.indexOf(selected)+1)+' / '+keys.length;document.getElementById('previous').disabled=selected===keys[0];document.getElementById('next').disabled=selected===keys.at(-1);for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',b.dataset.mode===mode);
 const toggle=document.getElementById('before');toggle.hidden=selected!=='editor';toggle.setAttribute('aria-pressed',showBefore);
 const implName=showBefore?'editor-before':selected+'-implementation';document.getElementById('impl-title').textContent=showBefore?'本轮修改前（真实保留快照）':'当前实现';
 for(const kind of ['reference','implementation']){const name=kind==='reference'?selected+'-reference':implName;const box=document.getElementById(kind);box.style.height='';box.innerHTML=mode==='html'?'<iframe title="'+(kind==='reference'?'原稿':'实现')+'静态页面" sandbox="allow-same-origin" src="'+name+'.html"></iframe>':'<img alt="'+kind+' 同尺寸截图" src="'+name+'.png">';const frame=box.querySelector('iframe');if(frame)frame.onload=()=>{size();const record=data.measurements.find(x=>x.name===selected&&x.kind===kind);try{frame.contentWindow.scrollTo(record?.scroll.x||0,record?.scroll.y||0);for(const el of frame.contentDocument.querySelectorAll('[data-snapshot-scroll-top],[data-snapshot-scroll-left]')){el.scrollTop=Number(el.dataset.snapshotScrollTop)||0;el.scrollLeft=Number(el.dataset.snapshotScrollLeft)||0}}catch{}}}
 document.getElementById('ref-link').href=selected+'-reference.html';document.getElementById('impl-link').href=implName+'.html';document.getElementById('ref-full').href=selected+'-reference-full.png';document.getElementById('impl-full').href=selected+'-implementation-full.png';
 const notes={editor:'W03-C 原始 HTML 的部分排版 utility 未定义，原样保留，未修改参考稿。实现保留可读的文章字号；两侧正文材料不同，不以像素误差分数冒充一致。',blocks:'图表来自实际 Mermaid 渲染与真实 SVG 导出，不以原稿中的静态绘图代替。减少动效下的完整图表边界另有浏览器回归测试。',reader:'W02 使用较早的暖色调；当前实现统一到 W03-B/C 的最新暖灰、矿物绿。助手内容为合成会话。',settings:'S01 虽标为温润版，HTML 仍保留旧紫色变量。保留其布局，颜色统一到最新原稿规范。',captures:'四张合成卡片、两张选中，呈现真实收集与批量条组件；原稿中的虚构统计和功能不接入。',outline:'W04 原始 HTML 保留旧紫色变量；实现统一公共导航和暖色规范，目录来自真实正文节点。'};document.getElementById('note').textContent=notes[selected]||'每份原稿单独保留。材料、数据与部分流程按真实产品能力取舍，逐项说明见仓库 docs/design/page-by-page-audit.md。'; const nodes=data.nodeFiles.filter(file=>file.startsWith(selected+'-node-'));document.getElementById('nodes').hidden=!nodes.length;document.getElementById('node-images').innerHTML=nodes.map(file=>'<p>'+esc(file)+'</p><a href="'+esc(file)+'" target="_blank"><img style="max-width:100%;display:block;border:1px solid #e6e4df;border-radius:12px" alt="'+esc(file)+'" src="'+esc(file)+'"></a>').join('');
 const ref=data.measurements.find(x=>x.name===selected&&x.kind==='reference')?.styles||{};const impl=data.measurements.find(x=>x.name===selected&&x.kind==='implementation')?.styles||{};let rows='';for(const part of new Set([...Object.keys(ref),...Object.keys(impl)])){for(const prop of ['backgroundColor','color','borderColor','borderRadius','boxShadow','fontFamily','fontSize','fontWeight','lineHeight','padding','width']){if(ref[part]?.[prop]!==undefined||impl[part]?.[prop]!==undefined)rows+='<tr><td>'+esc(part+' / '+prop)+'</td><td><code>'+esc(ref[part]?.[prop]??'未匹配')+'</code></td><td><code>'+esc(impl[part]?.[prop]??'未匹配')+'</code></td></tr>'}}document.getElementById('metrics').innerHTML=rows;size()
}
new ResizeObserver(size).observe(document.querySelector('.pair'));render();
</script></html>`;
await writeFile(`${output}/index.html`, html);
console.log(`Comparison saved: ${output}/index.html`);
