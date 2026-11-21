/** Generated from backend-openapi.yaml. Run backend:generate; do not edit. */
export interface paths {
    "/api/v1/documents/{id}/content-assets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 当前活动文档的正文资源元数据
         * @description 需启用附件。先读取自己活动文档的一个正文快照，再一次批量查询该快照引用的私有资源，按首次出现顺序去重；与手工附件列表独立。无原始对象读取、URL签发或持久化副作用。
         */
        get: operations["listContentAssets"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/markdown/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 预览Markdown转换结果，不创建文档
         * @description CommonMark及官方任务/表格扩展解析为原生正文v4，损失返回固定告警。对asset:UUID只按当前登录owner一次批量读取真实元数据并构造资源节点；缺失或外来404，服务禁用503。不读S3字节，不访问远程，不落库。确认保存仍重新校验。
         */
        post: operations["previewMarkdown"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/markdown": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 导出自己活动文档的Markdown文本
         * @description 统一JSON响应包含文档标识、标题、修订和Markdown正文；标题不自动注入Markdown。无磁盘或远程写入，导出不改正文和历史。Markdown不保留blockId。
         */
        get: operations["exportMarkdown"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 用户名与密码登录
         * @description 用户名去除首尾空白并转小写。凭据为随机 64 字符不透明 Bearer，非 JWT； Redis 保存会话，有效期 12 小时。每次登录独立，可同时存在多个会话。 每账号 60 秒最多 10 次、每直接远端地址 60 秒最多 60 次尝试，成功登录也计数。 共享限流由Redisson RRateLimiter OVERALL实现，空闲5分钟清理；不是旧Lua固定窗口。
         */
        post: operations["login"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取当前用户 */
        get: operations["currentUser"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 撤销当前会话
         * @description 仅撤销本次请求的凭据，不撤销该账号其他登录会话。
         */
        post: operations["logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 列出自己的最近更新文档
         * @description 按 updatedAt 降序、id 升序返回前 N 项；没有游标、页码或总数。 仅活动文档，已回收文档隐藏。
         */
        get: operations["listDocuments"];
        put?: never;
        /**
         * 创建自己的文档
         * @description 正文、搜索投影、首个历史、父子排序与幂等回执同事务提交。同账号相同operationId及归一化输入重试返回首次创建的不可变快照，仍为201；不同输入复用操作标识为409 operation_conflict。省略operationId不启用重试去重。
         */
        post: operations["createDocument"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 不透明文档 ID，当前生成 UUID */
                id: string;
            };
            cookie?: never;
        };
        /** 读取自己的完整文档 */
        get: operations["getDocument"];
        /**
         * 按读取时修订保存整篇文档
         * @description 整篇替换标题和正文，不是部分更新。成功时修订加 1，即使内容相同。 数据库按 ownerId、id 和 baseRevision 条件更新；历史写入失败回滚主文档。 没有幂等键；请求超时后应重读核对再重试。
         */
        put: operations["saveDocument"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 应用、PostgreSQL 和 Redis 就绪状态
         * @description 探测PostgreSQL和Redisson连接；不探测S3或模型，附件可用性需实际上传/下载验证。
         */
        get: operations["readiness"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health/liveness": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 应用存活状态 */
        get: operations["liveness"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 搜索自己的标题与当前正文投影
         * @description SQL 绑定参数并始终限定 owner。使用 strpos(lower(...), lower(q)) 字面子串匹配；中文可匹配、英文忽略大小写，% _ 和反斜杠无通配含义。按 updatedAt DESC, id ASC 返回摘要。无分词、模糊搜索、排名、历史搜索或分页。 只搜索活动文档。
         */
        get: operations["searchDocuments"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/versions": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前账号拥有的文档 ID */
                id: string;
            };
            cookie?: never;
        };
        /**
         * 列出文档最近历史摘要
         * @description 真实修订倒序游标分页；首个未返回修订作为nextCursor，读取过程中新增修订不使后续页重复。检查点为已有快照的独立标记。
         */
        get: operations["listDocumentVersions"];
        put?: never;
        /**
         * 标记当前已保存快照为手工检查点，不生成新正文修订
         * @description 同一修订重复标记返回首次标记，原说明不变；baseRevision不匹配409。归属、活动和当前修订在数据库行锁内再次校验。
         */
        post: operations["checkpointDocument"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/versions/{revision}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前账号拥有的文档 ID */
                id: string;
                /** @description 目标历史快照修订，至少为 1 */
                revision: number;
            };
            cookie?: never;
        };
        /**
         * 读取不可变历史快照
         * @description 缺失快照、缺失文档或其他账号文档统一为 404；不泄露历史存在性。
         */
        get: operations["getDocumentVersion"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/versions/{revision}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前账号拥有的文档 ID */
                id: string;
                /** @description 目标历史快照修订，至少为 1 */
                revision: number;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 将历史标题和正文恢复为新的当前修订
         * @description baseRevision 指调用方读取的当前文档修订，不是历史目标修订。复用普通文档 CAS 保存并递增修订，原快照与创建时间不变；恢复当前版本同样增加修订。正文、投影和新增历史同事务写入，失败回滚。没有幂等键。
         */
        post: operations["restoreDocumentVersion"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/document-tree": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 读取自己的完整平铺页面树
         * @description 按广度优先、同级 position 升序返回。未组织文档追加为根，按 createdAt ASC, id ASC 稳定排序。parentId 对根显式为 null。同级 position 从 0 连续。最多 10000 篇活动文档，超额 400，不截断、不分页。读取不写导航。
         */
        get: operations["getDocumentTree"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/document-tree/{id}/position": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前账号拥有的文档 ID */
                id: string;
            };
            cookie?: never;
        };
        get?: never;
        /**
         * 移动页面并重新编号同级顺序
         * @description parentId 缺省或 null 表示根。position 是移除当前节点后的目标插入位置：跨父 0..目标已有子数，同父 0..同级总数-1。自己的后代继续跟随；自身/后代作父或越界位置 400，外归属/缺失文档或父节点 404。同账号移动通过数据库账号行锁串行执行，事务保存全树导航，失败整体回滚；无客户端树版本或 409 协议。最多 10000 篇，超额 400。移动不改正文、正文修订、文档修改时间或历史；快照读取后并发提交的新文档不保证包含在移动响应中，在后续读取时成为默认根。
         */
        put: operations["moveDocumentTreeNode"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/trash": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的活动文档 ID */
                id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 软删除指定单篇文档
         * @description 只接受活动文档；状态不符/外归属/缺失为404。revision+1、updatedAt、trashedAt、导航调整与新历史同事务提交。直接孩子成为隐式根，更深后代跟随；正文/标签/附件关系保留，无永久删除。
         */
        post: operations["trashDocument"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/trash": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 列出自己的回收站
         * @description 实际按回收时间倒序、id正序分页；总量和当前页在同一数据库快照读取，空页仍返回准确total。恢复后重新查询。
         */
        get: operations["listTrash"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/trash/{id}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的已回收文档 ID */
                id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 恢复为根文档
         * @description 只接受已回收文档，baseRevision来自回收站列表；状态不符/外归属/缺失为404。revision+1、updatedAt、导航清除与新历史同事务提交。目标成为根，不重挂原孩子；保留标签和附件关系。
         */
        post: operations["restoreTrashedDocument"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 列出自己的标签
         * @description 按 lower(name), id 稳定排序，默认50最多100，无分页。
         */
        get: operations["listTags"];
        put?: never;
        /**
         * 创建私有标签
         * @description 同账号 lower(name) 唯一，重复为409 tag_exists；不同账号可同名。
         */
        post: operations["createTag"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tags/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的标签 ID */
                id: string;
            };
            cookie?: never;
        };
        /**
         * 读取自己的单个标签
         * @description 创建响应Location指向本资源。通过当前会话限定owner，缺失/他人标签统一404。
         */
        get: operations["getTag"];
        /**
         * 改名并保留标签标识和创建时间
         * @description 先取得账号行锁。名称忽略大小写唯一，冲突409；无标签/他人标签404。
         */
        put: operations["renameTag"];
        post?: never;
        /**
         * 删除标签并移除全部关联
         * @description 账号行锁事务内删除，级联清除关联（包括已回收文档），不删除正文；标签不存在/外归属404。
         */
        delete: operations["deleteTag"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/tags": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的活动文档 ID */
                id: string;
            };
            cookie?: never;
        };
        /**
         * 读取活动文档标签
         * @description 先验证文档owner和active，SQL继续限定；按 lower(name),id 返回。
         */
        get: operations["getDocumentTags"];
        /**
         * 替换完整标签集合
         * @description 最多20唯一标签，[]清空；缺省/null/重复/空白或null项400，缺失/他人标签404。账号锁事务内整体替换，SQL限定owner/active；不改正文修订或历史。
         */
        put: operations["replaceDocumentTags"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tags/{id}/documents": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的标签 ID */
                id: string;
            };
            cookie?: never;
        };
        /**
         * 列出标签下的活动文档
         * @description 先验证标签归属，按 updatedAt DESC,id ASC；回收站文档隐藏。
         */
        get: operations["getTagDocuments"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assets/uploads": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 准备本人附件的短时条件直传
         * @description 仅接收JSON；文件0..6291456字节。owner+operationId绑定输入，先持久化随机对象键，再返回10分钟票据；单owner最多20个未过期pending。字节只PUT到票据URL，不能携带应用Bearer。准备阶段不发布附件。
         */
        post: operations["prepareAssetUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assets/uploads/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        /**
         * 恢复本人尚未完成的上传
         * @description 在原有效期内重签同一随机对象键，不延长10分钟窗口。已完成票据不再返回URL；他人与不存在404，过期或正在清理409。
         */
        get: operations["getAssetUpload"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assets/uploads/{id}/complete": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 核验实际S3字节后原子发布本人附件
         * @description 不接收文件字节。HEAD及有界读取核验类型、长度和真实SHA-256，再在短事务内插入附件并完成票据；原始PUT需签名If-None-Match:*。重复确认返回相同附件，已完成票据不因过期失效；缺失对象或内容不符409，归属缺失404。
         */
        post: operations["completeAssetUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assets/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 附件 ID，必须归当前账号 */
                id: string;
            };
            cookie?: never;
        };
        /**
         * 读取私有附件元数据
         * @description 需启用附件。缺失或外归属统一404；不返回桶、对象键、owner、状态或URL。
         */
        get: operations["getAsset"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assets/{id}/content": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 附件 ID，必须归当前账号 */
                id: string;
            };
            cookie?: never;
        };
        /**
         * 下载私有原始字节，明确非JSON包装
         * @description 需启用附件。先验证owner，再有界读取并核验长度/SHA256，成功才写响应。下载始终octet-stream+attachment，不信任上传媒体类型来内联执行。已有元数据对象缺失/损坏为500，存储访问失败503；错误仍为业务JSON。无Range、ETag缓存、预签名或公共分享。
         */
        get: operations["downloadAsset"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/attachments": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的活动文档 ID */
                id: string;
            };
            cookie?: never;
        };
        /**
         * 读取文档附件列表
         * @description 需启用附件。文档owner/active校验后批量读取元数据，无N+1；按绑定createdAt,assetId稳定排序，最多100项，无分页。回收站关系保留但入口404。
         */
        get: operations["getDocumentAttachments"];
        put?: never;
        /**
         * 绑定已经上传的私有附件
         * @description 需启用附件。账号行锁内验证活动文档及附件归属；最多100唯一附件。重复绑定幂等200，即使已达上限；到上限绑定新附件400。只维护关系，不改正文修订/历史；无内联节点或图片渲染。
         */
        post: operations["attachAssetToDocument"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/attachments/{assetId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的活动文档 ID */
                id: string;
                /** @description 当前拥有的附件ID，非空白且最多36个UTF-16单元；非法400 */
                assetId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * 解绑，保留附件字节
         * @description 需启用附件。账号行锁内校验文档owner/active和附件owner，缺失/外归属404；自己的有效附件未关联也幂等200。只移除关系，不删除字节或改正文历史。
         */
        delete: operations["detachAssetFromDocument"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/navigation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 收藏与最近访问；仅活动文档，收藏全量，最近20篇 */
        get: operations["getNavigation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/favorite": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        get?: never;
        /** 更新收藏，不修改正文修订或历史 */
        put: operations["setDocumentFavorite"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/visit": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 记录最近访问，不修改正文修订或历史 */
        post: operations["visitDocument"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/settings/preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取账号偏好；首次默认值不落库 */
        get: operations["getPreferences"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 部分更新账号偏好 */
        patch: operations["patchPreferences"];
        trace?: never;
    };
    "/api/v1/tags/by-name": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按忽略大小写的完整标签名称读取，无列表截断 */
        get: operations["getTagByName"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/backlinks": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        /** 读取双端归属活动页面的入站引用 */
        get: operations["listBacklinks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/outbound-links": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        /** 读取当前正文真实出站引用，不查询外部页面存在性 */
        get: operations["listOutboundLinks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 搜索归属文档和收集内容，提供实际筛选与有界游标
         * @description 字面子串匹配，百分号和下划线不作为通配符。文档标题3/标签2/正文1，收集标题3/备注2/原文与来源站点1；按score倒序、updatedAt倒序、真实id正序和type正序。返回实际正文块定位与最多180码点上下文。tag为完整忽略大小写名称，root包含整个活动子树；updatedAfter严格下界。文档专属tag/root筛选在all范围会排除收集项，在captures范围为400。游标绑定可信账号和筛选，改变范围或伪造结构400。归档收集可搜，回收内容不可搜。
         */
        get: operations["globalSearch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按真实筛选分页读取收集箱或回收站 */
        get: operations["listCaptures"];
        put?: never;
        /** 幂等创建原始收集材料 */
        post: operations["createCapture"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取本人收集箱使用中的标签与未回收卡片计数 */
        get: operations["listCaptureTags"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{id}/related-documents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取本人卡片的确定性相关页面建议与同链接重复卡片提示 */
        get: operations["getCaptureRelatedDocuments"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取本人卡片与已有页面关联，含回收状态 */
        get: operations["getCapture"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 只更新用户标题或备注，原文和来源不可变 */
        patch: operations["editCapture"];
        trace?: never;
    };
    "/api/v1/captures/{id}/trash": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 移入回收站 */
        post: operations["trashCapture"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{id}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 从回收站恢复 */
        post: operations["restoreCapture"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{id}/archive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 归档并保留原整理状态 */
        post: operations["archiveCapture"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{id}/unarchive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 解除归档并恢复原整理状态 */
        post: operations["unarchiveCapture"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{id}/document-links": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** CAS整集合替换关联，空数组解除全部，目标须本人活动文档 */
        put: operations["replaceCaptureDocumentLinks"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/blog/{siteKey}/-/search/results.json": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 旧公开搜索地址的原始分页 JSON */
        get: operations["publicBlogSearchResults"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/publishing/site": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publishingSite */
        get: operations["publishingSite"];
        /** publishingSaveSite */
        put: operations["publishingSaveSite"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/publishing/site/withdrawals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** publishingWithdrawSite */
        post: operations["publishingWithdrawSite"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/publishing/site/previews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** publishingPreviewSite */
        post: operations["publishingPreviewSite"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/publishing/sources/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publishingSource */
        get: operations["publishingSource"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/publishing/posts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publishingPosts */
        get: operations["publishingPosts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/publishing/posts/drafts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** publishingSaveDraft */
        post: operations["publishingSaveDraft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/publishing/previews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** publishingPrepare */
        post: operations["publishingPrepare"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/publishing/previews/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publishingPreview */
        get: operations["publishingPreview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/publishing/publications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** publishingConfirm */
        post: operations["publishingConfirm"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/publishing/posts/{id}/withdrawals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** publishingWithdraw */
        post: operations["publishingWithdraw"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/publishing/previews/{id}/media/{key}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publishingPreviewMedia */
        get: operations["publishingPreviewMedia"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/blog/{siteKey}/site": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publicBlogSite */
        get: operations["publicBlogSite"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/blog/{siteKey}/posts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publicBlogPosts */
        get: operations["publicBlogPosts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/blog/{siteKey}/posts/{slug}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publicBlogPost */
        get: operations["publicBlogPost"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/blog/{siteKey}/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publicBlogTags */
        get: operations["publicBlogTags"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/blog/{siteKey}/archive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publicBlogArchive */
        get: operations["publicBlogArchive"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/blog/{siteKey}/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publicBlogSearch */
        get: operations["publicBlogSearch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/blog/{siteKey}/feed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publicBlogFeed */
        get: operations["publicBlogFeed"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/blog/{siteKey}/feed.xml": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publicBlogRss */
        get: operations["publicBlogRss"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/blog/{siteKey}/sitemap.xml": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publicBlogSitemap */
        get: operations["publicBlogSitemap"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/blog/{siteKey}/sitemap/{page}.xml": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** publicBlogSitemapPage */
        get: operations["publicBlogSitemapPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/public/blog/{siteKey}/media/{versionId}/{key}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 只允许当前公开快照清单中的独立key；私有assetId、旧版本和已撤回资源均404。安全图片可inline，其他强制attachment/octet-stream。 */
        get: operations["publicBlogMedia"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/document-previews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 冻结收集材料的新建或追加预览
         * @description 只保存私有预览，不写正式页面。30分钟有效，同操作同意图重放相同材料/块身份；原文/备注/来源按字面构造原生v4，资源使用真实私有元数据，不联网不AI。
         */
        post: operations["previewCaptureDocument"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/document-previews/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 读取本人已冻结预览
         * @description 读取不重算正文。已过期仍可查看，确认未成功且已过期时返回400。
         */
        get: operations["getCaptureDocumentPreview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/document-previews/{id}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 显式确认服务器冻结的材料与正文
         * @description 同一事务复用知识创建或保存CAS、卡片修订和关联、独立成功回执。成功重试先回执，不受之后预览过期或材料/页面变化影响；不允许替换正文和标题。
         */
        post: operations["confirmCaptureDocument"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/batch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 幂等、原子的批量生命周期或添加关联
         * @description 先完整校验全部归属/修订/状态/最终关系容量，再写入。任一失败整批回滚；同操作同输入重放最初结果，异输入409。
         */
        post: operations["batchCaptures"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/device/authorize": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 匿名创建十分钟设备授权挑战 */
        post: operations["authorizeDevice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/device/token": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 按五秒间隔轮询并一次性交换设备会话
         * @description 只在可信登录浏览器allow后签发12小时opaque Bearer，无刷新凭据。成功挑战只消费一次；重复消费400 device_authorization_consumed。拒绝403 device_authorization_denied，过期400 device_authorization_expired。等待与过快轮询也提交轮询时间，Retry-After为5。
         */
        post: operations["exchangeDeviceToken"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/device/inspect": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 登录后核对设备名称和实际状态 */
        post: operations["inspectDevice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/device/decision": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 登录后明确允许或拒绝设备
         * @description owner只来自可信会话。同决定可重复，反向决定409 device_authorization_decided；已绑定其他owner统一404。
         */
        post: operations["decideDevice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/devices": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 分页列出当前账号授权的设备元数据 */
        get: operations["listDevices"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/devices/{id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 撤销当前账号的单个设备会话
         * @description 撤销此deviceType下Sa-Token会话，数据库只保存设备元数据；不注销浏览器或其他设备，重复撤销幂等。
         */
        post: operations["revokeDevice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exchange/imports/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 完整预检多Markdown/HTML或一个ZIP；不创建页面或上传资源 */
        post: operations["previewWorkspaceImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exchange/imports/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 核对输入摘要，上传资源后整批原子新建；重复成功操作返回原收据 */
        post: operations["confirmWorkspaceImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exchange/imports/{operationId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 断线后核对导入结果，其他账号不可读取 */
        get: operations["getWorkspaceImportOperation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exchange/exports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 只导出明确选择的活动页面及可选后代；ZIP含原生权威正文和可读Markdown */
        post: operations["exportWorkspaceSelection"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/publishing/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 完整归属标签目录先SQL聚合/过滤，再分页，total不受截断文章列表影响 */
        get: operations["listPublishingPrivateTags"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/publishing/tags/changes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 明确文章集合的原子CAS改名/合并/删除，replacement必须显式提供，可为null */
        post: operations["changePublishingTags"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/application": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取可信Web部署入口，不暴露中间件配置 */
        get: operations["readApplication"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{id}/url-preview": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        /** 读取真实普通网页元数据状态，无AI/远程图片 */
        get: operations["getCaptureUrlPreview"];
        put?: never;
        /** 明确重新排队抓取，返回pending；不直接接受URL或自报owner */
        post: operations["retryCaptureUrlPreview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/content": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        /** 同一修订上有界读取；默认text/12000；续读可仅传cursor */
        get: operations["readDocumentContent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/blocks/{blockId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                blockId: string;
            };
            cookie?: never;
        };
        /** 精确读取一个完整原生块及直接父身份 */
        get: operations["readDocumentBlock"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/edits/preview": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 无写入预览 */
        post: operations["previewContentEdit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}/edits/commit": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 摘要校验、CAS和持久幂等的原子提交 */
        post: operations["commitContentEdit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/execution-settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取本人执行额度、有效值与部署上限 */
        get: operations["getAgentExecutionSettings"];
        /** 以修订和操作标识保存后续预算轮次使用的额度 */
        put: operations["updateAgentExecutionSettings"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/service-settings/{provider}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider: "tavily" | "e2b";
            };
            cookie?: never;
        };
        /** 读取本人工具服务配置（不返回凭据） */
        get: operations["getAgentToolServiceSettings"];
        /** 按revision保存本人服务配置；同operationId精确重放 */
        put: operations["saveAgentToolServiceSettings"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/model-profiles": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 分页读取本人模型目录及默认选择 */
        get: operations["listAgentModelProfiles"];
        put?: never;
        /** 创建独立个人模型配置；不改变默认 */
        post: operations["createAgentModelProfile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/model-profiles/{profileId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                profileId: string;
            };
            cookie?: never;
        };
        get?: never;
        /** 按配置修订保存不可变新版本，不改变默认 */
        put: operations["updateAgentModelProfile"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/model-profiles/default": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** 按目录修订独立选择默认模型 */
        put: operations["selectAgentDefaultModel"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/model-profiles/{profileId}/archive": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                profileId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 归档配置；若为默认须原子选择有效替代 */
        post: operations["archiveAgentModelProfile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/conversations/{conversation}/model": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                conversation: string;
            };
            cookie?: never;
        };
        /** 读取会话模型选择；未初始化时为空 */
        get: operations["getAgentConversationModel"];
        /** 按会话选择修订切换后续尚未派发的模型请求 */
        put: operations["selectAgentConversationModel"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/sandbox/capabilities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取代码沙箱就绪与限额，不返回任何秘密 */
        get: operations["getAgentSandboxCapabilities"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/conversations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 最近50个本人会话 */
        get: operations["listAgentConversations"];
        put?: never;
        /** 幂等创建会话 */
        post: operations["createAgentConversation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/conversations/{id}/snapshot": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 一致快照内的任务、流式片段、结果和sequence；每会话最多100任务 */
        get: operations["getAgentSnapshot"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/conversations/{id}/tasks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 幂等受理有界文字问答；默认排队，不改变当前目标 */
        post: operations["createAgentTask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/tasks/{id}/workspace": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取本人任务的工作区输入、自动产物、文件树摘要与终端命令记录 */
        get: operations["getAgentTaskWorkspace"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/tasks/{id}/execution-items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按时间倒序分页读取本人任务执行项，不触发工具重放 */
        get: operations["listAgentExecutionItems"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/tasks/{id}/execution-items/{itemId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取本人任务执行项的有界脱敏输入与返回 */
        get: operations["getAgentExecutionItem"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/tasks/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 运行任务先stopping，框架停止后cancelled */
        post: operations["cancelAgentTask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/conversations/{id}/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * authenticated fetch SSE；断开只停止观察
         * @description Authorization Bearer仅在请求头。先读snapshot，再从after续传。SSE id为sequence，data为AgentEvent JSON；heartbeat只有sequence。过期/未来游标返回409 agent_resync_required；流中错误要求重读快照。观察窗口24秒（传输超时25秒），积压发送完后等待进程内通知，空闲最多15秒发送心跳。增量保留至少7天；最终任务与结果随会话保留。
         */
        get: operations["observeAgentEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/context-documents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** agentContextDocuments */
        get: operations["agentContextDocuments"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/tasks/{id}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按固定会话序号读取已闭合消息 */
        get: operations["agentMessages"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/tasks/{id}/materials/{materialId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** agentMaterial */
        get: operations["agentMaterial"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/tasks/{id}/steer": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** agentSteer */
        post: operations["agentSteer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/tasks/{id}/resume": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** agentResume */
        post: operations["agentResume"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/tasks/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** agentEditQueuedTask */
        patch: operations["agentEditQueuedTask"];
        trace?: never;
    };
    "/api/v1/agent/proposals/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** agentProposal */
        get: operations["agentProposal"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/proposals/{id}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** agentConfirmProposal */
        post: operations["agentConfirmProposal"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/proposals/{id}/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** agentRejectProposal */
        post: operations["agentRejectProposal"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/operations/{operationId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** agentOperation */
        get: operations["agentOperation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/conversations/{id}/capture-grants": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listAgentCaptureGrants"];
        put?: never;
        post: operations["grantAgentCaptureNotes"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/capture-grants/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["revokeAgentCaptureGrant"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/memories": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listAgentMemories"];
        put?: never;
        post: operations["createAgentMemory"];
        delete: operations["clearAgentMemories"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/memories/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["revokeAgentMemory"];
        options?: never;
        head?: never;
        patch: operations["correctAgentMemory"];
        trace?: never;
    };
    "/api/v1/agent/memory-settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getAgentMemorySettings"];
        put: operations["updateAgentMemorySettings"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/connection-profiles": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listAgentMcpProfiles"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/connections": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listAgentMcpConnections"];
        put?: never;
        post: operations["createAgentMcpConnection"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/connections/{id}/probe": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["probeAgentMcpConnection"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/connections/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["revokeAgentMcpConnection"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/connections/{id}/grants": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listAgentMcpGrants"];
        put: operations["grantAgentMcpTool"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/connection-grants/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["revokeAgentMcpGrant"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/proposals/{id}/reconcile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 核实原外部操作的权威回执（不重发写入） */
        post: operations["reconcileAgentProposal"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/skills": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 列出内置技能与本人自定义技能 */
        get: operations["listAgentSkills"];
        put?: never;
        /** 创建本人自定义 Agent Skill */
        post: operations["createAgentSkill"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/skills/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取内置技能或本人自定义技能详情 */
        get: operations["getAgentSkill"];
        /** 更新本人自定义 Agent Skill（乐观锁） */
        put: operations["updateAgentSkill"];
        post?: never;
        /** 删除本人自定义 Agent Skill */
        delete: operations["deleteAgentSkill"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/skills/{id}/enabled": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 启用或停用内置技能或本人自定义技能 */
        patch: operations["toggleAgentSkill"];
        trace?: never;
    };
    "/api/v1/agent/skills/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 上传 SKILL.md 或 .zip 包导入本人自定义技能 */
        post: operations["importAgentSkillFile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/skills/inspect-url": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 解析公开 HTTPS SKILL.md、.zip 或 GitHub 仓库中包含的可安装技能列表（不落库） */
        post: operations["inspectAgentSkillUrl"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/skills/import-url": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 通过公开 HTTPS SKILL.md、.zip 或 GitHub 仓库链接（含 owner/repo、tree、blob）导入本人自定义技能 */
        post: operations["importAgentSkillUrl"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        LoginRequest: {
            /** @description 去除首尾空白并转小写后满足 [a-z][a-z0-9_.@-]{2,63} */
            username: string;
            /** @description 原始密码；UTF-8 最多 72 字节；不会被日志或响应回显 */
            password: string;
        };
        LoginResult: {
            /** @description 不透明敏感凭据，不应写入日志或 URL */
            token: string;
            /** @constant */
            tokenType: "Bearer";
            expiresAt: components["schemas"]["Instant"];
            user: components["schemas"]["User"];
        };
        User: {
            /** @description 不透明账号 ID */
            id: string;
            username: string;
        };
        /**
         * Format: date-time
         * @description 由统一JsonUtils配置输出的ISO 8601 UTC时刻字符串
         * @example 2026-11-07T00:00:00Z
         */
        Instant: string;
        /** @description 缺省或 null 变为空字符串；strip 后最多 200 Unicode 码点，禁止 ISO 控制字符 拒绝孤立 UTF-16 surrogate。 */
        InputTitle: string | null;
        CreateDocumentRequest: {
            title?: components["schemas"]["InputTitle"];
            content: components["schemas"]["DocumentContent"];
            /**
             * Format: uuid
             * @description 可选客户端操作UUID；重试复用，账号内唯一；大小写归一化
             */
            operationId?: string | null;
            /**
             * Format: uuid
             * @description 归属活动父页面，null或省略表示根
             */
            parentId?: string | null;
            /** @description 可选同级零基位置；null或省略追加末尾 */
            position?: number | null;
        };
        SaveDocumentRequest: {
            /**
             * Format: int64
             * @description 最近读取的修订，必填；缺省或 null 为 400，修订不匹配为 409
             */
            baseRevision: number;
            title?: components["schemas"]["InputTitle"];
            content: components["schemas"]["DocumentContent"];
        };
        Document: {
            /** @description 不透明文档 ID */
            id: string;
            /** @description 当前拥有者账号 ID；请求不能指定该字段 */
            ownerId: string;
            title: string;
            content: components["schemas"]["DocumentContent"];
            /**
             * Format: int64
             * @description 创建为 1，每次成功保存增加 1
             */
            revision: number;
            createdAt: components["schemas"]["Instant"];
            updatedAt: components["schemas"]["Instant"];
        };
        DocumentSummary: {
            id: string;
            title: string;
            /** Format: int64 */
            revision: number;
            updatedAt: components["schemas"]["Instant"];
        };
        /** @description 唯一权威正文为schemaVersion=4和原生Tiptap editor树；拒绝原型版本、root字段和未知属性。根深度0，最多64深、50000节点、1048576 UTF-16文字及属性文本、100唯一资源；JSON总8MiB。blockId全篇唯一；表格最多100x100且合并几何/列宽一致；列比例15..85且总100、禁止嵌套columns。资源由可信owner批量验证filename/MIME/size和用途。 */
        DocumentContent: {
            /** @constant */
            schemaVersion: 4;
            editor: components["schemas"]["EditorDocument"];
        };
        MarkdownPreviewRequest: {
            /** @description 允许空串，最多262144个UTF-16单元；拒绝NUL/孤立surrogate。JSON请求总字节上限为8MiB。 */
            markdown: string;
        };
        MarkdownWarning: {
            /** @enum {string} */
            code: "html_as_text" | "image_as_text" | "unsafe_link" | "fence_info_as_text" | "lossy_format" | "asset_position_as_text" | "TASK_CHECKED_STATE_REMOVED";
            /** @description 固定中文说明，不含正文、URL或资源地址 */
            desc: string;
        };
        MarkdownImportResult: {
            content: components["schemas"]["DocumentContent"];
            warnings: components["schemas"]["MarkdownWarning"][];
        };
        MarkdownDocumentExport: {
            documentId: string;
            title: string;
            /** Format: int64 */
            revision: number;
            markdown: string;
            warnings: components["schemas"]["MarkdownWarning"][];
        };
        MarkdownPreviewResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["MarkdownImportResult"];
        };
        MarkdownExportResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["MarkdownDocumentExport"];
        };
        Error: {
            /**
             * @description 稳定错误编码；客户端据此分支
             * @enum {string}
             */
            code: "authorization_pending" | "slow_down" | "device_authorization_denied" | "device_authorization_expired" | "device_authorization_consumed" | "device_authorization_decided" | "tag_exists" | "method_not_allowed" | "unsupported_media_type" | "invalid_input" | "unauthenticated" | "invalid_credentials" | "not_found" | "revision_conflict" | "operation_conflict" | "account_exists" | "rate_limited" | "payload_too_large" | "dependency_unavailable" | "internal_error" | "preview_mismatch" | "agent_model_unavailable" | "agent_sandbox_unavailable" | "agent_budget_exhausted" | "agent_lease_lost" | "scope_required" | "agent_result_expired" | "agent_resync_required";
            /** @description 中文错误含义，不用作客户端分支判断 */
            desc: string;
            /** @description 所有错误显式为 null，不省略 */
            data: null;
        };
        Health: {
            /** @description Actuator 状态；就绪成功为 UP */
            status: string;
        };
        LoginResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["LoginResult"];
        };
        UserResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["User"];
        };
        DocumentResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["Document"];
        };
        DocumentListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["DocumentSummary"][];
        };
        EmptyResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: null;
        };
        DocumentVersionSummary: {
            /** Format: int64 */
            revision: number;
            title: string;
            savedAt: components["schemas"]["Instant"];
        };
        DocumentVersion: {
            documentId: string;
            /** Format: int64 */
            revision: number;
            title: string;
            content: components["schemas"]["DocumentContent"];
            savedAt: components["schemas"]["Instant"];
        };
        RestoreDocumentRequest: {
            /**
             * Format: int64
             * @description 已读取的当前文档修订，必填；缺省、null 或小于 1 为 400
             */
            baseRevision: number;
        };
        DocumentVersionListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["HistoryPage"];
        };
        DocumentVersionResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["DocumentVersion"];
        };
        DocumentTreeNode: {
            id: string;
            title: string;
            /** @description 自己的父文档 ID；根显式为 null，不省略 */
            parentId: string | null;
            /** @description 同级从 0 开始的连续位置 */
            position: number;
        };
        MoveDocumentTreeRequest: {
            /** @description 目标父文档；缺省或 null 表示根 */
            parentId?: string | null;
            /**
             * Format: int32
             * @description 移除当前节点后的同级插入位置，超出动态范围为 400，必填且不接受 null
             */
            position: number;
        };
        DocumentTreeResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["DocumentTreeNode"][];
        };
        TrashSummary: {
            id: string;
            title: string;
            /** Format: int64 */
            revision: number;
            trashedAt: components["schemas"]["Instant"];
        };
        TrashListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: {
                items: components["schemas"]["TrashSummary"][];
                /** Format: int64 */
                total: number;
                page: number;
                pageSize: number;
            };
        };
        Tag: {
            id: string;
            ownerId: string;
            name: string;
            createdAt: components["schemas"]["Instant"];
        };
        TagNameRequest: {
            /** @description strip后1..50码点；拒剩余ISO控制/NUL/孤立surrogate，同owner lower(name)唯一 */
            name: string;
        };
        ReplaceDocumentTagsRequest: {
            /** @description 最多20唯一且属于自己的标签ID；[]清空，缺省/null/空白项/控制符/孤立surrogate拒绝 */
            tagIds: string[];
        };
        TagResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["Tag"];
        };
        TagListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["Tag"][];
        };
        DocumentTagsResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["Tag"][];
        };
        Asset: {
            id: string;
            /** @description 不全为空白；禁止/、反斜杠、ISO控制/NUL/孤立surrogate及单独.或..，保留普通名称空格 */
            fileName: string;
            /** @description 小写无参数type/subtype，缺省application/octet-stream；仅元数据，不决定下载执行方式 */
            contentType: string;
            /**
             * Format: int64
             * @description 原始字节数
             */
            size: number;
            /** @description 原始字节SHA-256小写十六进制 */
            sha256: string;
            createdAt: components["schemas"]["Instant"];
        };
        AssetResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["Asset"];
        };
        AssetListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["Asset"][];
        };
        AssetUploadInput: {
            /**
             * Format: uuid
             * @description 本次客户端操作的幂等标识，同owner重复必须保持所有输入一致
             */
            operationId: string;
            fileName: string;
            /** @description 无参数媒体类型；签名和确认使用规范化值 */
            contentType: string;
            /** Format: int64 */
            size: number;
            sha256: string;
        };
        AssetUploadTicket: {
            asset: components["schemas"]["Asset"];
            /** @enum {string} */
            status: "pending" | "completed";
            /** @enum {string|null} */
            method: "PUT" | null;
            /**
             * Format: uri
             * @description 短时S3能力URL，不记录或缓存；completed时null
             */
            url: string | null;
            /** @description 仅本次S3 PUT签名头；禁止添加业务Bearer/Cookie；Host及Content-Length由HTTP栈自动提供 */
            headers: {
                [key: string]: string;
            };
            expiresAt: components["schemas"]["Instant"];
        };
        AssetUploadTicketResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AssetUploadTicket"];
        };
        AttachAssetRequest: {
            /** @description 已上传且属于自己的附件ID，必填非空白，最多36个UTF-16单元 */
            assetId: string;
        };
        /** @description 原生节点类型判别联合；子结构、预算、重复blockId及资源规则由服务端整体校验。省略和显式null按当前编辑器原样保存。 */
        EditorNode: components["schemas"]["EditorParagraph"] | components["schemas"]["EditorHeading"] | components["schemas"]["EditorBlockquote"] | components["schemas"]["EditorBulletList"] | components["schemas"]["EditorOrderedList"] | components["schemas"]["EditorTaskList"] | components["schemas"]["EditorListItem"] | components["schemas"]["EditorTaskItem"] | components["schemas"]["EditorCodeBlock"] | components["schemas"]["EditorHorizontalRule"] | components["schemas"]["EditorCallout"] | components["schemas"]["EditorDetails"] | components["schemas"]["EditorDetailsSummary"] | components["schemas"]["EditorDetailsContent"] | components["schemas"]["EditorColumns"] | components["schemas"]["EditorColumn"] | components["schemas"]["EditorTable"] | components["schemas"]["EditorTableRow"] | components["schemas"]["EditorTableCell"] | components["schemas"]["EditorTableHeader"] | components["schemas"]["EditorAssetImage"] | components["schemas"]["EditorAttachment"] | components["schemas"]["EditorHtmlEmbed"] | components["schemas"]["EditorDiagram"] | components["schemas"]["EditorDoc"] | components["schemas"]["EditorText"] | components["schemas"]["EditorHardBreak"] | components["schemas"]["EditorInternalLink"];
        EditorParagraph: {
            /** @constant */
            type: "paragraph";
            attrs: {
                blockId: string;
                /** @enum {string|null} */
                textAlign?: "left" | "center" | "right" | null;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorHeading: {
            /** @constant */
            type: "heading";
            attrs: {
                blockId: string;
                /** @enum {string|null} */
                textAlign?: "left" | "center" | "right" | null;
                level?: number;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorBlockquote: {
            /** @constant */
            type: "blockquote";
            attrs: {
                blockId: string;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorBulletList: {
            /** @constant */
            type: "bulletList";
            attrs: {
                blockId: string;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorOrderedList: {
            /** @constant */
            type: "orderedList";
            attrs: {
                blockId: string;
                start?: number;
                /** @enum {string|null} */
                type?: "1" | "a" | "A" | "i" | "I" | null;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorTaskList: {
            /** @constant */
            type: "taskList";
            attrs: {
                blockId: string;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorListItem: {
            /** @constant */
            type: "listItem";
            attrs: {
                blockId: string;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorTaskItem: {
            /** @constant */
            type: "taskItem";
            attrs: {
                blockId: string;
                checked?: boolean;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorCodeBlock: {
            /** @constant */
            type: "codeBlock";
            attrs: {
                blockId: string;
                language?: string | null;
                widthPercent?: number;
                /** @enum {string} */
                alignment?: "left" | "center" | "right";
                blockHeight?: number | null;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorHorizontalRule: {
            /** @constant */
            type: "horizontalRule";
            attrs: {
                blockId: string;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorCallout: {
            /** @constant */
            type: "callout";
            attrs: {
                blockId: string;
                /** @enum {string} */
                kind: "note" | "tip" | "warning";
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorDetails: {
            /** @constant */
            type: "details";
            attrs: {
                blockId: string;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorDetailsSummary: {
            /** @constant */
            type: "detailsSummary";
            attrs: {
                blockId: string;
                /** @enum {string|null} */
                textAlign?: "left" | "center" | "right" | null;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorDetailsContent: {
            /** @constant */
            type: "detailsContent";
            attrs: {
                blockId: string;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorColumns: {
            /** @constant */
            type: "columns";
            attrs: {
                blockId: string;
                ratios: number[];
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorColumn: {
            /** @constant */
            type: "column";
            attrs: {
                blockId: string;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorTable: {
            /** @constant */
            type: "table";
            attrs: {
                blockId: string;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorTableRow: {
            /** @constant */
            type: "tableRow";
            attrs: {
                blockId: string;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorTableCell: {
            /** @constant */
            type: "tableCell";
            attrs: {
                blockId: string;
                colspan?: number;
                rowspan?: number;
                colwidth?: number[] | null;
                /** @enum {string|null} */
                align?: "left" | "center" | "right" | null;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorTableHeader: {
            /** @constant */
            type: "tableHeader";
            attrs: {
                blockId: string;
                colspan?: number;
                rowspan?: number;
                colwidth?: number[] | null;
                /** @enum {string|null} */
                align?: "left" | "center" | "right" | null;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorAssetImage: {
            /** @constant */
            type: "assetImage";
            attrs: {
                blockId: string;
                /** Format: uuid */
                assetId: string;
                filename: string;
                mimeType: string;
                size: number;
                alt?: string | null;
                widthPercent?: number;
                /** @enum {string} */
                alignment?: "left" | "center" | "right";
                blockHeight?: number | null;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorAttachment: {
            /** @constant */
            type: "attachment";
            attrs: {
                blockId: string;
                /** Format: uuid */
                assetId: string;
                filename: string;
                mimeType: string;
                size: number;
                alt?: string | null;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorHtmlEmbed: {
            /** @constant */
            type: "htmlEmbed";
            attrs: {
                blockId: string;
                /** Format: uuid */
                assetId: string;
                filename: string;
                mimeType: string;
                size: number;
                title: string;
                caption?: string | null;
                height: number;
                externalResources: boolean;
                widthPercent?: number;
                /** @enum {string} */
                alignment?: "left" | "center" | "right";
                blockHeight?: number | null;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorDiagram: {
            /** @constant */
            type: "diagram";
            attrs: {
                blockId: string;
                /** Format: uuid */
                sourceAssetId?: string | null;
                /** Format: uuid */
                previewAssetId?: string | null;
                title?: string;
                widthPercent?: number;
                /** @enum {string} */
                alignment?: "left" | "center" | "right";
                blockHeight?: number | null;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorDoc: {
            /** @constant */
            type: "doc";
            attrs?: Record<string, never> | null;
            text?: null;
            content: components["schemas"]["EditorNode"][];
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorText: {
            /** @constant */
            type: "text";
            attrs?: Record<string, never> | null;
            text: string;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorHardBreak: {
            /** @constant */
            type: "hardBreak";
            attrs?: Record<string, never> | null;
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorInternalLink: {
            /** @constant */
            type: "internalLink";
            attrs: {
                /** Format: uuid */
                targetDocumentId: string;
                targetBlockId?: string | null;
                label: string;
            };
            text?: null;
            content?: components["schemas"]["EditorNode"][] | null;
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorDocument: {
            /** @constant */
            type: "doc";
            attrs?: Record<string, never> | null;
            text?: null;
            content: components["schemas"]["EditorNode"][];
            marks?: components["schemas"]["EditorMark"][] | null;
        };
        EditorMark: components["schemas"]["EditorMarkBold"] | components["schemas"]["EditorMarkItalic"] | components["schemas"]["EditorMarkStrike"] | components["schemas"]["EditorMarkUnderline"] | components["schemas"]["EditorMarkCode"] | components["schemas"]["EditorMarkHighlight"] | components["schemas"]["EditorMarkTextColor"] | components["schemas"]["EditorMarkLink"];
        EditorMarkBold: {
            /** @constant */
            type: "bold";
            attrs?: Record<string, never> | null;
        };
        EditorMarkItalic: {
            /** @constant */
            type: "italic";
            attrs?: Record<string, never> | null;
        };
        EditorMarkStrike: {
            /** @constant */
            type: "strike";
            attrs?: Record<string, never> | null;
        };
        EditorMarkUnderline: {
            /** @constant */
            type: "underline";
            attrs?: Record<string, never> | null;
        };
        EditorMarkCode: {
            /** @constant */
            type: "code";
            attrs?: Record<string, never> | null;
        };
        EditorMarkHighlight: {
            /** @constant */
            type: "highlight";
            attrs?: {
                /** @enum {string|null} */
                color?: "#e8e6e1" | "#f8dfe0" | "#fae8cf" | "#dcecdf" | "#dce9fa" | "#eddff5" | null;
            } | null;
        };
        EditorMarkTextColor: {
            /** @constant */
            type: "textColor";
            attrs: {
                /** @enum {string} */
                color: "#66645f" | "#a52f36" | "#975112" | "#326b46" | "#245ea8" | "#7945a0";
            };
        };
        EditorMarkLink: {
            /** @constant */
            type: "link";
            attrs: {
                href: string;
                /** @enum {string|null} */
                target?: "_blank" | "_self" | "_parent" | "_top" | null;
                rel?: string | null;
                class?: string | null;
                title?: string | null;
            };
        };
        NavigationItem: {
            id: string;
            title: string;
            revision: number;
            updatedAt: components["schemas"]["Instant"];
            parentId: string | null;
            position: number;
            visitedAt: components["schemas"]["Instant"] | null;
        };
        NavigationResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: {
                favorites: components["schemas"]["NavigationItem"][];
                recent: components["schemas"]["NavigationItem"][];
            };
        };
        FavoriteRequest: {
            favorite: boolean;
        };
        FavoriteResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: {
                documentId: string;
                favorite: boolean;
            };
        };
        VisitResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: {
                documentId: string;
                visitedAt: components["schemas"]["Instant"];
            };
        };
        Preferences: {
            /** @enum {string} */
            theme: "system" | "light" | "dark";
            /** @enum {string} */
            documentFont: "sans" | "serif";
            /** @enum {string} */
            documentWidth: "standard" | "wide";
        };
        /** @description 至少一个字段；缺省保留，显式null拒绝。不同字段并发patch不会覆盖其他值。 */
        PreferencesPatch: {
            /** @enum {string} */
            theme?: "system" | "light" | "dark";
            /** @enum {string} */
            documentFont?: "sans" | "serif";
            /** @enum {string} */
            documentWidth?: "standard" | "wide";
        };
        PreferencesResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["Preferences"];
        };
        HistoryEntry: {
            /** Format: int64 */
            revision: number;
            title: string;
            savedAt: components["schemas"]["Instant"];
            /** @enum {integer} */
            contentSchemaVersion: 1 | 2 | 3 | 4;
            checkpointedAt?: components["schemas"]["Instant"];
            summary?: string;
        };
        HistoryPage: {
            items: components["schemas"]["HistoryEntry"][];
            /** @description 首个尚未返回的正整数修订；结束为null */
            nextCursor: string | null;
        };
        CheckpointRequest: {
            /** Format: int64 */
            baseRevision: number;
            summary?: string | null;
        };
        CheckpointResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["HistoryEntry"];
        };
        Backlink: {
            sourceDocumentId: string;
            sourceTitle: string;
            sourceExcerpt: string;
            sourceBlockId: string;
            targetBlockId?: string;
        };
        DocumentLink: {
            sourceBlockId: string;
            /** Format: uuid */
            targetDocumentId: string;
            targetBlockId?: string;
            sourceExcerpt: string;
        };
        BacklinkListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["Backlink"][];
        };
        DocumentLinkListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["DocumentLink"][];
        };
        DocumentSearchItem: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "document";
            title: string;
            snippet: string;
            /** @enum {string} */
            matchedBy: "title" | "tag" | "body";
            score: number;
            updatedAt: components["schemas"]["Instant"];
            documentId: string;
            sourceBlockId?: string;
        };
        CaptureSearchItem: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "capture";
            title: string;
            snippet: string;
            /** @enum {string} */
            matchedBy: "title" | "note" | "raw";
            score: number;
            updatedAt: components["schemas"]["Instant"];
            captureId: string;
            /** @enum {string} */
            kind: "note" | "link" | "quote" | "image";
            sourceUrl?: string;
        };
        GlobalSearchPage: {
            items: (components["schemas"]["DocumentSearchItem"] | components["schemas"]["CaptureSearchItem"])[];
            nextCursor: string | null;
        };
        GlobalSearchResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["GlobalSearchPage"];
        };
        CaptureDocumentReference: {
            /** Format: uuid */
            id: string;
            title: string;
            /** Format: int64 */
            revision: number;
            trashed: boolean;
        };
        Capture: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: "note" | "link" | "quote" | "image";
            /** @enum {string} */
            source: "web" | "cli" | "extension" | "agent";
            rawText: string;
            sourceUrl: string | null;
            userTitle: string | null;
            note: string | null;
            displayTitle: string;
            assetIds: string[];
            tags: string[];
            /** @enum {string} */
            organizationState: "pending" | "organized" | "archived";
            /** @enum {string|null} */
            archivedFrom: "pending" | "organized" | null;
            /** Format: int64 */
            revision: number;
            /** Format: date-time */
            trashedAt: string | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            linkedDocuments: components["schemas"]["CaptureDocumentReference"][];
            previewTitle: string | null;
            previewDescription: string | null;
            previewSiteName: string | null;
            /** @description 禁止远程图片抓取，固定null */
            previewImageAssetId: null;
            /** @enum {string|null} */
            previewStatus: "pending" | "ready" | "unavailable" | null;
            /** @enum {integer|null} */
            previewSourceRevision: 1 | null;
        };
        CaptureCreateRequest: {
            /** Format: uuid */
            clientOperationId: string;
            rawText: string;
            /**
             * @default web
             * @enum {string}
             */
            source: "web" | "cli" | "extension";
            /** @description HTTP(S)且不含userinfo；原文为完整安全URL且未指定时自动识别，不访问远程 */
            sourceUrl?: string | null;
            userTitle?: string | null;
            note?: string | null;
            /** @default [] */
            assetIds: string[];
            /** @default [] */
            tags: string[];
        };
        /** @description baseRevision必填，userTitle/note/tags至少提供一项；省略保持原值，标题与备注显式null清空，标签传数组整集合替换。未知字段和类型转换拒绝。 */
        CaptureEditRequest: {
            /** Format: int64 */
            baseRevision: number;
            userTitle?: string | null;
            note?: string | null;
            tags?: string[];
        };
        CaptureTagSummary: {
            name: string;
            /** Format: int64 */
            count: number;
        };
        CaptureTagList: {
            items: components["schemas"]["CaptureTagSummary"][];
        };
        CaptureTagListResponse: {
            /** @enum {string} */
            code: "success";
            /** @enum {string} */
            desc: "成功";
            data: components["schemas"]["CaptureTagList"];
        };
        CaptureRelatedDocument: {
            /** Format: uuid */
            documentId: string;
            title: string;
            /** @enum {string} */
            matchedBy: "title" | "tag" | "body";
            reason: string;
        };
        CaptureDuplicateSummary: {
            /** Format: uuid */
            id: string;
            displayTitle: string;
            /** @enum {string} */
            organizationState: "pending" | "organized" | "archived";
            /** Format: date-time */
            createdAt: string;
        };
        CaptureRelated: {
            items: components["schemas"]["CaptureRelatedDocument"][];
            duplicateCaptures: components["schemas"]["CaptureDuplicateSummary"][];
        };
        CaptureRelatedResponse: {
            /** @enum {string} */
            code: "success";
            /** @enum {string} */
            desc: "成功";
            data: components["schemas"]["CaptureRelated"];
        };
        CaptureRevisionRequest: {
            /** Format: int64 */
            baseRevision: number;
        };
        CaptureLinksRequest: {
            /** Format: int64 */
            baseRevision: number;
            documentIds: string[];
        };
        CapturePage: {
            items: components["schemas"]["Capture"][];
            /** Format: int64 */
            total: number;
            page: number;
            pageSize: number;
        };
        CaptureResponse: {
            /** @enum {string} */
            code: "success";
            /** @enum {string} */
            desc: "成功";
            data: components["schemas"]["Capture"];
        };
        CapturePageResponse: {
            /** @enum {string} */
            code: "success";
            /** @enum {string} */
            desc: "成功";
            data: components["schemas"]["CapturePage"];
        };
        PublishingSiteLink: {
            label: string;
            /** Format: uri */
            url: string;
        };
        PublishingSiteConfig: {
            siteKey: string;
            name: string;
            tagline: string;
            role: string;
            introduction: string;
            about: components["schemas"]["DocumentContent"];
            avatarAssetId?: string | null;
            links: components["schemas"]["PublishingSiteLink"][];
        };
        PublishingTag: {
            name: string;
            slug: string;
        };
        PublishingMetadata: {
            title: string;
            slug: string;
            summary: string;
            tags: components["schemas"]["PublishingTag"][];
            pinned: boolean;
            coverAssetId?: string | null;
            downloadAssetIds: string[];
        };
        PublishingSiteRecord: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            ownerId: string;
            revision: number;
            draft: components["schemas"]["PublishingSiteConfig"];
            currentVersionId?: string | null;
        };
        PublishingPostRecord: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            ownerId: string;
            /** Format: uuid */
            siteId: string;
            /** Format: uuid */
            sourceDocumentId: string;
            revision: number;
            metadata: components["schemas"]["PublishingMetadata"];
            currentVersionId?: string | null;
            fixedSlug?: string | null;
            publishedAt?: string | null;
        };
        PublishingHeading: {
            anchor: string;
            title: string;
            level: number;
        };
        PublishingProjection: {
            html: string;
            text: string;
            headings: components["schemas"]["PublishingHeading"][];
            warnings: ("private_link_as_text" | "resource_not_public" | "html_download_only")[];
        };
        PublishingMediaBinding: {
            key?: string | null;
            /** Format: uuid */
            assetId: string;
            filename: string;
            mimeType: string;
            size: number;
            /** @description 是否强制使用附件下载响应，与显式下载授权分开。 */
            download: boolean;
            /** @description 用户是否显式授权下载；同一图片可同时展示并提供下载入口。 */
            downloadAllowed: boolean;
            /** @enum {string} */
            role: "image" | "download" | "cover" | "avatar" | "retained";
        };
        PublishingSourceTag: {
            /** Format: uuid */
            id: string;
            name: string;
        };
        PublishingDocumentSnapshot: {
            /** Format: uuid */
            id: string;
            title: string;
            content: components["schemas"]["DocumentContent"];
            revision: number;
            /** Format: date-time */
            updatedAt: string;
            tags: components["schemas"]["PublishingSourceTag"][];
        };
        PublishingSnapshot: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            ownerId: string;
            /** Format: uuid */
            siteId: string;
            postId?: string | null;
            /** @enum {string} */
            kind: "post" | "site";
            baseRevision: number;
            siteRevision: number;
            source?: components["schemas"]["PublishingDocumentSnapshot"] | null;
            metadata?: components["schemas"]["PublishingMetadata"] | null;
            site?: components["schemas"]["PublishingSiteConfig"] | null;
            projection: components["schemas"]["PublishingProjection"];
            resources: components["schemas"]["PublishingMediaBinding"][];
            version: number;
            /** Format: date-time */
            expiresAt: string;
        };
        PublishingPreview: {
            preview: components["schemas"]["PublishingSnapshot"];
            html: string;
        };
        PublishingReceipt: {
            /** Format: uuid */
            ownerId: string;
            revision: number;
            versionId?: string | null;
            version: number;
            /** @enum {string} */
            status: "published" | "withdrawn";
            url?: string | null;
            publishedAt?: string | null;
        };
        PublishingSource: {
            post?: components["schemas"]["PublishingPostRecord"] | null;
            sourceRevision: number;
            sourceTitle: string;
            publishedSourceRevision?: number | null;
        };
        PublishingSiteInput: {
            baseRevision: number;
            draft: components["schemas"]["PublishingSiteConfig"];
        };
        PublishingRevisionInput: {
            baseRevision: number;
        };
        PublishingDraftInput: {
            /** Format: uuid */
            sourceDocumentId: string;
            baseRevision: number;
            metadata: components["schemas"]["PublishingMetadata"];
        };
        PublishingPrepareInput: {
            /** Format: uuid */
            postId: string;
            baseRevision: number;
            sourceRevision: number;
        };
        PublishingConfirmInput: {
            /** Format: uuid */
            previewId: string;
            /** Format: uuid */
            operationId: string;
        };
        PublishingWithdrawInput: {
            baseRevision: number;
            /** Format: uuid */
            operationId: string;
        };
        PublicBlogSite: {
            siteKey: string;
            name: string;
            tagline: string;
            role: string;
            introduction: string;
            aboutHtml: string;
            avatar?: string | null;
            links: components["schemas"]["PublishingSiteLink"][];
            version: number;
        };
        PublicBlogDownload: {
            filename: string;
            mimeType: string;
            size: number;
            url: string;
        };
        PublicBlogSummary: {
            /** Format: uuid */
            id: string;
            slug: string;
            title: string;
            summary: string;
            tags: components["schemas"]["PublishingTag"][];
            pinned: boolean;
            cover?: string | null;
            /** Format: date-time */
            publishedAt: string;
            /** Format: date-time */
            updatedAt: string;
            readingMinutes: number;
        };
        PublicBlogPost: {
            summary: components["schemas"]["PublicBlogSummary"];
            html: string;
            headings: components["schemas"]["PublishingHeading"][];
            downloads: components["schemas"]["PublicBlogDownload"][];
            version: number;
        };
        PublicBlogTagCount: {
            name: string;
            slug: string;
            count: number;
        };
        PublishingPostsPage: {
            items: components["schemas"]["PublishingPostRecord"][];
            total: number;
            page: number;
            pageSize: number;
        };
        PublicBlogPostsPage: {
            items: components["schemas"]["PublicBlogSummary"][];
            total: number;
            page: number;
            pageSize: number;
        };
        PublicBlogTagsPage: {
            items: components["schemas"]["PublicBlogTagCount"][];
            total: number;
            page: number;
            pageSize: number;
        };
        PublishingError: {
            code: string;
            desc: string;
            data: null;
        };
        CaptureSelection: {
            /** Format: uuid */
            id: string;
            /** Format: int64 */
            baseRevision: number;
        };
        CaptureCreatePreviewRequest: {
            /** Format: uuid */
            clientOperationId: string;
            /**
             * @default create
             * @enum {string}
             */
            mode: "create";
            /** @description 按材料顺序，不允许重复卡片ID，即使baseRevision不同 */
            items: components["schemas"]["CaptureSelection"][];
            title: string;
            /** Format: uuid */
            parentId?: string | null;
            position?: number | null;
        };
        CaptureAppendPreviewRequest: {
            /** Format: uuid */
            clientOperationId: string;
            /** @enum {string} */
            mode: "append";
            /** @description 按材料顺序，不允许重复卡片ID，即使baseRevision不同 */
            items: components["schemas"]["CaptureSelection"][];
            /** Format: uuid */
            targetDocumentId: string;
            /** Format: int64 */
            targetBaseRevision: number;
        };
        /** @description create缺省；append不接受title/parentId/position，包括显式null；只追加原生schema4页面，不隐式升级旧局部正文 */
        CapturePreviewRequest: components["schemas"]["CaptureCreatePreviewRequest"] | components["schemas"]["CaptureAppendPreviewRequest"];
        CapturePreview: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            mode: "create" | "append";
            title: string;
            /** Format: uuid */
            parentId: string | null;
            position: number | null;
            /** Format: uuid */
            targetDocumentId: string | null;
            /** Format: int64 */
            targetBaseRevision: number | null;
            /** @description 按材料顺序，不允许重复卡片ID，即使baseRevision不同 */
            items: components["schemas"]["CaptureSelection"][];
            content: components["schemas"]["DocumentContent"];
            digest: string;
            /** Format: date-time */
            expiresAt: string;
        };
        CaptureChange: {
            /** Format: uuid */
            id: string;
            /** Format: int64 */
            revision: number;
            /** @enum {string} */
            organizationState: "pending" | "organized" | "archived";
            /** Format: date-time */
            trashedAt: string | null;
        };
        CaptureConfirmationRequest: {
            digest: string;
        };
        CaptureConfirmationReceipt: {
            /** Format: uuid */
            documentId: string;
            /** Format: int64 */
            revision: number;
            items: components["schemas"]["CaptureChange"][];
        };
        CaptureBatchLifecycleRequest: {
            /** Format: uuid */
            clientOperationId: string;
            /** @description 按材料顺序，不允许重复卡片ID，即使baseRevision不同 */
            items: components["schemas"]["CaptureSelection"][];
            /** @enum {string} */
            action: "archive" | "unarchive" | "trash" | "restore";
        };
        CaptureBatchLinkRequest: {
            /** Format: uuid */
            clientOperationId: string;
            /** @description 按材料顺序，不允许重复卡片ID，即使baseRevision不同 */
            items: components["schemas"]["CaptureSelection"][];
            /** @enum {string} */
            action: "link";
            documentIds: string[];
        };
        /** @description 生命周期操作不能提供documentIds；link向每张卡片添加目标并保留旧关联，只验证至少对一张卡片新增的目标必须活动且归属正确 */
        CaptureBatchRequest: components["schemas"]["CaptureBatchLifecycleRequest"] | components["schemas"]["CaptureBatchLinkRequest"];
        CaptureBatchReceipt: {
            /** Format: uuid */
            clientOperationId: string;
            /** @enum {string} */
            action: "archive" | "unarchive" | "trash" | "restore" | "link";
            items: components["schemas"]["CaptureChange"][];
        };
        CapturePreviewResponse: {
            /** @enum {string} */
            code: "success";
            /** @enum {string} */
            desc: "成功";
            data: components["schemas"]["CapturePreview"];
        };
        CaptureConfirmationResponse: {
            /** @enum {string} */
            code: "success";
            /** @enum {string} */
            desc: "成功";
            data: components["schemas"]["CaptureConfirmationReceipt"];
        };
        CaptureBatchResponse: {
            /** @enum {string} */
            code: "success";
            /** @enum {string} */
            desc: "成功";
            data: components["schemas"]["CaptureBatchReceipt"];
        };
        DeviceAuthorizeRequest: {
            displayName: string;
        };
        DeviceTokenRequest: {
            deviceCode: string;
        };
        DeviceInspectRequest: {
            /** @description 人类确认代码ABCD-EFGH，不能用于API鉴权 */
            userCode: string;
        };
        DeviceDecisionRequest: {
            userCode: string;
            /** @enum {string} */
            decision: "allow" | "deny";
        };
        DeviceGrant: {
            /** @description 敏感一次性设备代码，仅在响应与轮询请求体中传递，不能进入URL或日志 */
            deviceCode: string;
            userCode: string;
            /** Format: uri */
            verificationUri: string;
            /**
             * Format: uri
             * @description 仅包含人类确认代码，不能包含deviceCode
             */
            verificationUriComplete: string;
            /** @constant */
            expiresIn: 600;
            /** @constant */
            interval: 5;
        };
        DeviceInspection: {
            displayName: string;
            /** @enum {string} */
            status: "pending" | "approved" | "denied" | "consumed" | "expired";
            createdAt: components["schemas"]["Instant"];
            expiresAt: components["schemas"]["Instant"];
        };
        DeviceDecision: {
            /** @enum {string} */
            status: "approved" | "denied";
        };
        DeviceSession: {
            /** Format: uuid */
            id: string;
            clientName: string;
            createdAt: components["schemas"]["Instant"];
            expiresAt: components["schemas"]["Instant"];
            /** Format: date-time */
            revokedAt: string | null;
        };
        DeviceSessionPage: {
            items: components["schemas"]["DeviceSession"][];
            /** Format: int64 */
            total: number;
            page: number;
            pageSize: number;
        };
        DeviceGrantResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["DeviceGrant"];
        };
        DeviceInspectionResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["DeviceInspection"];
        };
        DeviceDecisionResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["DeviceDecision"];
        };
        DeviceSessionPageResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["DeviceSessionPage"];
        };
        ExchangeWarning: {
            path: string;
            code: string;
            desc: string;
        };
        ExchangePlannedDocument: {
            /** Format: uuid */
            id: string;
            path: string;
            title: string;
            /** Format: uuid */
            parentId?: string | null;
            position: number;
            tags: string[];
            content: components["schemas"]["DocumentContent"];
            /** @description 手工附件临时标识，确认映射为本次实际上传资源并同事务绑定 */
            attachmentIds: string[];
        };
        ExchangeImportPreview: {
            digest: string;
            documents: components["schemas"]["ExchangePlannedDocument"][];
            /** Format: int32 */
            assetCount: number;
            warnings: components["schemas"]["ExchangeWarning"][];
        };
        ExchangeImportedDocument: {
            /** Format: uuid */
            id: string;
            path: string;
            title: string;
        };
        ExchangeImportOperation: {
            /** Format: uuid */
            operationId: string;
            digest: string;
            /** @enum {string} */
            state: "uploading" | "failed" | "completed";
            uploadedAssetIds: string[];
            documents: components["schemas"]["ExchangeImportedDocument"][];
            warnings: components["schemas"]["ExchangeWarning"][];
            /** Format: date-time */
            createdAt: string;
        };
        ExchangeExportInput: {
            documentIds: string[];
            includeDescendants: boolean;
        };
        ExchangeImportPreviewResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["ExchangeImportPreview"];
        };
        ExchangeImportOperationResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["ExchangeImportOperation"];
        };
        PublishingManagementTag: {
            name: string;
            slug: string;
            names: string[];
            /** Format: int64 */
            count: number;
        };
        PublishingManagementTagsPage: {
            items: components["schemas"]["PublishingManagementTag"][];
            total: number;
            page: number;
            pageSize: number;
        };
        PublishingTagChangeInput: {
            slug: string;
            replacement: components["schemas"]["PublishingTag"] | null;
            posts: {
                /** Format: uuid */
                id: string;
                /** Format: int64 */
                baseRevision: number;
            }[];
        };
        ApplicationView: {
            /**
             * Format: uri
             * @description 可信配置的Web入口origin，与设备verificationUri一致
             */
            webOrigin: string;
        };
        ApplicationResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["ApplicationView"];
        };
        CaptureWebMetadata: {
            title?: string | null;
            description?: string | null;
            siteName?: string | null;
            /** Format: uri */
            canonicalUrl?: string | null;
        };
        CaptureUrlPreview: {
            /** Format: uuid */
            captureId: string;
            /** @enum {string} */
            status: "pending" | "ready" | "unavailable";
            metadata?: components["schemas"]["CaptureWebMetadata"] | null;
            /** @enum {string|null} */
            errorCode?: "blocked_target" | "too_many_redirects" | "too_large" | "non_html" | "http_4xx" | "http_5xx" | "network_error" | "parse_error" | null;
            /** Format: date-time */
            checkedAt?: string | null;
        };
        ContentEditOperation: components["schemas"]["InsertBlocksEdit"] | components["schemas"]["ReplaceBlockEdit"] | components["schemas"]["SetContentEdit"] | components["schemas"]["SetAttributesEdit"] | components["schemas"]["ReplaceTextEdit"] | components["schemas"]["MoveBlocksEdit"] | components["schemas"]["DeleteBlocksEdit"];
        InsertBlocksEdit: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "insert_blocks";
            parentBlockId?: string | null;
            beforeBlockId?: string | null;
            nodes?: components["schemas"]["EditorNode"][];
            markdown?: string;
        } & (unknown | unknown);
        ReplaceBlockEdit: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "replace_block";
            blockId: string;
            node: components["schemas"]["EditorNode"];
        };
        SetContentEdit: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "set_content";
            blockId: string;
            content: components["schemas"]["EditorNode"][];
        };
        SetAttributesEdit: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "set_attributes";
            blockId: string;
            /** @description 在原生节点边界校验具体属性；禁止blockId。 */
            attributes: {
                [key: string]: unknown;
            };
        };
        ReplaceTextEdit: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "replace_text";
            blockId: string;
            text: string;
            replacement: string;
            expectedOccurrences?: number;
        };
        MoveBlocksEdit: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "move_blocks";
            blockIds: string[];
            parentBlockId?: string | null;
            beforeBlockId?: string | null;
        };
        DeleteBlocksEdit: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "delete_blocks";
            blockIds: string[];
        };
        /** @description 最多100项；仅改标题时操作可为空。整份计划共享50000节点/1048576 UTF16文字及8MiB JSON预算。 */
        ContentEditPlan: {
            /** Format: uuid */
            operationId: string;
            baseRevision: number;
            title?: string | null;
            operations: components["schemas"]["ContentEditOperation"][];
        };
        ContentEditPreview: {
            documentId: string;
            operationId: string;
            baseRevision: number;
            resultHash: string;
            changedBlockIds: string[];
            changedBlockCount: number;
            truncated: boolean;
            digest: string;
            title: string;
            warnings: components["schemas"]["MarkdownWarning"][];
        };
        ContentEditResult: {
            documentId: string;
            operationId: string;
            baseRevision: number;
            resultHash: string;
            changedBlockIds: string[];
            changedBlockCount: number;
            truncated: boolean;
            revision: number;
            replayed: boolean;
        };
        ContentEditCommitRequest: {
            plan: components["schemas"]["ContentEditPlan"];
            digest: string;
        };
        ContentReadResult: {
            documentId: string;
            revision: number;
            /** @constant */
            schemaVersion: 4;
            /** @enum {string} */
            view: "text" | "markdown" | "outline";
            blockId: string | null;
            text: string;
            nextCursor: string | null;
            warnings: components["schemas"]["MarkdownWarning"][];
        };
        ContentBlockResult: {
            documentId: string;
            revision: number;
            /** @constant */
            schemaVersion: 4;
            parentBlockId: string | null;
            node: components["schemas"]["EditorNode"];
        };
        ContentReadResultResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["ContentReadResult"];
        };
        ContentBlockResultResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["ContentBlockResult"];
        };
        ContentEditPreviewResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["ContentEditPreview"];
        };
        ContentEditResultResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["ContentEditResult"];
        };
        /** @description 会话元数据与具体事项入口；会话本身不具有任务完成状态。 */
        AgentConversation: {
            id: string;
            title: string;
            /** Format: int64 */
            sequence: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            /** @description 归属当前用户的排队/运行/停止任务，以及当前目标修订下未过期待确认提案；executing/unknown 不代表等待用户确认。 */
            attention: components["schemas"]["AgentConversationAttention"][];
        };
        AgentConversationAttention: {
            /** @enum {string} */
            kind: "task" | "approval";
            taskId: string;
            /** @description 任务入口为 null；审批入口为具体提案 ID。 */
            proposalId: string | null;
            title: string;
            /** @enum {string} */
            status: "queued" | "running" | "stopping" | "pending";
        };
        AgentExecutionSettingsValues: {
            /** Format: int64 */
            activeMillis: number;
            modelRequests: number;
            toolCalls: number;
            outputTokens: number;
        };
        AgentExecutionSettings: {
            /** Format: int64 */
            revision: number;
            requested: components["schemas"]["AgentExecutionSettingsValues"];
            effective: components["schemas"]["AgentExecutionSettingsValues"];
            deploymentBounds: components["schemas"]["AgentExecutionSettingsValues"];
            /** @description 因部署上限下调而受限的字段名 */
            limitedFields: ("activeMillis" | "modelRequests" | "toolCalls" | "outputTokens")[];
        };
        AgentExecutionSettingsMutation: {
            /** Format: uuid */
            operationId: string;
            /** Format: int64 */
            baseRevision: number;
            requested: components["schemas"]["AgentExecutionSettingsValues"];
        };
        AgentExecutionSettingsResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentExecutionSettings"];
        };
        AgentInFlightModelRequest: {
            /** Format: uuid */
            requestId: string;
            selectionRevision: number;
            model: {
                id: string;
                name: string;
                version: string;
            };
        };
        AgentToolServiceSettings: {
            /** @enum {string} */
            provider: "tavily" | "e2b";
            revision: number;
            enabled: boolean;
            credentialConfigured: boolean;
            templateId: string | null;
            credentialStorageReady: boolean;
            /** @description 仅表示配置完整且可解密，不代表远端连通性 */
            available: boolean;
            /** @description 仅E2B有效；默认false禁网，开启后仅允许沙箱出网，仍禁公网入站与业务凭据 */
            allowInternet: boolean;
        };
        AgentToolServiceSettingsMutation: {
            /** Format: uuid */
            operationId: string;
            baseRevision: number;
            enabled: boolean;
            /** @description null保留原Key；清除需clearCredential */
            apiKey?: string | null;
            /** @description E2B启用时必填；Tavily必须为空 */
            templateId?: string | null;
            clearCredential: boolean;
            /** @description E2B沙箱是否允许访问公网；默认false，Tavily必须为false或省略 */
            allowInternet?: boolean;
        };
        AgentToolServiceSettingsResponse: {
            code: string;
            desc: string;
            data: components["schemas"]["AgentToolServiceSettings"];
        };
        AgentModelSelection: {
            /** @enum {string} */
            source: "personal";
            /** Format: uuid */
            profileId: string;
            expectedModelVersion: string;
            expectedRevision: number;
            catalogRevision: number;
        };
        AgentModelProfileOptions: {
            reasoningEffort?: string | null;
            maxOutputTokens: number;
            requestTimeoutSeconds: number;
        };
        AgentModelProfile: {
            /** Format: uuid */
            id: string;
            revision: number;
            /** Format: uuid */
            configurationVersionId: string;
            name: string;
            baseUrl: string;
            modelName: string;
            enabled: boolean;
            archived: boolean;
            hasApiKey: boolean;
            reasoningSummary: boolean;
            options: components["schemas"]["AgentModelProfileOptions"];
            supportedEfforts: string[];
            /** @description 用户声明的图片能力；null 表示未知 */
            supportsVision?: boolean | null;
        };
        AgentModelProfileMutation: {
            /** Format: uuid */
            operationId: string;
            baseRevision: number;
            name: string;
            baseUrl: string;
            modelName: string;
            apiKey?: string | null;
            enabled: boolean;
            reasoningSummary?: boolean;
            reasoningEffort?: string | null;
            maxOutputTokens?: number | null;
            requestTimeoutSeconds?: number | null;
            supportedEfforts?: string[] | null;
            /** @description 未声明时为未知，带图请求在派发前暂停 */
            supportsVision?: boolean | null;
        };
        AgentModelCatalog: {
            revision: number;
            /** @enum {string|null} */
            defaultSource: "personal" | null;
            /** Format: uuid */
            defaultProfileId?: string | null;
            items: components["schemas"]["AgentModelProfile"][];
            /** Format: uuid */
            nextCursor?: string | null;
        };
        AgentModelCatalogHead: {
            /** @enum {string|null} */
            source: "personal" | null;
            /** Format: uuid */
            profileId?: string | null;
        };
        AgentModelDefaultMutation: {
            /** Format: uuid */
            operationId: string;
            catalogRevision: number;
            selection: components["schemas"]["AgentModelSelection"];
        };
        AgentModelArchiveMutation: {
            /** Format: uuid */
            operationId: string;
            baseRevision: number;
            catalogRevision: number;
            replacement?: components["schemas"]["AgentModelSelection"] | null;
        };
        AgentConversationModel: {
            revision: number;
            selection: components["schemas"]["AgentModelSelection"] | null;
        };
        AgentConversationModelMutation: {
            /** Format: uuid */
            operationId: string;
            baseSelectionRevision: number;
            selection: components["schemas"]["AgentModelSelection"];
        };
        AgentModelProfileResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentModelProfile"];
        };
        AgentModelCatalogResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentModelCatalog"];
        };
        AgentModelCatalogHeadResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentModelCatalogHead"];
        };
        AgentConversationModelResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentConversationModel"] | null;
        };
        AgentModel: {
            id: string;
            name: string;
            version: string;
            /** @enum {string} */
            apiStyle: "responses";
            available: boolean;
        };
        AgentExecutionInputs: {
            inputAssetIds?: string[];
        };
        AgentSandboxCapabilities: {
            available: boolean;
            missing: string[];
            maxInputAssets: number;
            /** Format: int64 */
            maxFileBytes: number;
            maxArtifactFiles: number;
            /** Format: int64 */
            maxArtifactBytes: number;
            maxOwnerSandboxes: number;
            /** @description 当前账号后续新预算轮次的生效模型次数 */
            modelRequests: number;
            /** @description 当前账号后续新预算轮次的生效工具额度 */
            toolCalls: number;
            /**
             * Format: int64
             * @description 当前账号后续新预算轮次的生效主动执行时长，不表示单实例租期
             */
            activeMillis: number;
            /** @description 当前账号E2B设置是否允许沙箱访问互联网 */
            internetEnabled: boolean;
        };
        AgentSandboxTask: {
            /** @enum {string} */
            status: "not_started" | "creating" | "running" | "idle" | "closing" | "unknown" | "closed" | "failed";
            outcome: string | null;
            resumable: boolean;
            /** Format: date-time */
            deadline: string | null;
            /** @enum {string} */
            executionStatus: "not_run" | "dispatching" | "succeeded" | "failed" | "unknown";
            /** @description 本次沙箱是否开启出网权限 */
            allowInternet?: boolean;
            /**
             * Format: date-time
             * @description 热保持截止时间；仅status=idle时非空
             */
            idleUntil?: string | null;
        };
        AgentWorkspaceInputAsset: {
            /** Format: uuid */
            assetId: string;
            fileName: string;
            contentType: string;
            /** Format: int64 */
            size: number;
            sha256: string;
            sandboxPath?: string | null;
        };
        AgentWorkspaceOutput: {
            /** Format: uuid */
            id: string;
            relativePath: string;
            workspacePath: string;
            fileName: string;
            /** @enum {string} */
            role: "output" | "source";
            contentType: string;
            /** Format: int64 */
            size: number;
            sha256: string;
            /** Format: uuid */
            assetId: string;
            /** @enum {string} */
            sourceKind: "auto_scan" | "explicit";
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        AgentWorkspaceFileEntry: {
            relativePath: string;
            workspacePath: string;
            fileName: string;
            /** Format: int64 */
            size: number;
            contentType: string;
            /** @enum {string} */
            role: "output" | "source";
            /** Format: uuid */
            assetId: string | null;
        };
        AgentSandboxCommand: {
            callId: string;
            command: string | null;
            /** @enum {string} */
            state: "dispatched" | "succeeded" | "failed" | "unknown";
            exitCode: number | null;
            stdout: string;
            stderr: string;
            truncated: boolean;
            /** Format: int64 */
            durationMs: number | null;
            /** Format: date-time */
            startedAt: string | null;
            /** Format: date-time */
            finishedAt: string | null;
        };
        AgentTaskWorkspace: {
            /** Format: uuid */
            taskId: string;
            /** Format: int64 */
            goalRevision: number;
            sandbox: components["schemas"]["AgentSandboxTask"] | null;
            inputAssets: components["schemas"]["AgentWorkspaceInputAsset"][];
            outputs: components["schemas"]["AgentWorkspaceOutput"][];
            files: components["schemas"]["AgentWorkspaceFileEntry"][];
            commands: components["schemas"]["AgentSandboxCommand"][];
        };
        AgentTaskWorkspaceResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentTaskWorkspace"];
        };
        AgentSandboxEvent: {
            /** @enum {string} */
            kind: "sandbox_state" | "workspace_checkpointed" | "workspace_output" | "sandbox_command";
            state: components["schemas"]["AgentSandboxTask"] | null;
            checkpointId: string | null;
            code: string | null;
            output?: components["schemas"]["AgentWorkspaceOutput"] | null;
            command?: components["schemas"]["AgentSandboxCommand"] | null;
        };
        AgentSandboxCapabilitiesResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentSandboxCapabilities"];
        };
        AgentExecutionPolicySnapshot: {
            ownerId: string;
            taskId: string;
            budgetEpoch: number;
            modelId: string;
            modelVersion: string;
            limitedFields: string[];
            limits: {
                /** Format: int64 */
                activeMillis: number;
                modelRequests: number;
                toolCalls: number;
                outputTokens: number;
                candidateRepairs: number;
                targetRepairs: number;
            };
            initialOptions: {
                reasoningEffort?: string | null;
                maxOutputTokens: number;
                requestTimeoutSeconds: number;
            };
        };
        /** @description 当前预算轮次用量；预留输出包含尚无可信 usage 的模型尝试 */
        AgentExecutionUsage: {
            /** Format: int64 */
            modelCharges: number;
            /** Format: int64 */
            modelAttempts: number;
            /** Format: int64 */
            toolCharges: number;
            /** Format: int64 */
            toolAttempts: number;
            /** Format: int64 */
            outputTokensUsed: number;
            /** Format: int64 */
            outputTokensReserved: number;
            /** Format: int64 */
            outputUsageUnknownAttempts: number;
            /** Format: int64 */
            inputTokens?: number | null;
            /** Format: int64 */
            cachedTokens?: number | null;
        };
        AgentTask: {
            workflow?: components["schemas"]["AgentDocumentWorkflowView"] | null;
            id: string;
            conversationId: string;
            goal: string;
            /** Format: int64 */
            goalRevision: number;
            /** @enum {string} */
            status: "queued" | "running" | "stopping" | "waiting_confirmation" | "completed" | "blocked" | "cancelled";
            modelId: string;
            answer?: string;
            /** @description 当前打开模型消息的独立文本；消息间及关闭后可为空 */
            currentText?: string;
            /** @description 当前打开消息的稳定标识；消息间及关闭后可为空 */
            currentMessageId?: string;
            messageHistory?: components["schemas"]["AgentStreamMessagePage"];
            /** @description 本轮执行的权威达成状态；未达成时 answer 是解释，不代表成功回执 */
            outcome?: {
                answer?: string | null;
                goalSatisfied: boolean;
                blocker?: string | null;
            } | null;
            blocker?: string;
            modelRequests: number;
            /** Format: int64 */
            activeMillis: number;
            historyTurns: number;
            historyOmitted: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            /** @enum {string} */
            kind: "agent";
            /**
             * @description 历史提交类型；新任务由数据库默认 agent，不再参与执行与幂等比较
             * @enum {string}
             */
            requestedKind: "agent";
            plan: string;
            /** @description 当前展示阶段；model为模型请求，preparing:工具名为生成调用参数（尚未执行），其他工具名为已预留的执行尝试；不代表成功 */
            currentAction?: string;
            /** @description 所有预算轮次工具额度扣减与额外核实请求的累计数；实际尝试见 executionUsage.toolAttempts */
            toolCalls: number;
            authorization: number;
            /** @description 当前轮冻结策略；旧轮次缺少快照时为 null */
            executionPolicy?: components["schemas"]["AgentExecutionPolicySnapshot"] | null;
            /** @description 已提交派发且尚未结束的安全模型身份；没有在途请求时省略，不代表请求成功 */
            inFlightModelRequest?: components["schemas"]["AgentInFlightModelRequest"];
            /** @description 当前轮的额度和实际尝试；旧轮次为 null */
            executionUsage?: components["schemas"]["AgentExecutionUsage"] | null;
            materials: components["schemas"]["AgentMaterial"][];
            rubric?: components["schemas"]["AgentRubric"];
            proposals: components["schemas"]["AgentProposal"][];
            sandbox?: components["schemas"]["AgentSandboxTask"];
            /** @description 任务挂载的本地上传资产元数据，供历史刷新后工作台「输入」视图展示 */
            inputAssets?: components["schemas"]["AgentWorkspaceInputAsset"][];
            /** @description 沙箱自由执行自动同步或主动发布的工作区产物清单 */
            workspaceOutputs?: components["schemas"]["AgentWorkspaceOutput"][];
        };
        AgentSnapshot: {
            conversation: components["schemas"]["AgentConversation"];
            tasks: components["schemas"]["AgentTask"][];
            /** Format: int64 */
            sequence: number;
        };
        AgentExecutionItem: {
            id: string;
            taskId: string;
            callId: string;
            /** @enum {string} */
            kind: "tool" | "message";
            name: string;
            /**
             * @description 工具返回的 completed 不表示用户目标完成；审批请求按同owner/task/goalRevision/callId的产品提案及正式回执投影，待批为waiting_confirmation。其他失租且无结束事件的调用为unknown
             * @enum {string}
             */
            status: "running" | "waiting_confirmation" | "completed" | "failed" | "needs_correction" | "rejected" | "interrupted" | "unknown" | "final_candidate";
            preview: string;
            outputPreview: string;
            errorCode?: string;
            /** Format: int64 */
            durationMillis: number;
            /** Format: date-time */
            startedAt: string;
            /** Format: date-time */
            finishedAt?: string;
            revision: number;
            /** @description 同一框架 callId 的前次派发 ID；不根据工具同名推断重试 */
            retryOf?: string;
        };
        AgentExecutionItemDetail: {
            item: components["schemas"]["AgentExecutionItem"];
            input: string;
            output: string;
            inputTruncated: boolean;
            outputTruncated: boolean;
        };
        AgentExecutionItemPage: {
            items: components["schemas"]["AgentExecutionItem"][];
            nextCursor?: string;
        };
        AgentStreamMessage: {
            id: string;
            /** @description 单条消息最多 65536 UTF-8 字节 */
            text: string;
        };
        AgentStreamMessagePage: {
            /** Format: int64 */
            snapshotSequence: number;
            items: components["schemas"]["AgentStreamMessage"][];
            nextCursor?: string;
        };
        AgentStreamMessagePageResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentStreamMessagePage"];
        };
        AgentEventPayload: {
            executionItem?: components["schemas"]["AgentExecutionItem"];
            task?: components["schemas"]["AgentTask"];
            /** @description 已提交片段或消息闭合事件的稳定消息标识 */
            messageId?: string;
            /** @description message_delta 的回答增量或 thinking_delta 的思考增量；思考按任务累计最多65536个UTF-8字节，超出后停止记录，任务继续执行。 */
            text?: string;
            code?: string;
            /**
             * @description 历史类型解析事件迁移为 activity 后保留的执行类型，新事件不写入
             * @enum {string}
             */
            kind?: "answer" | "research" | "edit" | "collect" | "action";
            /** @description 历史类型解析事件迁移为 activity 后保留的判断理由，新事件不写入 */
            reason?: string;
            /** @description 历史类型解析事件迁移为 activity 后保留的回退标记，新事件不写入 */
            fallback?: boolean;
            sandbox?: components["schemas"]["AgentSandboxEvent"];
        };
        AgentEvent: {
            /** @constant */
            schemaVersion: 1;
            eventId: string;
            conversationId: string;
            taskId: string;
            /** Format: int64 */
            sequence: number;
            /** Format: date-time */
            occurredAt: string;
            /** @enum {string} */
            kind: "task" | "message_delta" | "message_closed" | "result" | "error" | "activity" | "approval" | "thinking_delta" | "sandbox_state" | "workspace_checkpointed" | "workspace_output" | "sandbox_command";
            payload: components["schemas"]["AgentEventPayload"];
        };
        AgentCreateConversation: {
            /** Format: uuid */
            operationId: string;
            /** @description 可选用户确认的初始选择，与会话创建及操作回执原子提交 */
            initialModelSelection?: components["schemas"]["AgentModelSelection"];
        };
        AgentDocumentWorkflowInput: {
            /** @enum {string} */
            type: "organize_capture";
            /** Format: uuid */
            captureId: string;
            captureRevision: number;
            /**
             * @default auto
             * @enum {string}
             */
            sourceMode: "auto" | "provided_text";
            /** @description 用户补充的正文，使用 provided_text 时必填 */
            providedText?: string;
        } | {
            /** @enum {string} */
            type: "replace_article_diagram";
            /** Format: uuid */
            documentId: string;
            baseRevision: number;
            blockId: string;
        };
        AgentDocumentWorkflowView: {
            /** @enum {string} */
            type: "organize_capture" | "replace_article_diagram";
            /** @enum {string} */
            step: "read_source" | "draft" | "render" | "visual_review" | "prepare_review";
            /** Format: uuid */
            captureId?: string | null;
            captureRevision?: number | null;
            /** Format: uuid */
            documentId?: string | null;
            baseRevision?: number | null;
            blockId?: string | null;
        };
        AgentCreateTask: {
            workflow?: components["schemas"]["AgentDocumentWorkflowInput"];
            /** Format: uuid */
            operationId: string;
            goal: string;
            /**
             * @description 可省略，仅接受 agent；五种旧类型只供历史任务读取
             * @default agent
             * @enum {string}
             */
            kind: "agent";
            /** @description 显式选择并在受理时冻结；agent 可选；页面与卡片去重合计最多5个 */
            contextDocumentIds?: string[];
            contextCaptureIds?: string[];
            executionInputs?: components["schemas"]["AgentExecutionInputs"];
            /** @description 显式指定本次任务优先使用的技能 ID（builtin:<name> 或本人自定义技能 UUID），最多 5 项 */
            skillIds?: string[];
            /** @description 可选提交时确认的会话选择修订；过期时拒绝且不改变草稿 */
            expectedSelectionRevision?: number;
        };
        AgentConversationResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentConversation"];
        };
        AgentConversationListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentConversation"][];
        };
        AgentTaskResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentTask"];
        };
        AgentSnapshotResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentSnapshot"];
        };
        /**
         * @description 后端归类的统一材料展示卡片类型。
         * @enum {string}
         */
        AgentMaterialCardKind: "document" | "capture" | "web_search" | "web_page" | "mcp" | "text";
        AgentMaterialCardItem: {
            title?: string | null;
            /** @description 仅允许 http/https 安全公开链接，不安全或缺失时为空。 */
            url?: string | null;
            domain?: string | null;
            snippet?: string | null;
        };
        AgentMaterialCard: {
            kind: components["schemas"]["AgentMaterialCardKind"];
            /** @description 面向阅读的次级说明，如来源域名与条数、修订版本或外部服务连接名。 */
            subtitle?: string | null;
            /** @description 干净纯文本摘要，不含裸 JSON 或控制字符。 */
            summary?: string | null;
            /** @description 仅允许 http/https 安全公开主链接。 */
            url?: string | null;
            items: components["schemas"]["AgentMaterialCardItem"][];
        };
        AgentMaterial: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            documentId: string | null;
            title: string;
            /** Format: int64 */
            revision: number;
            sha256: string;
            characters: number;
            readCharacters: number;
            /** @description UTF-8字节数；网页提取材料最多1MiB，普通知识与连接材料仍最多64KiB，任务累计最多1MiB。 */
            byteSize: number;
            /** Format: uuid */
            captureId: string | null;
            externalSource: string | null;
            card?: components["schemas"]["AgentMaterialCard"] | null;
        };
        AgentRubric: {
            covered: boolean;
            grounded: boolean;
            limitations: boolean;
            missing: string[];
        };
        AgentMaterialPage: {
            material: components["schemas"]["AgentMaterial"];
            offset: number;
            text: string;
            nextOffset?: number;
            card?: components["schemas"]["AgentMaterialCard"] | null;
        };
        AgentDocumentCandidate: {
            /** Format: uuid */
            id: string;
            title: string;
            snippet: string;
        };
        AgentSteer: {
            /** Format: uuid */
            operationId: string;
            /** Format: int64 */
            baseRevision: number;
            instruction: string;
        };
        AgentResume: {
            /** Format: uuid */
            operationId: string;
            /** Format: int64 */
            baseRevision: number;
        };
        AgentMaterialPageResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentMaterialPage"];
        };
        AgentDocumentCandidateListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentDocumentCandidate"][];
        };
        AgentOperationReceipt: {
            /** @enum {string} */
            action: "document_edit" | "document_create" | "capture_note" | "mcp_action";
            targetId: string;
            operationId: string;
            /** Format: int64 */
            revision: number;
            resultHash: string;
            changedBlockIds: string[];
        };
        AgentProposal: {
            id: string;
            taskId: string;
            /** @enum {string} */
            kind: "document_edit" | "document_create" | "capture_note" | "mcp_action";
            /** @description 新建页面提案为服务端创建操作UUID，实际页面ID见确认回执的targetId；其他类型沿用目标资源标识。 */
            targetId: string;
            /** Format: int64 */
            baseRevision: number;
            /** Format: int64 */
            goalRevision: number;
            summary: string;
            digest: string;
            /** @enum {string} */
            status: "pending" | "applied" | "rejected" | "conflicted" | "expired" | "cancelled" | "executing" | "unknown";
            /** Format: date-time */
            expiresAt: string;
            receipt?: components["schemas"]["AgentOperationReceipt"];
        };
        AgentProposalDetail: {
            proposal: components["schemas"]["AgentProposal"];
            beforeTitle: string;
            beforeMarkdown: string;
            afterTitle: string | null;
            afterMarkdown: string;
            beforeContent: components["schemas"]["DocumentContent"] | null;
            afterContent: components["schemas"]["DocumentContent"] | null;
            changedBlockIds: string[];
            warnings: components["schemas"]["MarkdownWarning"][];
            artifacts: components["schemas"]["AgentArtifactReport"][];
        };
        AgentArtifactPage: {
            name: string;
            /** Format: uuid */
            assetId: string;
            width: number;
            height: number;
        };
        AgentArtifactIssue: {
            code: string;
            path: string;
            message: string;
            actual: unknown;
            expected: {
                [key: string]: unknown;
            };
        };
        AgentArtifactWarning: {
            code: string;
            desc: string;
        };
        AgentArtifactReport: {
            /** Format: uuid */
            artifactId: string;
            artifactVersion: number;
            /** @enum {string} */
            kind: "mermaid" | "drawio" | "html";
            /** @enum {string} */
            status: "preparing" | "needs_correction" | "ready" | "bound" | "repair_stopped" | "unavailable";
            /** Format: uuid */
            sourceAssetId: string | null;
            sourceHash: string | null;
            pages: components["schemas"]["AgentArtifactPage"][];
            warnings: components["schemas"]["AgentArtifactWarning"][];
            issues: components["schemas"]["AgentArtifactIssue"][];
            rendererVersion: string;
            repairAttemptsRemaining: number;
        };
        AgentProposalDecision: {
            /** Format: uuid */
            operationId: string;
            digest: string;
        };
        AgentProposalResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentProposal"];
        };
        AgentProposalDetailResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentProposalDetail"];
        };
        AgentCaptureGrant: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            conversationId: string;
            /** @enum {string} */
            action: "create_capture_note";
            /** @enum {string} */
            resourceScope: "new-inbox-text";
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            expiresAt: string;
            /** Format: date-time */
            revokedAt: string | null;
            currentDevice: boolean;
        };
        AgentCaptureGrantRequest: {
            /** Format: uuid */
            operationId: string;
            seconds: number;
        };
        AgentCaptureGrantResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentCaptureGrant"];
        };
        AgentCaptureGrantListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentCaptureGrant"][];
        };
        AgentMemory: {
            /** Format: uuid */
            id: string;
            content: string;
            /** Format: uuid */
            sourceConversationId: string | null;
            /** Format: int64 */
            revision: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            /** Format: date-time */
            revokedAt: string | null;
        };
        AgentMemorySettings: {
            enabled: boolean;
            /** Format: int64 */
            revision: number;
        };
        AgentMemoryMutation: {
            /** Format: uuid */
            operationId: string;
            /** Format: int64 */
            baseRevision?: number;
            content?: string;
            /** Format: uuid */
            sourceConversationId?: string;
        };
        AgentMemorySettingsMutation: {
            /** Format: uuid */
            operationId: string;
            /** Format: int64 */
            baseRevision: number;
            enabled: boolean;
        };
        AgentMemoryResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentMemory"];
        };
        AgentMemoryListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentMemory"][];
        };
        AgentMemorySettingsResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentMemorySettings"];
        };
        AgentMcpTool: {
            name: string;
            description: string;
            /** @enum {string} */
            risk: "read" | "low" | "content" | "high" | "denied";
            readOnlyHint: boolean;
            inputSchema: {
                [key: string]: unknown;
            };
        };
        AgentMcpConnection: {
            /** Format: uuid */
            id: string;
            name: string;
            profile: string;
            endpoint: string;
            credentialConfigured: boolean;
            tools: components["schemas"]["AgentMcpTool"][];
            /** Format: date-time */
            testedAt: string | null;
            errorCode: string | null;
            /** Format: date-time */
            revokedAt: string | null;
        };
        AgentMcpGrant: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            connectionId: string;
            toolName: string;
            /** @enum {string} */
            resourceScope: "read-only-connection" | "proposal-only-connection";
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            expiresAt: string;
            /** Format: date-time */
            revokedAt: string | null;
            currentDevice: boolean;
        };
        AgentMcpCreate: {
            /** Format: uuid */
            operationId: string;
            name: string;
            profile: string;
            credential?: string;
        };
        AgentMcpGrantRequest: {
            /** Format: uuid */
            operationId: string;
            tool: string;
            seconds: number;
        };
        AgentMcpConnectionResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentMcpConnection"];
        };
        AgentMcpConnectionListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentMcpConnection"][];
        };
        AgentMcpGrantResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentMcpGrant"];
        };
        AgentMcpGrantListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentMcpGrant"][];
        };
        AgentMcpProfilesResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: string[];
        };
        AgentNullResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: null;
        };
        AgentMemoryClearResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: number;
        };
        AgentSkillFileSummary: {
            path: string;
            /** Format: int64 */
            size: number;
            sha256: string;
        };
        AgentSkillFile: {
            path: string;
            content: string;
            /** Format: int64 */
            size: number;
            sha256: string;
        };
        AgentSkillFileInput: {
            path: string;
            content: string;
        };
        AgentSkillSummary: {
            id: string;
            name: string;
            description: string;
            builtin: boolean;
            enabled: boolean;
            /** @enum {string} */
            sourceKind: "builtin" | "manual" | "upload_md" | "upload_zip" | "url";
            sourceRef: string | null;
            fileCount: number;
            files: components["schemas"]["AgentSkillFileSummary"][];
            /** Format: int64 */
            revision: number;
            /** Format: date-time */
            createdAt: string | null;
            /** Format: date-time */
            updatedAt: string | null;
        };
        AgentSkillDetail: {
            id: string;
            name: string;
            description: string;
            builtin: boolean;
            enabled: boolean;
            /** @enum {string} */
            sourceKind: "builtin" | "manual" | "upload_md" | "upload_zip" | "url";
            sourceRef: string | null;
            fileCount: number;
            skillMd: string;
            files: components["schemas"]["AgentSkillFile"][];
            /** Format: int64 */
            revision: number;
            /** Format: date-time */
            createdAt: string | null;
            /** Format: date-time */
            updatedAt: string | null;
        };
        CreateAgentSkillRequest: {
            skillMd: string;
            files?: components["schemas"]["AgentSkillFileInput"][];
            enabled?: boolean;
        };
        UpdateAgentSkillRequest: {
            /** Format: int64 */
            baseRevision: number;
            skillMd: string;
            files?: components["schemas"]["AgentSkillFileInput"][];
            enabled?: boolean;
        };
        ToggleAgentSkillRequest: {
            enabled: boolean;
        };
        InspectAgentSkillUrlRequest: {
            url: string;
        };
        ImportAgentSkillUrlRequest: {
            url: string;
            skillPath?: string | null;
        };
        AgentSkillUrlCandidate: {
            skillPath: string;
            name: string;
            description: string;
            fileCount: number;
            /** Format: int64 */
            totalBytes: number;
            skippedFileCount: number;
            alreadyInstalled: boolean;
            conflictWithBuiltIn: boolean;
        };
        AgentSkillUrlInspection: {
            /** @enum {string} */
            sourceType: "github_repo" | "zip_url" | "direct_url";
            canonicalUrl: string;
            skills: components["schemas"]["AgentSkillUrlCandidate"][];
        };
        AgentSkillUrlInspectionResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentSkillUrlInspection"];
        };
        AgentSkillSummaryResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentSkillSummary"];
        };
        AgentSkillDetailResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentSkillDetail"];
        };
        AgentSkillListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentSkillSummary"][];
        };
    };
    responses: {
        /** @description 参数、JSON 或正文结构不合法 */
        InvalidInput: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "code": "invalid_input",
                 *       "desc": "请求参数或正文不合法",
                 *       "data": null
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description 缺少、过期或已撤销的会话 */
        Unauthenticated: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "code": "unauthenticated",
                 *       "desc": "请先登录",
                 *       "data": null
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description 资源不存在或属于其他账号，二者不区分 */
        NotFound: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "code": "not_found",
                 *       "desc": "资源不存在或不可访问",
                 *       "data": null
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description 超出对应上限：JSON 8MiB、单文件6MiB、multipart总请求8MiB */
        PayloadTooLarge: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                /**
                 * @example {
                 *       "code": "payload_too_large",
                 *       "desc": "请求内容超过大小限制",
                 *       "data": null
                 *     }
                 */
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description 其余错误使用 code/desc。405 method_not_allowed 附 Allow，415 unsupported_media_type， 503 dependency_unavailable 表示被识别的依赖资源访问失败；其余未处理异常为 500 internal_error。 业务错误响应设置 Cache-Control no-store。 */
        Failure: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"];
            };
        };
        /** @description revision_conflict：当前修订已变化 */
        RevisionConflict: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"];
            };
        };
    };
    parameters: never;
    requestBodies: never;
    headers: {
        /** @description 敏感业务响应禁止缓存 */
        NoStore: "no-store";
    };
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    listContentAssets: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 正文引用资源元数据，最多100个 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssetListResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    previewMarkdown: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MarkdownPreviewRequest"];
            };
        };
        responses: {
            /** @description 已校验正文与转换告警，无持久化副作用 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MarkdownPreviewResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            413: components["responses"]["PayloadTooLarge"];
            default: components["responses"]["Failure"];
        };
    };
    exportMarkdown: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 当前修订的Markdown与告警 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MarkdownExportResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    login: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginRequest"];
            };
        };
        responses: {
            /** @description 登录成功；不设置会话 Cookie */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoginResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            /** @description 用户名或密码错误；不区分账号是否存在 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "code": "invalid_credentials",
                     *       "desc": "用户名或密码错误",
                     *       "data": null
                     *     }
                     */
                    "application/json": components["schemas"]["Error"];
                };
            };
            413: components["responses"]["PayloadTooLarge"];
            /** @description 登录尝试超限 */
            429: {
                headers: {
                    /** @description 固定为 60 秒，不是窗口精确剩余时间 */
                    "Retry-After"?: 60;
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "code": "rate_limited",
                     *       "desc": "请求过于频繁，请稍后重试",
                     *       "data": null
                     *     }
                     */
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    currentUser: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 当前用户公开信息 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UserResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            default: components["responses"]["Failure"];
        };
    };
    logout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 当前会话已撤销；统一成功响应，data 显式为 null */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            default: components["responses"]["Failure"];
        };
    };
    listDocuments: {
        parameters: {
            query?: {
                /** @description 返回上限 */
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 文档摘要；无结果时为空数组 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentListResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            default: components["responses"]["Failure"];
        };
    };
    createDocument: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateDocumentRequest"];
            };
        };
        responses: {
            /** @description 创建成功 */
            201: {
                headers: {
                    /** @description 新文档读取路径 /api/v1/documents/{id} */
                    Location?: string;
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description operation_conflict：同一账号的operationId已用于不同创建输入 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            413: components["responses"]["PayloadTooLarge"];
            default: components["responses"]["Failure"];
        };
    };
    getDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 不透明文档 ID，当前生成 UUID */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 当前文档与修订 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    saveDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 不透明文档 ID，当前生成 UUID */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SaveDocumentRequest"];
            };
        };
        responses: {
            /** @description 保存成功后的完整文档 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description 修订不匹配；响应不含当前修订或服务端正文，请重新读取 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "code": "revision_conflict",
                     *       "desc": "文档已更新，请重新读取后保存",
                     *       "data": null
                     *     }
                     */
                    "application/json": components["schemas"]["Error"];
                };
            };
            413: components["responses"]["PayloadTooLarge"];
            default: components["responses"]["Failure"];
        };
    };
    readiness: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 所有就绪检查通过 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "status": "UP"
                     *     }
                     */
                    "application/json": components["schemas"]["Health"];
                };
            };
            /** @description 应用或依赖未就绪；Actuator 健康响应，不是业务错误结构 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Health"];
                };
            };
        };
    };
    liveness: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 应用存活 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "status": "UP"
                     *     }
                     */
                    "application/json": components["schemas"]["Health"];
                };
            };
            /** @description 应用不处于存活状态 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Health"];
                };
            };
        };
    };
    searchDocuments: {
        parameters: {
            query: {
                /** @description String.strip 后 1–200 Unicode 码点；拒绝剩余 ISO 控制字符、U+0000 和孤立 UTF-16 surrogate */
                q: string;
                /** @description 返回上限；不代表分页 */
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 匹配的摘要数组，无结果为 data: [] */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentListResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            default: components["responses"]["Failure"];
        };
    };
    listDocumentVersions: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path: {
                /** @description 当前账号拥有的文档 ID */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 历史摘要数组 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentVersionListResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    checkpointDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前账号拥有的文档 ID */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CheckpointRequest"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CheckpointResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["RevisionConflict"];
            default: components["responses"]["Failure"];
        };
    };
    getDocumentVersion: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前账号拥有的文档 ID */
                id: string;
                /** @description 目标历史快照修订，至少为 1 */
                revision: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 指定修订的标题和完整正文 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentVersionResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    restoreDocumentVersion: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前账号拥有的文档 ID */
                id: string;
                /** @description 目标历史快照修订，至少为 1 */
                revision: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RestoreDocumentRequest"];
            };
        };
        responses: {
            /** @description 恢复成功后的当前文档 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description 当前文档修订已变化；重新读取后处理，不能覆盖 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "code": "revision_conflict",
                     *       "desc": "文档已更新，请重新读取后保存",
                     *       "data": null
                     *     }
                     */
                    "application/json": components["schemas"]["Error"];
                };
            };
            413: components["responses"]["PayloadTooLarge"];
            default: components["responses"]["Failure"];
        };
    };
    getDocumentTree: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 完整树数组，无文档为 data: [] */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentTreeResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            default: components["responses"]["Failure"];
        };
    };
    moveDocumentTreeNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前账号拥有的文档 ID */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MoveDocumentTreeRequest"];
            };
        };
        responses: {
            /** @description 本次移动读取快照内的完整平铺树 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentTreeResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            413: components["responses"]["PayloadTooLarge"];
            default: components["responses"]["Failure"];
        };
    };
    trashDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的活动文档 ID */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RestoreDocumentRequest"];
            };
        };
        responses: {
            /** @description 转换后的新修订文档；Document 载荷不新增 trashedAt 字段 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description 文档已更新，请重新读取后保存 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "code": "revision_conflict",
                     *       "desc": "文档已更新，请重新读取后保存",
                     *       "data": null
                     *     }
                     */
                    "application/json": components["schemas"]["Error"];
                };
            };
            413: components["responses"]["PayloadTooLarge"];
            default: components["responses"]["Failure"];
        };
    };
    listTrash: {
        parameters: {
            query?: {
                page?: number;
                pageSize?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 回收站摘要数组，无结果为 [] */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TrashListResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            default: components["responses"]["Failure"];
        };
    };
    restoreTrashedDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的已回收文档 ID */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RestoreDocumentRequest"];
            };
        };
        responses: {
            /** @description 转换后的新修订文档；Document 载荷不新增 trashedAt 字段 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description 文档已更新，请重新读取后保存 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "code": "revision_conflict",
                     *       "desc": "文档已更新，请重新读取后保存",
                     *       "data": null
                     *     }
                     */
                    "application/json": components["schemas"]["Error"];
                };
            };
            413: components["responses"]["PayloadTooLarge"];
            default: components["responses"]["Failure"];
        };
    };
    listTags: {
        parameters: {
            query?: {
                /** @description 有界前 N 项，无分页 */
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 标签数组，无结果为 [] */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TagListResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            default: components["responses"]["Failure"];
        };
    };
    createTag: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TagNameRequest"];
            };
        };
        responses: {
            /** @description 新建标签，保留服务端归属与创建时刻 */
            201: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    /** @description /api/v1/tags/{id} */
                    Location?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TagResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            /** @description 标签名称已存在 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "code": "tag_exists",
                     *       "desc": "标签名称已存在",
                     *       "data": null
                     *     }
                     */
                    "application/json": components["schemas"]["Error"];
                };
            };
            413: components["responses"]["PayloadTooLarge"];
            default: components["responses"]["Failure"];
        };
    };
    getTag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的标签 ID */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 标签元数据 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TagResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    renameTag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的标签 ID */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TagNameRequest"];
            };
        };
        responses: {
            /** @description 改名后的标签 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TagResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description 标签名称已存在 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "code": "tag_exists",
                     *       "desc": "标签名称已存在",
                     *       "data": null
                     *     }
                     */
                    "application/json": components["schemas"]["Error"];
                };
            };
            413: components["responses"]["PayloadTooLarge"];
            default: components["responses"]["Failure"];
        };
    };
    deleteTag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的标签 ID */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 标签已删除，data显式为null */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    getDocumentTags: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的活动文档 ID */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 完整标签数组，无标签为 [] */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentTagsResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    replaceDocumentTags: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的活动文档 ID */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReplaceDocumentTagsRequest"];
            };
        };
        responses: {
            /** @description 按 lower(name),id 排序后的完整集合 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentTagsResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            413: components["responses"]["PayloadTooLarge"];
            default: components["responses"]["Failure"];
        };
    };
    getTagDocuments: {
        parameters: {
            query?: {
                /** @description 有界前 N 项，无分页 */
                limit?: number;
            };
            header?: never;
            path: {
                /** @description 当前拥有的标签 ID */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 活动文档摘要数组 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentListResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    prepareAssetUpload: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AssetUploadInput"];
            };
        };
        responses: {
            /** @description 本人稳定上传票据；签名能力只用于本次对象，不缓存或记录URL */
            201: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    /** @description 本人上传票据的恢复入口 */
                    Location?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssetUploadTicketResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            409: components["responses"]["Failure"];
            413: components["responses"]["PayloadTooLarge"];
            429: components["responses"]["Failure"];
            default: components["responses"]["Failure"];
        };
    };
    getAssetUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 本人票据及其稳定预期元数据 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssetUploadTicketResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Failure"];
            default: components["responses"]["Failure"];
        };
    };
    completeAssetUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已校验并可绑定的附件；重复确认不新建或覆写 */
            201: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    /** @description /api/v1/assets/{id} */
                    Location?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssetResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Failure"];
            default: components["responses"]["Failure"];
        };
    };
    getAsset: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 附件 ID，必须归当前账号 */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 可公开元数据 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssetResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    downloadAsset: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 附件 ID，必须归当前账号 */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 完整原始字节，允许空文件，不套ApiResponse */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    /** @description attachment，包含UTF-8文件名 */
                    "Content-Disposition"?: string;
                    "X-Content-Type-Options"?: "nosniff";
                    "Content-Length"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": string;
                };
            };
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    getDocumentAttachments: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的活动文档 ID */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 完整元数据数组，无附件为 [] */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssetListResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    attachAssetToDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的活动文档 ID */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AttachAssetRequest"];
            };
        };
        responses: {
            /** @description 已绑定附件的元数据 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssetResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            413: components["responses"]["PayloadTooLarge"];
            default: components["responses"]["Failure"];
        };
    };
    detachAssetFromDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 当前拥有的活动文档 ID */
                id: string;
                /** @description 当前拥有的附件ID，非空白且最多36个UTF-16单元；非法400 */
                assetId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 关系已移除或原本不存在，data显式null */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    getNavigation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NavigationResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    setDocumentFavorite: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FavoriteRequest"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FavoriteResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    visitDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VisitResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    getPreferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PreferencesResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    patchPreferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PreferencesPatch"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PreferencesResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    getTagByName: {
        parameters: {
            query: {
                name: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TagResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    listBacklinks: {
        parameters: {
            query?: {
                limit?: number;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BacklinkListResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    listOutboundLinks: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentLinkListResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    globalSearch: {
        parameters: {
            query: {
                q: string;
                scope?: "documents" | "captures" | "all";
                tag?: string;
                rootDocumentId?: string;
                updatedAfter?: components["schemas"]["Instant"];
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 当前页与下一页游标，结束显式null */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GlobalSearchResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    listCaptures: {
        parameters: {
            query?: {
                organizationState?: "pending" | "organized" | "archived";
                trashed?: boolean;
                kind?: "note" | "link" | "quote" | "image";
                source?: "web" | "cli" | "extension" | "agent";
                tag?: string;
                q?: string;
                page?: number;
                pageSize?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CapturePageResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description revision_conflict 或 operation_conflict；不覆盖已有材料 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    createCapture: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CaptureCreateRequest"];
            };
        };
        responses: {
            /** @description 成功，统一响应 */
            201: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    /** @description 本次原始创建卡片地址；幂等重放保持相同地址 */
                    Location?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description revision_conflict 或 operation_conflict；不覆盖已有材料 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    listCaptureTags: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureTagListResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            default: components["responses"]["Failure"];
        };
    };
    getCaptureRelatedDocuments: {
        parameters: {
            query?: {
                limit?: number;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureRelatedResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    getCapture: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description revision_conflict 或 operation_conflict；不覆盖已有材料 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    editCapture: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CaptureEditRequest"];
            };
        };
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description revision_conflict 或 operation_conflict；不覆盖已有材料 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    trashCapture: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CaptureRevisionRequest"];
            };
        };
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description revision_conflict 或 operation_conflict；不覆盖已有材料 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    restoreCapture: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CaptureRevisionRequest"];
            };
        };
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description revision_conflict 或 operation_conflict；不覆盖已有材料 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    archiveCapture: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CaptureRevisionRequest"];
            };
        };
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description revision_conflict 或 operation_conflict；不覆盖已有材料 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    unarchiveCapture: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CaptureRevisionRequest"];
            };
        };
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description revision_conflict 或 operation_conflict；不覆盖已有材料 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    replaceCaptureDocumentLinks: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CaptureLinksRequest"];
            };
        };
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description revision_conflict 或 operation_conflict；不覆盖已有材料 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    publicBlogSearchResults: {
        parameters: {
            query?: {
                q?: string;
                page?: string;
            };
            header?: never;
            path: {
                siteKey: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 原始分页结果，无 API 响应包装 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublicBlogPostsPage"];
                };
            };
            /** @description 博客无法读取 */
            503: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        message: string;
                    };
                };
            };
        };
    };
    publishingSite: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublishingSiteRecord"] | null;
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publishingSaveSite: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishingSiteInput"];
            };
        };
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublishingSiteRecord"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publishingWithdrawSite: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishingWithdrawInput"];
            };
        };
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublishingReceipt"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publishingPreviewSite: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishingRevisionInput"];
            };
        };
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublishingPreview"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publishingSource: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublishingSource"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publishingPosts: {
        parameters: {
            query?: {
                page?: number;
                pageSize?: number;
                q?: string;
                status?: "" | "unpublished" | "published" | "withdrawn";
                tag?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublishingPostsPage"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publishingSaveDraft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishingDraftInput"];
            };
        };
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublishingPostRecord"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publishingPrepare: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishingPrepareInput"];
            };
        };
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublishingPreview"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publishingPreview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublishingPreview"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publishingConfirm: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishingConfirmInput"];
            };
        };
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublishingReceipt"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publishingWithdraw: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishingWithdrawInput"];
            };
        };
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublishingReceipt"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publishingPreviewMedia: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                key: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": string;
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publicBlogSite: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                siteKey: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublicBlogSite"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publicBlogPosts: {
        parameters: {
            query?: {
                page?: number;
                pageSize?: number;
                tag?: string;
            };
            header?: never;
            path: {
                siteKey: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublicBlogPostsPage"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publicBlogPost: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                siteKey: string;
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublicBlogPost"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publicBlogTags: {
        parameters: {
            query?: {
                page?: number;
                pageSize?: number;
            };
            header?: never;
            path: {
                siteKey: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublicBlogTagsPage"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publicBlogArchive: {
        parameters: {
            query?: {
                page?: number;
                pageSize?: number;
            };
            header?: never;
            path: {
                siteKey: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublicBlogPostsPage"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publicBlogSearch: {
        parameters: {
            query?: {
                page?: number;
                pageSize?: number;
                q?: string;
            };
            header?: never;
            path: {
                siteKey: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublicBlogPostsPage"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publicBlogFeed: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                siteKey: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublicBlogPostsPage"];
                    };
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publicBlogRss: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                siteKey: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/rss+xml": string;
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publicBlogSitemap: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                siteKey: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/xml": string;
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publicBlogSitemapPage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                siteKey: string;
                "page}.xml": string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/xml": string;
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    publicBlogMedia: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                siteKey: string;
                versionId: string;
                key: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；正文和资源来自当前独立发布版本。 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": string;
                };
            };
            /** @description 输入、媒体用途或预算非法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 不存在、他人资源、尚未发布或已撤回 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 修订/幂等输入冲突、预览过期或已消费 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 附件能力暂不可用 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
        };
    };
    previewCaptureDocument: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CapturePreviewRequest"];
            };
        };
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CapturePreviewResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description 卡片或目标修订变化revision_conflict，操作号复用于不同输入或摘要operation_conflict；整批无部分提交 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    getCaptureDocumentPreview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CapturePreviewResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description 卡片或目标修订变化revision_conflict，操作号复用于不同输入或摘要operation_conflict；整批无部分提交 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    confirmCaptureDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CaptureConfirmationRequest"];
            };
        };
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureConfirmationResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description 卡片或目标修订变化revision_conflict，操作号复用于不同输入或摘要operation_conflict；整批无部分提交 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    batchCaptures: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CaptureBatchRequest"];
            };
        };
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureBatchResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description 卡片或目标修订变化revision_conflict，操作号复用于不同输入或摘要operation_conflict；整批无部分提交 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    authorizeDevice: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeviceAuthorizeRequest"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeviceGrantResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Failure"];
            429: components["responses"]["Failure"];
            default: components["responses"]["Failure"];
        };
    };
    exchangeDeviceToken: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeviceTokenRequest"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoginResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            /** @description device_authorization_denied：用户拒绝授权 */
            403: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            404: components["responses"]["NotFound"];
            409: components["responses"]["Failure"];
            /** @description authorization_pending：尚未决定，保持至少五秒间隔 */
            428: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    /** @description 再次轮询前应等待的秒数 */
                    "Retry-After"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description slow_down或rate_limited：过快轮询或共享限流 */
            429: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    /** @description 再次轮询前应等待的秒数 */
                    "Retry-After"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    inspectDevice: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeviceInspectRequest"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeviceInspectionResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Failure"];
            429: components["responses"]["Failure"];
            default: components["responses"]["Failure"];
        };
    };
    decideDevice: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeviceDecisionRequest"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeviceDecisionResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Failure"];
            429: components["responses"]["Failure"];
            default: components["responses"]["Failure"];
        };
    };
    listDevices: {
        parameters: {
            query?: {
                page?: number;
                pageSize?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeviceSessionPageResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Failure"];
            429: components["responses"]["Failure"];
            default: components["responses"]["Failure"];
        };
    };
    revokeDevice: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Failure"];
            429: components["responses"]["Failure"];
            default: components["responses"]["Failure"];
        };
    };
    previewWorkspaceImport: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    files: string[];
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExchangeImportPreviewResponse"];
                };
            };
            /** @description 无效格式/路径/引用/预算或缺失参数 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 文件或正文超过预算 */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    confirmWorkspaceImport: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    files: string[];
                    digest: string;
                    /** Format: uuid */
                    operationId: string;
                };
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExchangeImportOperationResponse"];
                };
            };
            /** @description 无效格式/路径/引用/预算或缺失参数 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 摘要变化、操作标识重复用于不同输入、上传中或失败操作不能自动重放 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 文件或正文超过预算 */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 资源存储不可用；GET操作状态核对已确认上传集合 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getWorkspaceImportOperation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                operationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExchangeImportOperationResponse"];
                };
            };
            /** @description 无效格式/路径/引用/预算或缺失参数 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 不存在或非归属 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 文件或正文超过预算 */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    exportWorkspaceSelection: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExchangeExportInput"];
            };
        };
        responses: {
            /** @description ZIP二进制媒体协议例外，no-store/nosniff，附件下载 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/zip": string;
                };
            };
            /** @description 选择或预算不合法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 任一页面/资源不存在或非归属 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 超过100页面/100资源/300条目/20MiB原始总量或最终ZIP限制 */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listPublishingPrivateTags: {
        parameters: {
            query?: {
                q?: string;
                page?: number;
                pageSize?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；只修改草稿资料，公开不可变快照保持原样 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublishingManagementTagsPage"];
                    };
                };
            };
            /** @description 输入或分页不合法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    changePublishingTags: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishingTagChangeInput"];
            };
        };
        responses: {
            /** @description 成功；只修改草稿资料，公开不可变快照保持原样 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["PublishingPostRecord"][];
                    };
                };
            };
            /** @description 输入/重复文章不合法 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 任一文章不存在或非归属 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 任一修订或原slug已变化，整批拒绝 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    readApplication: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApplicationResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            default: components["responses"]["Failure"];
        };
    };
    getCaptureUrlPreview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 真实独立状态，不改变卡片原文或业务修订 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Content-Type-Options"?: "nosniff";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["CaptureUrlPreview"];
                    };
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 卡片不存在、非归属、已回收或无URL来源 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 已有有效抓取租约，重试冲突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    retryCaptureUrlPreview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 真实独立状态，不改变卡片原文或业务修订 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Content-Type-Options"?: "nosniff";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: components["schemas"]["CaptureUrlPreview"];
                    };
                };
            };
            /** @description 需要登录 */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 卡片不存在、非归属、已回收或无URL来源 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description 已有有效抓取租约，重试冲突 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    readDocumentContent: {
        parameters: {
            query?: {
                view?: "text" | "markdown" | "outline";
                blockId?: string;
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；摘要并非完整diff，重放结果可能早于当前修订 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentReadResultResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    readDocumentBlock: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                blockId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功；摘要并非完整diff，重放结果可能早于当前修订 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentBlockResultResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    previewContentEdit: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ContentEditPlan"];
            };
        };
        responses: {
            /** @description 成功；摘要并非完整diff，重放结果可能早于当前修订 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentEditPreviewResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    commitContentEdit: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ContentEditCommitRequest"];
            };
        };
        responses: {
            /** @description 成功；摘要并非完整diff，重放结果可能早于当前修订 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ContentEditResultResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    getAgentExecutionSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 当前设置 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentExecutionSettingsResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    updateAgentExecutionSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentExecutionSettingsMutation"];
            };
        };
        responses: {
            /** @description 已保存或操作重放 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentExecutionSettingsResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    getAgentToolServiceSettings: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider: "tavily" | "e2b";
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 配置状态；available仅表示本地配置完整，不代表远端连通性 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentToolServiceSettingsResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    saveAgentToolServiceSettings: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                provider: "tavily" | "e2b";
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentToolServiceSettingsMutation"];
            };
        };
        responses: {
            /** @description 原始保存回执；Key加密保存且不回显 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentToolServiceSettingsResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    listAgentModelProfiles: {
        parameters: {
            query?: {
                cursor?: string;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 目录页，游标绑定账号及目录修订 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentModelCatalogResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    createAgentModelProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentModelProfileMutation"];
            };
        };
        responses: {
            /** @description 新配置或精确操作回执 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentModelProfileResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    updateAgentModelProfile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                profileId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentModelProfileMutation"];
            };
        };
        responses: {
            /** @description 新版本或精确操作回执 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentModelProfileResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    selectAgentDefaultModel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentModelDefaultMutation"];
            };
        };
        responses: {
            /** @description 默认来源及个人配置身份 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentModelCatalogHeadResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    archiveAgentModelProfile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                profileId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentModelArchiveMutation"];
            };
        };
        responses: {
            /** @description 已归档配置或精确操作回执 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentModelProfileResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    getAgentConversationModel: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                conversation: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 当前选择或空 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentConversationModelResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    selectAgentConversationModel: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                conversation: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentConversationModelMutation"];
            };
        };
        responses: {
            /** @description 更新后的选择或精确操作回执 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentConversationModelResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    getAgentSandboxCapabilities: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 读取代码沙箱就绪与限额，不返回任何秘密 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentSandboxCapabilitiesResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    listAgentConversations: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 最近50个本人会话 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentConversationListResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    createAgentConversation: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentCreateConversation"];
            };
        };
        responses: {
            /** @description 幂等创建会话 */
            201: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentConversationResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    getAgentSnapshot: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 一致快照内的任务、流式片段、结果和sequence；每会话最多100任务 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentSnapshotResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    createAgentTask: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentCreateTask"];
            };
        };
        responses: {
            /** @description 幂等受理有界文字问答；默认排队，不改变当前目标 */
            202: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentTaskResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    getAgentTaskWorkspace: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 本人任务工作区只读快照 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentTaskWorkspaceResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    listAgentExecutionItems: {
        parameters: {
            query?: {
                /** @description 前一页 nextCursor；同 owner 和 task 内有效 */
                cursor?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 按时间倒序分页读取本人任务执行项，不触发工具重放 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        desc: string;
                        data: components["schemas"]["AgentExecutionItemPage"];
                    };
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    getAgentExecutionItem: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                itemId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 读取本人任务执行项的有界脱敏输入与返回 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        desc: string;
                        data: components["schemas"]["AgentExecutionItemDetail"];
                    };
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    cancelAgentTask: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 运行任务先stopping，框架停止后cancelled */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentTaskResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    observeAgentEvents: {
        parameters: {
            query?: {
                after?: number;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 按sequence去重；heartbeat不推进sequence */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": string;
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    agentContextDocuments: {
        parameters: {
            query: {
                q: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentDocumentCandidateListResponse"];
                };
            };
            400: components["responses"]["Failure"];
            401: components["responses"]["Failure"];
            404: components["responses"]["Failure"];
            409: components["responses"]["Failure"];
        };
    };
    agentMessages: {
        parameters: {
            query: {
                /** @description 快照首页返回的游标；绑定所有者、任务、当前目标版本和快照序号 */
                cursor: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentStreamMessagePageResponse"];
                };
            };
            400: components["responses"]["Failure"];
            401: components["responses"]["Failure"];
            404: components["responses"]["Failure"];
            409: components["responses"]["Failure"];
        };
    };
    agentMaterial: {
        parameters: {
            query?: {
                offset?: number;
            };
            header?: never;
            path: {
                id: string;
                materialId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMaterialPageResponse"];
                };
            };
            400: components["responses"]["Failure"];
            401: components["responses"]["Failure"];
            404: components["responses"]["Failure"];
            409: components["responses"]["Failure"];
        };
    };
    agentSteer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentSteer"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentTaskResponse"];
                };
            };
            400: components["responses"]["Failure"];
            401: components["responses"]["Failure"];
            404: components["responses"]["Failure"];
            409: components["responses"]["Failure"];
        };
    };
    agentResume: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentResume"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentTaskResponse"];
                };
            };
            400: components["responses"]["Failure"];
            401: components["responses"]["Failure"];
            404: components["responses"]["Failure"];
            409: components["responses"]["Failure"];
        };
    };
    agentEditQueuedTask: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentSteer"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentTaskResponse"];
                };
            };
            400: components["responses"]["Failure"];
            401: components["responses"]["Failure"];
            404: components["responses"]["Failure"];
            409: components["responses"]["Failure"];
        };
    };
    agentProposal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentProposalDetailResponse"];
                };
            };
            400: components["responses"]["Failure"];
            401: components["responses"]["Failure"];
            404: components["responses"]["Failure"];
            409: components["responses"]["Failure"];
        };
    };
    agentConfirmProposal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentProposalDecision"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentProposalResponse"];
                };
            };
            400: components["responses"]["Failure"];
            401: components["responses"]["Failure"];
            404: components["responses"]["Failure"];
            409: components["responses"]["Failure"];
        };
    };
    agentRejectProposal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentProposalDecision"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentProposalResponse"];
                };
            };
            400: components["responses"]["Failure"];
            401: components["responses"]["Failure"];
            404: components["responses"]["Failure"];
            409: components["responses"]["Failure"];
        };
    };
    agentOperation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                operationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentProposalResponse"];
                };
            };
            400: components["responses"]["Failure"];
            401: components["responses"]["Failure"];
            404: components["responses"]["Failure"];
            409: components["responses"]["Failure"];
        };
    };
    listAgentCaptureGrants: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentCaptureGrantListResponse"];
                };
            };
        };
    };
    grantAgentCaptureNotes: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentCaptureGrantRequest"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentCaptureGrantResponse"];
                };
            };
        };
    };
    revokeAgentCaptureGrant: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: "success";
                        /** @constant */
                        desc: "成功";
                        data: null;
                    };
                };
            };
        };
    };
    listAgentMemories: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMemoryListResponse"];
                };
            };
        };
    };
    createAgentMemory: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentMemoryMutation"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMemoryResponse"];
                };
            };
        };
    };
    clearAgentMemories: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentMemoryMutation"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMemoryClearResponse"];
                };
            };
        };
    };
    revokeAgentMemory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentMemoryMutation"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMemoryResponse"];
                };
            };
        };
    };
    correctAgentMemory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentMemoryMutation"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMemoryResponse"];
                };
            };
        };
    };
    getAgentMemorySettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMemorySettingsResponse"];
                };
            };
        };
    };
    updateAgentMemorySettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentMemorySettingsMutation"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMemorySettingsResponse"];
                };
            };
        };
    };
    listAgentMcpProfiles: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMcpProfilesResponse"];
                };
            };
        };
    };
    listAgentMcpConnections: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMcpConnectionListResponse"];
                };
            };
        };
    };
    createAgentMcpConnection: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentMcpCreate"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMcpConnectionResponse"];
                };
            };
        };
    };
    probeAgentMcpConnection: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMcpConnectionResponse"];
                };
            };
        };
    };
    revokeAgentMcpConnection: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentNullResponse"];
                };
            };
        };
    };
    listAgentMcpGrants: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMcpGrantListResponse"];
                };
            };
        };
    };
    grantAgentMcpTool: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentMcpGrantRequest"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMcpGrantResponse"];
                };
            };
        };
    };
    revokeAgentMcpGrant: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentNullResponse"];
                };
            };
        };
    };
    reconcileAgentProposal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentProposalDecision"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentProposalResponse"];
                };
            };
            400: components["responses"]["Failure"];
            401: components["responses"]["Failure"];
            404: components["responses"]["Failure"];
            409: components["responses"]["Failure"];
        };
    };
    listAgentSkills: {
        parameters: {
            query?: {
                enabled?: boolean;
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentSkillListResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    createAgentSkill: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateAgentSkillRequest"];
            };
        };
        responses: {
            /** @description 创建成功 */
            201: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentSkillDetailResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    getAgentSkill: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentSkillDetailResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    updateAgentSkill: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateAgentSkillRequest"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentSkillDetailResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    deleteAgentSkill: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentNullResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    toggleAgentSkill: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ToggleAgentSkillRequest"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentSkillSummaryResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    importAgentSkillFile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /** Format: binary */
                    file: string;
                };
            };
        };
        responses: {
            /** @description 导入成功 */
            201: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentSkillDetailResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    inspectAgentSkillUrl: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InspectAgentSkillUrlRequest"];
            };
        };
        responses: {
            /** @description 解析成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentSkillUrlInspectionResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    importAgentSkillUrl: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ImportAgentSkillUrlRequest"];
            };
        };
        responses: {
            /** @description 导入成功 */
            201: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentSkillDetailResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
}
