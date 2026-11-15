# 收集网页元数据预览

[文档导航](../README.md) · [契约片段](../contracts/capture-preview-openapi.yaml)

这是普通网页声明元数据，不使用AI、不把自动摘要或占位标题写入卡片。创建带sourceUrl的卡片时，同事务登记pending任务；应用就绪后后台轮询，每次认领一个30秒租约，自动首次抓取在创建事务提交后发生。无URL卡片没有预览任务。sourceUrl不可编辑，所以previewSourceRevision固定1，与卡片用户编辑修订分别计算。

## 读取与显式重试

CaptureView的previewTitle/Description/SiteName来自真实HTML，尚未成功或未声明时为null；previewStatus为pending/ready/unavailable，无URL时null。previewImageAssetId始终null，不抓取/转存远程图片，也不把外部image
URL交给浏览器自动请求。列表按owner和当前页IDs一次批量查询预览，避免N+1；用户自定义标题优先，只有link卡片且没有自定义标题时使用真实网页标题。

- `GET /api/v1/captures/{id}/url-preview`读取独立任务状态及可选metadata/errorCode/checkedAt。
- `POST`同路径明确重新排队并返回pending；已有有效抓取租约时409。不存在、非归属、已回收或无来源卡片404。接口不接受任意URL或owner参数绕过卡片归属。

抓取失败诚实保存unavailable及固定原因，不修改rawText、sourceUrl、业务revision或updatedAt，不自动反复重试失败目标。租约过期后可以重新认领未完成任务；完成时再次检查确切owner/capture/lease及活动状态，旧任务不能覆盖新认领或已回收卡片。没有数据库事务跨越DNS/HTTP。可通过backend.capture.preview.enabled=
false关闭后台轮询，显式状态入口仍可检查；readiness不依赖公网。

## 并发实现与演进边界

当前[CapturePreviewRunner](../../capture/src/main/java/com/donts/backend/capture/infrastructure/preview/CapturePreviewRunner.java)
使用单个命名虚拟线程轮询并执行一个任务；首次启动和每次任务完成后等待1秒，重复启动不会创建第二个消费者，停止会请求中断，轮询观察到停止状态后不再启动下一轮，[SafeWebFetcher](../../capture/src/main/java/com/donts/backend/capture/infrastructure/preview/SafeWebFetcher.java)
继续使用最多4个平台线程、无队列的独立隔离池；4线程上限不代表后台轮询已并行消费4个任务。抓取绝对deadline定时器同样保留平台线程。

本次按[并发规范](../coding-conventions.md#84-并发与虚拟线程)
调整等待任务的执行线程，保持单任务消费与既有吞吐策略。持久化认领/租约、DNS不可中断隔离、完整deadline、逐跳地址校验及旧租约结果拒绝均保留；不将整个抓取池替换为无界虚拟线程执行器。认领与结果写回各自使用短事务，DNS/HTTP始终位于事务外。需要多任务并行消费时再独立设计调度、限额与租约续期，当前未实施。stop不等待线程结束，已进入执行边界的runOne仍可能按原租约校验收尾；停止检查与认领调用不提供原子化的关闭保证。

## 网络与解析边界

Apache HttpClient
5.6.5每一跳先解析全部DNS地址；任一私网、回环、链路本地、共享/保留/文档网段或IPv6特殊/转换地址都拒绝，限制16条解析结果。仅允许HTTP80/HTTPS443，无userinfo；拒绝localhost/local/internal名字、数值非规范IPv4和IPv6zone。所选公共IP传入独立连接的DnsResolver，连接阶段不能二次解析，原Host、SNI和TLS证书主机名校验保持。自动重定向、重试、身份验证、Cookie、内容解压关闭，DefaultRoutePlanner不读取系统/浏览器代理，底层socket显式使用Proxy.NO_PROXY，JVM的socksProxyHost也不能替换已检查地址。

最多5次重定向，每跳重复完整目标/DNS校验。只接受2xx的text/html或application/xhtml+xml，且没有压缩编码；HTML最多2MiB，先检查Content-Length，再限制流实际字节。单次抓取DNS、所有重定向、连接、TLS、完整body合计15秒，连接上限3秒；有界专用池最多4线程、无队列，即使系统DNS不可中断也不会无限创建线程。请求级独立定时器到绝对deadline主动cancel
socket，超时取消任务、关闭连接，不为了连接复用无限排空响应。只发送固定Accept、Accept-Encoding:
identity和User-Agent，不转发应用Bearer、Cookie或来源Referer；URL与HTML不进入日志或失败说明。

jsoup 1.24.1只解析已有字节，显式最大解析深度100，识别HTTP/meta
charset，不执行JavaScript、XML外部实体、图片、iframe或CSS。字段顺序为OG、Twitter、JSON-LD、普通HTML真实回退；没有对应声明保留null。JSON-LD使用公共JsonUtils并限制单条262144
UTF-16、最多20条和1000个遍历值；损坏声明忽略后继续普通HTML回退。title最多300码点、description2000、siteName200；控制字符替换空格，不拼接HTML响应。输出是application/json+nosniff的纯文字字段，Web必须通过React文字节点/textContent显示，不使用innerHTML。canonical只保留语法符合公共HTTP规则的声明，不因解析它访问远程地址。

官方API证据：[HttpClient GA版本](https://release-catalog.apache.org/httpcomponents-client/index.html)、[DnsResolver](https://hc.apache.org/httpcomponents-client-5.6.x/5.6/httpclient5/apidocs/org/apache/hc/client5/http/DnsResolver.html)、[jsoup发布](https://jsoup.org/news/release-1.24.1)
。本仓库使用5.6.5正式源码核实DefaultHttpClientConnectionOperator使用自定义resolver返回地址直接socket.connect，DefaultRoutePlanner不使用系统代理；没有自写HTTP或HTML语法解析器。

集中测试使用确定性DNS/传输端口覆盖混合解析、DNS rebinding、私网重定向、凭据/端口、非HTML/压缩/超大与总deadline；真正的Apache适配直接连接本次创建的loopback
HTTP
stub验证钉住IP、原Host和无凭据，并在错误系统SOCKS配置下证明仍直连；慢header加持续body证明请求级deadline覆盖二者总和。该底层测试不放宽生产目标策略，没有生产私网白名单或测试绕过配置。CaptureUrlPreviewIT通过实际JAR及专用数据库验证自动私网拒绝、真实失败状态持久化、批量卡片投影、重试、归属与回收边界；默认测试不依赖外网可用性。
