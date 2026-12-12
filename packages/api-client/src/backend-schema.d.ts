/** Generated from backend-openapi.yaml. Run backend:generate; do not edit. */
export interface paths {
    "/api/v1/workspace/activity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 汇总登录账号在指定自然日范围内的写作、收集和 Agent 活动 */
        get: operations["getWorkspaceActivity"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workspace/activity/day": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 分页读取指定自然日有活动且当前可访问的页面、收集与会话 */
        get: operations["getWorkspaceActivityDay"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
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
         * @description 用户名去除首尾空白并转小写。凭据为随机 64 字符不透明 Bearer，非 JWT； Redis 保存会话，初始有效期 30 天，并在活跃访问且剩余有效期不足 15 天时自动按 30 天滑动续期（响应头 X-Session-Expires-At 返回新过期时间）。每次登录独立，可同时存在多个会话。 每账号 60 秒最多 10 次、每直接远端地址 60 秒最多 60 次尝试，成功登录也计数。 共享限流由Redisson RRateLimiter OVERALL实现，空闲5分钟清理；不是旧Lua固定窗口。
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
        /**
         * 游标分页查询或随机漫步收集箱卡片
         * @description all 优先展示置顶卡片，recent 按创建时间倒序展示同一范围的活跃卡片。列表响应省略大段 readableMarkdown，仅返回 snapshot 摘要字段、AI理解结果、标签及最新一条追记。
         */
        get: operations["listCaptures"];
        put?: never;
        /**
         * 幂等创建收集卡片
         * @description 支持文本、链接、摘录、图片或浏览器扩展直传正文快照；同步校验附件并解码真实宽高，按需异步调度网页快照抓取与AI理解。
         */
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
        /** 列出当前账号未回收卡片的标签及计数 */
        get: operations["listCaptureTags"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 统计收集箱各视图卡片数量 */
        get: operations["getCaptureStats"];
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
            path: {
                id: string;
            };
            cookie?: never;
        };
        /** 读取单张收集卡片完整详情（含网页主文 Markdown 与全部追记） */
        get: operations["getCapture"];
        put?: never;
        post?: never;
        /** 永久删除回收站中的收集卡片 */
        delete: operations["deleteCapturePermanently"];
        options?: never;
        head?: never;
        /** 即时局部更新卡片标题、置顶或归档状态 */
        patch: operations["patchCapture"];
        trace?: never;
    };
    "/api/v1/captures/{id}/tags": {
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
        /** 添加单个用户标签（若原为 AI 标签则升级保留为 user） */
        post: operations["addCaptureTag"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{id}/tags/{name}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                name: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** 移除卡片上的指定标签（无论来源为 user 或 ai） */
        delete: operations["removeCaptureTag"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{id}/entries": {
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
        /** 新增一条 flomo 式卡片轻追记 */
        post: operations["addCaptureEntry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{id}/entries/{entryId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                entryId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** 删除卡片上已有轻追记 */
        delete: operations["deleteCaptureEntry"];
        options?: never;
        head?: never;
        /** 编辑卡片上已有轻追记 */
        patch: operations["updateCaptureEntry"];
        trace?: never;
    };
    "/api/v1/captures/{id}/trash": {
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
        /** 将收集卡片移入回收站 */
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
            path: {
                id: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 从回收站恢复收集卡片 */
        post: operations["restoreCapture"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{id}/refresh-snapshot": {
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
        /** 重新排队从公开网页安全抓取快照与封面图 */
        post: operations["refreshCaptureSnapshot"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{id}/re-enrich": {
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
        /** 重新排队执行 AI 理解并刷新 AI 自动标签（绝不修改 user 标签） */
        post: operations["reEnrichCapture"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/captures/{id}/promote-document": {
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
        /** 一步将收集卡片沉淀为知识库正式 schemaVersion=4 页面 */
        post: operations["promoteCaptureToDocument"];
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
    "/api/v1/publishing/metadata-suggestions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 使用账号默认模型建议博客发布资料
         * @description 向已配置的个人模型发送当前文章标题和纯文本节选。用户检查并编辑建议后可另行保存草稿或发布文章。
         */
        post: operations["publishingSuggestMetadata"];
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
         * @description 只在可信登录浏览器allow后签发30天opaque Bearer，无刷新凭据；后续活跃请求且剩余有效期不足15天时自动滑动续期30天并通过 X-Session-Expires-At 返回新过期时间。成功挑战只消费一次；重复消费400 device_authorization_consumed。拒绝403 device_authorization_denied，过期400 device_authorization_expired。等待与过快轮询也提交轮询时间，Retry-After为5。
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
    "/api/v1/agent/approval-settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取本人新对话默认审批模式 */
        get: operations["getAgentApprovalSettings"];
        /** 幂等更新本人新对话默认审批模式（不影响已有对话） */
        put: operations["updateAgentApprovalSettings"];
        post?: never;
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
                provider: "tavily" | "e2b" | "outbound_proxy";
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
    "/api/v1/agent/model-providers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取账号的模型服务商 */
        get: operations["listAgentModelProviders"];
        put?: never;
        /** 添加模型服务商 */
        post: operations["createAgentModelProvider"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/model-providers/{providerId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                providerId: string;
            };
            cookie?: never;
        };
        get?: never;
        /** 按服务商修订更新共享端点、协议和凭据 */
        put: operations["updateAgentModelProvider"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/model-providers/{providerId}/archive": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                providerId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 归档没有活动模型且未被启用的语义检索所引用的服务商 */
        post: operations["archiveAgentModelProvider"];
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
    "/api/v1/agent/conversations/{id}/title": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** 修改本人会话的标题 */
        put: operations["renameAgentConversation"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/conversations/{id}/approval-mode": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** 切换本人会话当前审批模式（default | bypass）并推送 SSE 事件 */
        put: operations["updateAgentConversationApprovalMode"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/conversations/{id}/reasoning-effort": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** 切换或清除本人会话当前思考强度覆盖（null 表示跟随模型默认）并推送 SSE 事件 */
        put: operations["updateAgentConversationReasoningEffort"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/conversations/{id}/compactions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 手动将当前会话较早对话压缩为结构化交接摘要，原历史消息保留可查 */
        post: operations["compactAgentConversation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/conversations/{id}/forks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 从指定消息另开对话，保留截至该消息的对话文字 */
        post: operations["forkAgentConversation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/schedules": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 分页查看本人全部会话中的定时任务 */
        get: operations["listAccountAgentSchedules"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/schedules/runs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 分页查看定时任务实际投递的运行及结果 */
        get: operations["listAgentScheduleRuns"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/conversations/{id}/schedules": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 列出本人会话的定时任务及下次触发时间 */
        get: operations["listAgentSchedules"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/conversations/{id}/schedules/{scheduleId}/changes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 修改本人会话中的定时任务 */
        post: operations["changeAgentSchedule"];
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
    "/api/v1/agent/conversations/{id}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 接收会话消息，查询任务状态或原子创建、引导、恢复任务
         * @description auto 与 new_task 消息直接原子创建关联任务并交由执行器流式执行；显式 status_query 返回权威状态答复；steer 与 resume 校验目标任务与修订后原子提交。
         */
        post: operations["postAgentConversationMessage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/conversations/{id}/references": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 在本人会话范围内按关键词与对象类型有界检索可引用的历史工作对象 */
        get: operations["listAgentConversationReferences"];
        put?: never;
        post?: never;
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
    "/api/v1/agent/tasks/{id}/delegated/{childId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按需读取本人子任务的传入背景、增量轨迹、关联材料与完整正文 */
        get: operations["getAgentDelegatedTaskDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/tasks/{id}/delegated/{childId}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 单独停止正在运行的指定子任务，不影响父任务与兄弟子任务 */
        post: operations["cancelAgentDelegatedTask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/tasks/{id}/queue-action": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 移除等待项，或将其文字补充到指定的当前任务
         * @description 仅对同一会话尚未开始的等待项生效。按 operationId 幂等核对。状态或版本冲突时保留原任务。
         */
        post: operations["actOnQueuedAgentTask"];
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
         * @description Authorization Bearer仅在请求头。先读snapshot，再从after续传。SSE id为sequence，data为schemaVersion=2的AgentEvent JSON（独立message事件taskId可为空）；heartbeat只有sequence。过期/未来游标返回409 agent_resync_required；流中错误要求重读快照。观察窗口24秒（传输超时25秒），积压发送完后等待进程内通知，空闲最多15秒发送心跳。增量保留至少7天；最终任务与结果随会话保留。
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
    "/api/v1/agent/proposals/{id}/authorize-mcp": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** authorizeAgentMcpAccess */
        post: operations["authorizeAgentMcpAccess"];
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
    "/api/v1/agent/proposals/{id}/respond": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** agentRespondProposal */
        post: operations["agentRespondProposal"];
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
        post?: never;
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
    "/api/v1/agent/embedding-settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取当前账号语义检索 Embedding 配置、引用服务商状态与后台索引进度 */
        get: operations["getAgentEmbeddingSettings"];
        /** 按修订号与操作标识幂等保存当前账号语义检索 Embedding 配置 */
        put: operations["updateAgentEmbeddingSettings"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/embedding-settings/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 使用选定模型服务商与向量模型执行一次连通性测试（不落库、不回显密钥） */
        post: operations["testAgentEmbeddingSettings"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/mcp/oauth/callback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 在浏览器中完成一次性服务授权 */
        get: operations["completeAgentMcpOAuth"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/agent/connection-options": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listAgentMcpOptions"];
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
    "/api/v1/agent/connections/{id}/oauth/start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["startAgentMcpOAuth"];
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
        put?: never;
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
    "/api/v1/agent/skills/{id}/files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按相对路径按需读取内置或本人自定义技能的单个附带文件正文 */
        get: operations["getAgentSkillFile"];
        put?: never;
        post?: never;
        delete?: never;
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
    "/api/v1/shares": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 列出当前账号所有单篇私密分享链接及源文档状态 */
        get: operations["listDocumentShares"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shares/documents/{documentId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                documentId: string;
            };
            cookie?: never;
        };
        /** 查询指定文档的私密分享配置（未分享时 data 为 null） */
        get: operations["getDocumentShare"];
        /** 创建或更新指定文档的私密链接分享开关与有效期策略 */
        put: operations["upsertDocumentShare"];
        post?: never;
        /** 永久删除指定文档的私密分享记录，原链接立即失效 */
        delete: operations["deleteDocumentShare"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shares/documents/{documentId}/rotate": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                documentId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 轮换指定文档的私密分享令牌，旧链接立即失效 */
        post: operations["rotateDocumentShare"];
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
            code: "authorization_pending" | "slow_down" | "device_authorization_denied" | "device_authorization_expired" | "device_authorization_consumed" | "device_authorization_decided" | "tag_exists" | "method_not_allowed" | "unsupported_media_type" | "invalid_input" | "unauthenticated" | "invalid_credentials" | "not_found" | "document_revision_conflict" | "revision_conflict" | "operation_conflict" | "account_exists" | "rate_limited" | "payload_too_large" | "dependency_unavailable" | "internal_error" | "preview_mismatch" | "agent_document_draft_scope" | "agent_vision_required" | "publishing_suggestion_failed" | "agent_model_unavailable" | "agent_budget_exhausted" | "agent_lease_lost" | "scope_required" | "agent_result_expired" | "agent_resync_required";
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
        WorkspaceActivityDay: {
            /** Format: date */
            date: string;
            /** Format: int64 */
            editedPages: number;
            /** Format: int64 */
            newCaptures: number;
            /** Format: int64 */
            activeConversations: number;
        };
        WorkspaceActivitySummary: {
            /**
             * Format: date
             * @description 起始自然日，含当日
             */
            from: string;
            /**
             * Format: date
             * @description 截止自然日，含当日
             */
            to: string;
            /**
             * Format: int64
             * @description 区间内保存过的不同页面数
             */
            editedPages: number;
            /** Format: int64 */
            newCaptures: number;
            /** @description 有页面保存或新增收集的自然日数 */
            activeDays: number;
            /**
             * Format: int64
             * @description 区间内有活动的不同会话数
             */
            activeConversations: number;
            /**
             * Format: int64
             * @description 已绑定模型并预留预算的请求尝试总数，包含随后在本地预检结束的尝试
             */
            modelRequests: number;
            /**
             * Format: int64
             * @description 已结算的输入和输出 Token 之和。有请求但全部未知时为 null，无请求时为 0
             */
            knownTokens: number | null;
            /** Format: int64 */
            unknownRequests: number;
            /** @description 区间内按请求次数使用最多的模型名称 */
            topModel: string | null;
            /** @description 按日期升序返回有活动的日期，范围内省略的日期计为零 */
            days: components["schemas"]["WorkspaceActivityDay"][];
        };
        WorkspaceActivityItem: {
            /** @enum {string} */
            kind: "document" | "capture" | "conversation";
            id: string;
            title: string;
        };
        WorkspaceActivityDayPage: {
            items: components["schemas"]["WorkspaceActivityItem"][];
            /** Format: int64 */
            total: number;
            page: number;
            /** @constant */
            pageSize: 50;
        };
        WorkspaceActivitySummaryResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["WorkspaceActivitySummary"];
        };
        WorkspaceActivityDayResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["WorkspaceActivityDayPage"];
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
        CaptureAsset: {
            /** Format: uuid */
            assetId: string;
            position: number;
            width: number | null;
            height: number | null;
        };
        CaptureTag: {
            name: string;
            /** @enum {string} */
            origin: "user" | "ai";
        };
        CaptureEntry: {
            /** Format: uuid */
            id: string;
            body: string;
            createdAt: components["schemas"]["Instant"];
            updatedAt: components["schemas"]["Instant"];
        };
        CaptureSnapshotSummary: {
            /** @enum {string} */
            status: "pending" | "ready" | "failed";
            /** @enum {string} */
            origin: "server" | "extension";
            title: string | null;
            description: string | null;
            siteName: string | null;
            author: string | null;
            /** Format: uuid */
            coverAssetId: string | null;
            coverWidth: number | null;
            coverHeight: number | null;
            /** @description 快照包含适合站内阅读的连续正文或技术内容 */
            hasReadableContent: boolean;
            /** @enum {string|null} */
            errorCode: "blocked_target" | "network_error" | "too_large" | "non_html" | "http_4xx" | "http_5xx" | "parse_error" | "too_many_redirects" | "invalid_image" | null;
            /** Format: date-time */
            fetchedAt: string | null;
        };
        CaptureSnapshotDetail: {
            /** @enum {string} */
            status: "pending" | "ready" | "failed";
            /** @enum {string} */
            origin: "server" | "extension";
            title: string | null;
            description: string | null;
            siteName: string | null;
            author: string | null;
            /** Format: uuid */
            coverAssetId: string | null;
            coverWidth: number | null;
            coverHeight: number | null;
            readableMarkdown: string | null;
            /** @description 快照包含适合站内阅读的连续正文或技术内容 */
            hasReadableContent: boolean;
            /** @enum {string|null} */
            errorCode: "blocked_target" | "network_error" | "too_large" | "non_html" | "http_4xx" | "http_5xx" | "parse_error" | "too_many_redirects" | "invalid_image" | null;
            /** Format: date-time */
            fetchedAt: string | null;
        };
        CaptureEnrichment: {
            /** @enum {string} */
            status: "pending" | "ready" | "skipped" | "failed";
            summary: string | null;
            imageCaption: string | null;
            /**
             * @description 成功生成本次摘要时可核实的材料来源
             * @enum {string|null}
             */
            basis?: "page_text" | "page_description" | "user_content" | "image" | "web_lookup" | null;
            modelName: string | null;
            errorCode: string | null;
            /** Format: date-time */
            enrichedAt: string | null;
        };
        CaptureCard: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: "note" | "link" | "quote" | "image";
            rawText: string;
            sourceUrl: string | null;
            sourceHostname: string | null;
            title: string | null;
            displayTitle: string;
            pinned: boolean;
            archived: boolean;
            /** Format: int64 */
            revision: number;
            assets: components["schemas"]["CaptureAsset"][];
            tags: components["schemas"]["CaptureTag"][];
            snapshot: components["schemas"]["CaptureSnapshotSummary"] | null;
            enrichment: components["schemas"]["CaptureEnrichment"] | null;
            entryCount: number;
            latestEntry: components["schemas"]["CaptureEntry"] | null;
            /** Format: date-time */
            trashedAt: string | null;
            createdAt: components["schemas"]["Instant"];
            updatedAt: components["schemas"]["Instant"];
        };
        CaptureDetail: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: "note" | "link" | "quote" | "image";
            rawText: string;
            sourceUrl: string | null;
            sourceHostname: string | null;
            title: string | null;
            displayTitle: string;
            pinned: boolean;
            archived: boolean;
            /** Format: int64 */
            revision: number;
            assets: components["schemas"]["CaptureAsset"][];
            tags: components["schemas"]["CaptureTag"][];
            snapshot: components["schemas"]["CaptureSnapshotDetail"] | null;
            enrichment: components["schemas"]["CaptureEnrichment"] | null;
            entryCount: number;
            entries: components["schemas"]["CaptureEntry"][];
            /** Format: date-time */
            trashedAt: string | null;
            createdAt: components["schemas"]["Instant"];
            updatedAt: components["schemas"]["Instant"];
        };
        CaptureListPage: {
            items: components["schemas"]["CaptureCard"][];
            nextCursor: string | null;
        };
        CaptureCreateResult: {
            /** Format: uuid */
            id: string;
            /** Format: int64 */
            revision: number;
            capture: components["schemas"]["CaptureDetail"];
        };
        CaptureStats: {
            /** Format: int64 */
            total: number;
            /** Format: int64 */
            pinned: number;
            /** Format: int64 */
            archived: number;
            /** Format: int64 */
            trashed: number;
        };
        CaptureTagSummary: {
            name: string;
            /** Format: int64 */
            count: number;
        };
        CaptureTagList: {
            items: components["schemas"]["CaptureTagSummary"][];
        };
        CapturePromoteResult: {
            /** Format: uuid */
            documentId: string;
            title: string;
        };
        ClientSnapshotRequest: {
            title?: string;
            description?: string;
            siteName?: string;
            author?: string;
            /** Format: uri */
            coverImageUrl?: string;
            readableMarkdown?: string;
        };
        CaptureCreateRequest: {
            /** Format: uuid */
            clientOperationId: string;
            rawText?: string;
            /** Format: uri */
            sourceUrl?: string;
            title?: string;
            entry?: string;
            tags?: string[];
            assetIds?: string[];
            clientSnapshot?: components["schemas"]["ClientSnapshotRequest"];
        };
        CapturePatchRequest: {
            title?: string;
            clearTitle?: boolean;
            pinned?: boolean;
            archived?: boolean;
            /** Format: int64 */
            baseRevision?: number;
        };
        CaptureTagAddRequest: {
            name: string;
        };
        CaptureEntryRequest: {
            body: string;
        };
        CapturePromoteRequest: {
            /** Format: uuid */
            clientOperationId?: string;
            title?: string;
            /** Format: uuid */
            parentId?: string;
            position?: number;
        };
        CaptureCreateResponse: {
            /** @enum {string} */
            code: "success";
            /** @enum {string} */
            desc: "成功";
            data: components["schemas"]["CaptureCreateResult"];
        };
        CaptureDetailResponse: {
            /** @enum {string} */
            code: "success";
            /** @enum {string} */
            desc: "成功";
            data: components["schemas"]["CaptureDetail"];
        };
        CaptureListResponse: {
            /** @enum {string} */
            code: "success";
            /** @enum {string} */
            desc: "成功";
            data: components["schemas"]["CaptureListPage"];
        };
        CaptureTagListResponse: {
            /** @enum {string} */
            code: "success";
            /** @enum {string} */
            desc: "成功";
            data: components["schemas"]["CaptureTagList"];
        };
        CaptureStatsResponse: {
            /** @enum {string} */
            code: "success";
            /** @enum {string} */
            desc: "成功";
            data: components["schemas"]["CaptureStats"];
        };
        CapturePromoteResponse: {
            /** @enum {string} */
            code: "success";
            /** @enum {string} */
            desc: "成功";
            data: components["schemas"]["CapturePromoteResult"];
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
            warnings: ("private_link_as_text" | "resource_not_public" | "html_download_only" | "html_external_resources_blocked")[];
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
        PublishingMetadataSuggestionInput: {
            /** @description 当前标题，允许空字符串，最多 200 个 UTF-16 单元。 */
            title: string;
            /** @description 当前文章的非空白纯文本节选，最多 16000 个 UTF-16 单元。 */
            text: string;
        };
        PublishingMetadataSuggestion: {
            title: string;
            summary: string;
            slug: string;
            tags: string[];
        };
        PublishingError: {
            code: string;
            desc: string;
            data: null;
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
        AgentSchedule: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            createdByTaskId: string;
            instruction: string;
            /** @enum {string} */
            type: "once" | "cron";
            /** Format: date-time */
            runAt: string | null;
            cron: string | null;
            /** @description IANA 时区名 */
            timeZone: string;
            /** Format: date-time */
            nextRunAt: string | null;
            /** @enum {string} */
            status: "active" | "paused" | "completed" | "cancelled";
            /** @enum {string|null} */
            pauseReason?: "user" | "session_expired" | "conversation_full" | null;
            /** Format: int64 */
            version: number;
        };
        AgentAccountSchedule: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            conversationId: string;
            conversationTitle: string;
            /** Format: uuid */
            createdByTaskId: string;
            instruction: string;
            /** @enum {string} */
            type: "once" | "cron";
            /** Format: date-time */
            runAt: string | null;
            cron: string | null;
            /** @description IANA 时区名 */
            timeZone: string;
            /** Format: date-time */
            nextRunAt: string | null;
            /** @enum {string} */
            status: "active" | "paused" | "completed" | "cancelled";
            /** @enum {string|null} */
            pauseReason?: "user" | "session_expired" | "conversation_full" | null;
            /** Format: int64 */
            version: number;
        };
        AgentScheduleTrigger: {
            /** Format: uuid */
            scheduleId: string;
            /** Format: uuid */
            createdByTaskId: string;
            /** Format: date-time */
            scheduledFor: string;
            /** @description 本次实际投递的指令 */
            instruction: string;
        };
        AgentScheduleRun: {
            /** Format: uuid */
            scheduleId: string;
            /** Format: uuid */
            createdByTaskId: string;
            /** Format: uuid */
            conversationId: string;
            conversationTitle: string;
            /** Format: uuid */
            taskId: string;
            /** Format: date-time */
            scheduledFor: string;
            /** @description 本次投递时的原始指令 */
            instruction: string;
            /** @enum {string} */
            status: "queued" | "running" | "stopping" | "waiting_confirmation" | "completed" | "blocked" | "cancelled";
            /** @description 已交付回答的摘录或阻塞原因 */
            resultSummary: string | null;
        };
        AgentSentReference: {
            /** @enum {string} */
            purpose: "context" | "edit_target";
            ref: components["schemas"]["AgentWorkRef"];
            title: string;
            versionLabel?: string | null;
        };
        AgentUsedSource: {
            /** Format: uuid */
            sourceTaskId: string;
            material: components["schemas"]["AgentMaterial"];
        };
        AgentAccountSchedulePage: {
            items: components["schemas"]["AgentAccountSchedule"][];
            /** Format: int64 */
            total: number;
            page: number;
            pageSize: number;
        };
        AgentAccountSchedulePageResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentAccountSchedulePage"];
        };
        AgentScheduleRunPage: {
            items: components["schemas"]["AgentScheduleRun"][];
            /** Format: int64 */
            total: number;
            page: number;
            pageSize: number;
        };
        AgentScheduleRunPageResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentScheduleRunPage"];
        };
        /** @description 编辑时提交完整指令、类型、时区及对应的单次时刻或五段 cron。 */
        AgentScheduleChange: {
            /** @enum {string} */
            action: "edit" | "pause" | "resume" | "cancel";
            /** Format: int64 */
            expectedVersion: number;
            instruction?: string;
            /** @enum {string} */
            type?: "once" | "cron";
            /** Format: date-time */
            runAt?: string | null;
            cron?: string | null;
            timeZone?: string;
        };
        AgentScheduleResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentSchedule"];
        };
        AgentScheduleListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentSchedule"][];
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
            /**
             * @description 会话当前审批模式（default | bypass）
             * @enum {string}
             */
            approvalMode?: "default" | "bypass";
            /**
             * @description 会话级思考强度覆盖；缺省或 null 表示跟随当前生效模型默认设置
             * @enum {string|null}
             */
            reasoningEffort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | null;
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
        AgentApprovalSettings: {
            /** @enum {string} */
            defaultMode: "default" | "bypass";
            /** Format: int64 */
            revision: number;
            /** Format: date-time */
            updatedAt?: string | null;
        };
        AgentApprovalSettingsMutation: {
            /** Format: uuid */
            operationId: string;
            /** Format: int64 */
            baseRevision: number;
            /** @enum {string} */
            defaultMode: "default" | "bypass";
        };
        AgentApprovalSettingsResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentApprovalSettings"];
        };
        AgentUpdateApprovalModeRequest: {
            /** @enum {string} */
            approvalMode: "default" | "bypass";
        };
        AgentUpdateReasoningEffortRequest: {
            /**
             * @description 会话级思考强度覆盖；null 表示清除覆盖并跟随当前模型默认设置
             * @enum {string|null}
             */
            reasoningEffort: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | null;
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
            provider: "tavily" | "e2b" | "outbound_proxy";
            revision: number;
            enabled: boolean;
            credentialConfigured: boolean;
            templateId: string | null;
            credentialStorageReady: boolean;
            /** @description 仅表示配置完整且可解密，不代表远端连通性 */
            available: boolean;
            /** @description 仅E2B有效；默认false禁网，开启后仅允许沙箱出网，仍禁公网入站与业务凭据 */
            allowInternet: boolean;
            /** @description 仅outbound_proxy有效；代理服务根地址 */
            endpointUrl?: string | null;
        };
        AgentToolServiceSettingsMutation: {
            /** Format: uuid */
            operationId: string;
            baseRevision: number;
            enabled: boolean;
            /** @description null保留原Key或令牌；清除需clearCredential */
            apiKey?: string | null;
            /** @description E2B启用时必填；Tavily与outbound_proxy必须为空 */
            templateId?: string | null;
            clearCredential: boolean;
            /** @description E2B沙箱是否允许访问公网；默认false，Tavily与outbound_proxy必须为false或省略 */
            allowInternet?: boolean;
            /** @description 仅outbound_proxy有效且启用时必填；仅允许HTTPS或受控回环HTTP，无凭据、查询参数与片段，末尾斜杠将被规范移除；Tavily与E2B必须为空 */
            endpointUrl?: string | null;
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
            /** @enum {string} */
            outputCapSource?: "explicit" | "model_default";
            requestTimeoutSeconds: number;
            /** @description 可选显式上下文窗口上限；留空按模型族自动推断 */
            contextWindowTokens?: number | null;
        };
        AgentModelProvider: {
            /** Format: uuid */
            id: string;
            revision: number;
            name: string;
            /** @enum {string} */
            apiStyle: "responses" | "gemini";
            baseUrl: string;
            /** @description 仅 Gemini 或官方 OpenAI（api.openai.com）可启用账号出站代理 */
            useProxy: boolean;
            hasApiKey: boolean;
            archived: boolean;
        };
        AgentModelProviderCatalog: {
            revision: number;
            items: components["schemas"]["AgentModelProvider"][];
        };
        AgentModelProviderMutation: {
            /** Format: uuid */
            operationId: string;
            /** @description 新建时可省略或为 0，更新时须提供当前修订 */
            baseRevision?: number;
            name: string;
            /** @enum {string} */
            apiStyle: "responses" | "gemini";
            baseUrl: string;
            /** @description 新建或切换端点、协议时必须提供 */
            apiKey?: string | null;
            /** @description 仅 Gemini 或官方 OpenAI（api.openai.com）可启用账号出站代理 */
            useProxy: boolean;
        };
        AgentModelProfile: {
            /** Format: uuid */
            id: string;
            revision: number;
            /** Format: uuid */
            configurationVersionId: string;
            name: string;
            /** Format: uuid */
            providerId: string;
            modelName: string;
            enabled: boolean;
            archived: boolean;
            reasoningSummary: boolean;
            options: components["schemas"]["AgentModelProfileOptions"];
            supportedEfforts: string[];
            /** @description 用户声明的图片能力；null 表示未知 */
            supportsVision?: boolean | null;
            /** @description 经三级策略解析后按规范序排列的生效思考强度列表 */
            effectiveSupportedEfforts?: string[];
            /**
             * @description 生效思考强度来源（configured 显式自定义 | inferred 模型族自动推断 | none 非推理或未知模型）
             * @enum {string}
             */
            supportedEffortsSource?: "configured" | "inferred" | "none";
        };
        AgentModelProfileMutation: {
            /** Format: uuid */
            operationId: string;
            baseRevision: number;
            name: string;
            /** Format: uuid */
            providerId: string;
            modelName: string;
            enabled: boolean;
            /** @description 是否请求返回推理摘要（同时支持 responses 与 Gemini 思考模型） */
            reasoningSummary?: boolean;
            /** @description 默认思考强度，须命中生效档位列表（同时支持 responses 与 Gemini 思考模型） */
            reasoningEffort?: string | null;
            maxOutputTokens?: number | null;
            /** @description 可选显式上下文窗口上限；留空按模型族自动推断 */
            contextWindowTokens?: number | null;
            requestTimeoutSeconds?: number | null;
            /** @description 空数组或 null 表示自动推断；非空表示显式自定义（同时支持 responses 与 Gemini 思考模型） */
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
        AgentModelProviderResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentModelProvider"];
        };
        AgentModelProviderCatalogResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentModelProviderCatalog"];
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
            apiStyle: "responses" | "gemini";
            available: boolean;
        };
        /** @description 修改已有文档时必须同时提供 documentId 与 baseRevision。文件必须指定 outputs 下的相对路径。新建文档不接受其他参数。 */
        AgentDeliveryTarget: {
            /** @enum {string} */
            kind: "document_edit" | "document_create" | "output";
            /** Format: uuid */
            documentId?: string;
            baseRevision?: number;
            expectedPath?: string;
        };
        AgentExecutionInputs: {
            /** @description 限制本任务仅可查询。可在新建任务或 steer 时开启，只能收紧。与交付清单、草稿及工作流互斥。 */
            readOnly?: boolean;
            /** @description 新任务的必选交付项，按目标去重，不能用于授予权限。 */
            deliveries?: components["schemas"]["AgentDeliveryTarget"][];
            /** @description 发起本次请求时的 IANA 设备时区，用于解释自然语言日期。 */
            timeZone?: string;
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
            /** @description 产物修订版本号，从 1 起递增 */
            version: number;
            /**
             * Format: uuid
             * @description 续改既有产物时的上游来源产物标识
             */
            parentOutputId?: string | null;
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
                /** @enum {string} */
                outputCapSource?: "explicit" | "model_default";
                requestTimeoutSeconds: number;
                contextWindowTokens?: number | null;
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
            activeMillis?: number | null;
            /** Format: int64 */
            inputTokens?: number | null;
            /** Format: int64 */
            cachedTokens?: number | null;
            /** Format: int64 */
            latestInputTokens?: number | null;
        };
        /** @description 封闭工作对象强类型引用，按 refType 区分打开对象所需的精确身份与版本，不自带权限 */
        AgentWorkRef: {
            /** @constant */
            refType: "material";
            /** Format: uuid */
            sourceTaskId: string;
            /** Format: uuid */
            materialId: string;
            sha256?: string | null;
        } | {
            /** @constant */
            refType: "document";
            /** Format: uuid */
            documentId: string;
            /** Format: int64 */
            revision: number;
        } | {
            /** @constant */
            refType: "capture";
            /** Format: uuid */
            captureId: string;
            /** Format: int64 */
            revision: number;
        } | {
            /** @constant */
            refType: "output";
            /** Format: uuid */
            sourceTaskId: string;
            /** Format: uuid */
            outputId: string;
            version: number;
            sha256?: string | null;
            relativePath?: string | null;
        } | {
            /** @constant */
            refType: "proposal";
            /** Format: uuid */
            proposalId: string;
            proposalKind: string;
            targetId?: string | null;
        } | {
            /** @constant */
            refType: "task";
            /** Format: uuid */
            taskId: string;
            /** Format: int64 */
            goalRevision: number;
        };
        AgentWorkRefSummary: {
            ref: components["schemas"]["AgentWorkRef"];
            title: string;
            versionLabel?: string | null;
            status?: string | null;
            /** Format: uuid */
            sourceTaskId?: string | null;
            /** Format: int64 */
            goalRevision: number;
            /** Format: date-time */
            touchedAt?: string | null;
            /** @description 外部网页或链接收集卡片对应的原始公开 URL，无外部链接时为 null。 */
            sourceUrl?: string | null;
        };
        AgentDeliveryItem: {
            deliveryId: string;
            /** @enum {string} */
            kind: "answer" | "output" | "document_edit" | "document_create" | "capture_note" | "mcp_action" | "mcp_access" | "system_action";
            label: string;
            required: boolean;
            /** @enum {string} */
            status: "pending" | "delivered" | "pending_approval" | "draft" | "incomplete" | "failed" | "unknown";
            ref?: components["schemas"]["AgentWorkRef"] | null;
            /** @description 未交付的稳定原因编码，例如 output_unpublished、output_missing */
            reason?: string | null;
            /** @description 建议处理交付项的内部动作标识，不代表允许继续原任务 */
            nextAction?: string | null;
            receiptOperationId?: string | null;
        };
        AgentConversationForkRequest: {
            /** Format: uuid */
            operationId: string;
            anchor: components["schemas"]["AgentConversationForkAnchor"];
        };
        AgentConversationForkAnchor: {
            /** @enum {string} */
            kind: "message" | "task_goal" | "task_answer" | "task_message";
            /** @description 会话消息 ID、目标或回答所属任务 ID，或已闭合的流消息 ID。 */
            id: string;
            /**
             * Format: int64
             * @description 选择任务目标或最终回答时必填，取界面展示的目标版本。
             */
            goalRevision?: number;
        };
        AgentConversationMessage: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            conversationId: string;
            /**
             * Format: uuid
             * @description 用户消息的幂等操作标识；助手消息为空。
             */
            operationId?: string | null;
            /**
             * @description system 用于分支继承的定时指令及会话压缩边界摘要。
             * @enum {string}
             */
            role: "user" | "assistant" | "system";
            /** @enum {string} */
            kind: "user_input" | "status_reply" | "fork_history" | "compaction_summary";
            content: string;
            /** @enum {string|null} */
            action?: "auto" | "new_task" | "steer" | "resume" | "status_query" | null;
            /** Format: uuid */
            linkedTaskId?: string | null;
            /** Format: uuid */
            targetTaskId?: string | null;
            /** Format: int64 */
            targetGoalRevision?: number | null;
            /** @description 发送时已核验的用途、标题与版本。旧消息没有用途证据时为空。 */
            sentReferences?: components["schemas"]["AgentSentReference"][];
            references: components["schemas"]["AgentWorkRef"][];
            /** @description 仅 kind=compaction_summary 时携带的压缩元数据 */
            compactionMeta?: components["schemas"]["AgentConversationCompactionMeta"] | null;
            /** Format: date-time */
            createdAt: string;
        };
        AgentConversationCompactionRequest: {
            /** Format: uuid */
            operationId: string;
            /** @description 可选保留重点说明，如「保留架构与接口决策」 */
            instruction?: string | null;
        };
        AgentConversationCompactionMeta: {
            compactedTurns: number;
            sourceChars: number;
            summaryChars: number;
            instruction?: string | null;
        };
        AgentConversationCompaction: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            conversationId: string;
            /** Format: uuid */
            messageId: string;
            /** Format: uuid */
            anchorTaskId?: string | null;
            compactedTurns: number;
            sourceChars: number;
            summaryChars: number;
            instruction?: string | null;
            summary: string;
            /** Format: date-time */
            createdAt: string;
            /** Format: int64 */
            sequence: number;
        };
        AgentConversationCompactionResponse: {
            /** @constant */
            code: "success";
            desc: string;
            data: components["schemas"]["AgentConversationCompaction"];
        };
        AgentConversationContextBreakdown: {
            systemAndTools: number;
            compactionSummary: number;
            history: number;
            workingSet: number;
            currentTask: number;
        };
        AgentConversationLastCompaction: {
            /** Format: date-time */
            compactedAt: string;
            compactedTurns: number;
            sourceChars: number;
            summaryChars: number;
            savedTokensEstimate: number;
        };
        AgentConversationPromptCacheUsage: {
            /** Format: int64 */
            inputTokens: number;
            /** Format: int64 */
            cachedTokens: number;
            settledRequests: number;
            /** Format: int64 */
            latestInputTokens?: number | null;
            /** Format: int64 */
            latestCachedTokens?: number | null;
        };
        AgentConversationContextUsage: {
            usedTokens: number;
            meterMaxTokens: number;
            hardWindowTokens: number;
            triggerTokens: number;
            reservedOutputTokens: number;
            /** @enum {string} */
            windowSource: "configured" | "inferred" | "default";
            /** @enum {string} */
            estimationMode: "exact" | "estimated";
            modelName?: string | null;
            historyTurns: number;
            historyOmitted: number;
            compactableTurns: number;
            canCompact: boolean;
            compactDisabledReason?: string | null;
            breakdown: components["schemas"]["AgentConversationContextBreakdown"];
            lastCompaction?: components["schemas"]["AgentConversationLastCompaction"] | null;
            /** @description 会话全部已结算请求的真实 Prompt 缓存命中统计；无有效已结算输入用量时为 null */
            promptCache?: components["schemas"]["AgentConversationPromptCacheUsage"] | null;
        };
        AgentDelegatedTask: {
            /** Format: uuid */
            id: string;
            goal: string;
            /** @description 子 Agent 角色短标签（如 知识调研、协议对照、内容审阅） */
            role?: string | null;
            /** @enum {string} */
            status: "running" | "succeeded" | "failed" | "cancelled";
            /** @description 子 Agent 返回的摘要或本次未完成的原因 */
            summary?: string | null;
            /** @description 运行中当前动作或工具阶段，终态时为空 */
            currentActivity?: string | null;
            /** @description 已执行的模型迭代轮次 */
            iterationCount?: number;
            /** @description 本次子任务允许的最大迭代轮次 */
            maxIterations?: number;
            /** @description 已执行的工具调用次数 */
            toolCallCount?: number;
            /** @description 单调递增的轨迹版本号，仅在用户打开详情时触发增量拉取 */
            traceVersion?: number;
            /**
             * Format: int64
             * @description 子任务执行耗时（毫秒）
             */
            durationMs?: number | null;
            /**
             * @description 结构化失败或取消原因编码
             * @enum {string|null}
             */
            errorCode?: "timeout" | "max_iterations" | "budget_exhausted" | "model_gate_timeout" | "model_error" | "empty_result" | "cancelled_by_user" | "parent_cancelled" | "internal_error" | null;
            /** @description 面向用户的脱敏中文诊断说明 */
            errorMessage?: string | null;
            /** @description 回传摘要是否相对完整正文发生截断 */
            truncated?: boolean;
            /** @description 完整产出正文的字符数 */
            fullResultChars?: number | null;
            /** Format: date-time */
            startedAt?: string | null;
            /** Format: date-time */
            finishedAt?: string | null;
        };
        AgentDelegatedTaskStep: {
            /** Format: uuid */
            id: string;
            stepNo: number;
            /** @enum {string} */
            kind: "thinking" | "tool_call" | "error";
            /** @enum {string} */
            status: "running" | "completed" | "failed" | "cancelled";
            title: string;
            detailSummary?: string | null;
            inputJson?: string | null;
            outputPreview?: string | null;
            materialId?: string | null;
            /** Format: int64 */
            durationMs?: number | null;
            /** Format: date-time */
            startedAt: string;
            /** Format: date-time */
            finishedAt?: string | null;
        };
        AgentDelegatedTaskMaterial: {
            /** Format: uuid */
            id: string;
            title: string;
            documentId?: string | null;
            captureId?: string | null;
            /** Format: int64 */
            revision: number;
            characters?: number;
        };
        AgentDelegatedTaskDetail: {
            task: components["schemas"]["AgentDelegatedTask"];
            /** @description 父任务传入的原始背景材料 */
            context?: string | null;
            /** @description 子任务完整产出正文（不截断至 4000 字） */
            fullOutput?: string | null;
            /** @description 完整产出超过 64KiB 时是否按边界截断 */
            outputTruncated?: boolean;
            /** @description 超长结果在 ExecutionResults 中的只读引用 ID */
            fullResultRef?: string | null;
            /** @description 脱敏后的技术诊断行，供折叠区域查看 */
            errorDiagnostic?: string | null;
            steps: components["schemas"]["AgentDelegatedTaskStep"][];
            materials: components["schemas"]["AgentDelegatedTaskMaterial"][];
        };
        AgentDocumentEditProgress: {
            /** @description 当前目标修订已取得正式保存回执的编辑次数，跨文档累计。 */
            savedSegments: number;
            /** @description 该目标读取过文章且没有文章写入回执。 */
            readBeforeSave?: boolean;
            lastSavedLabel?: string | null;
            /** Format: int64 */
            lastSavedRevision?: number | null;
            /** @description 仍有待改内容的文章在保存时指定的下一段。 */
            nextSegmentLabel?: string | null;
            /** @description 下一段所属文章。 */
            nextDocumentId?: string | null;
            /** @description 最近一次保存的文章。 */
            documentId?: string | null;
        };
        AgentTask: {
            /** @description 按任务冻结的只读限制，开启后免审批模式不能放宽。 */
            readOnly?: boolean;
            /** @description 由投递账本关联到本次任务的定时触发。普通任务及无关联历史为空。 */
            scheduleTrigger?: components["schemas"]["AgentScheduleTrigger"] | null;
            workflow?: components["schemas"]["AgentDocumentWorkflowView"] | null;
            id: string;
            conversationId: string;
            goal: string;
            /** Format: int64 */
            goalRevision: number;
            /** @enum {string} */
            status: "queued" | "running" | "stopping" | "waiting_confirmation" | "completed" | "blocked" | "cancelled";
            modelId: string;
            /** @description 当前任务固定版本的模型名称，切换会话模型不会改变此字段。无法确定时省略。 */
            modelName?: string;
            answer?: string;
            /** @description 当前打开模型消息的独立文本；消息间及关闭后可为空 */
            currentText?: string;
            /** @description 当前打开消息的稳定标识；消息间及关闭后可为空 */
            currentMessageId?: string;
            messageHistory?: components["schemas"]["AgentStreamMessagePage"];
            /** @description 任务暂停原因。model_request_timeout 表示模型请求或中转网关超时，model_output_limit 表示提供方明确报告达到单次生成上限，model_stream_interrupted 表示模型连接提前结束，external_outcome_unknown 表示写入结果待核对，model_output_incomplete 表示其他不完整输出。 */
            blocker?: string;
            /** @description 服务端权威阻塞原因中文说明，未阻塞或未知编码时为 null。 */
            blockerMessage?: string | null;
            modelRequests: number;
            /** Format: int64 */
            activeMillis: number;
            historyTurns: number;
            historyOmitted: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            plan?: string;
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
            /** @description 当前回答中明确引用且同一目标修订有阅读记录的材料。 */
            usedSources?: components["schemas"]["AgentUsedSource"][];
            materials: components["schemas"]["AgentMaterial"][];
            editProgress?: components["schemas"]["AgentDocumentEditProgress"] | null;
            proposals: components["schemas"]["AgentProposal"][];
            /** @description 本轮目标修订的逐项交付核验清单，独立说明已交付项与仍待完成项 */
            deliveries: components["schemas"]["AgentDeliveryItem"][];
            /** @description 当前快照允许原地继续任务，提交时仍会重新核验 */
            canResume?: boolean;
            /** @description 首次执行前可以编辑或移除的普通等待项 */
            canManageQueuedTask?: boolean;
            /** @description 可以将本等待项作为纯文字补充到同会话正在运行的普通任务 */
            canApplyQueuedText?: boolean;
            /**
             * @description 等待项已经移除或合并入当前任务
             * @enum {string|null}
             */
            queueDisposition?: "removed" | "applied" | null;
            /** @description 当前目标修订的子任务，按分派顺序列出；空数组表示尚无子任务 */
            delegatedTasks?: components["schemas"]["AgentDelegatedTask"][];
            sandbox?: components["schemas"]["AgentSandboxTask"];
            /** @description 任务挂载的本地上传资产元数据，供历史刷新后工作台「输入」视图展示 */
            inputAssets?: components["schemas"]["AgentWorkspaceInputAsset"][];
            /** @description 沙箱自由执行自动同步或主动发布的工作区产物清单 */
            workspaceOutputs?: components["schemas"]["AgentWorkspaceOutput"][];
            /**
             * Format: uuid
             * @description 触发创建本任务的会话消息标识
             */
            triggerMessageId?: string | null;
            /**
             * Format: uuid
             * @description 关联修改既有成果时的父任务标识
             */
            parentTaskId?: string | null;
            /** @description 正在修改的来源产物或文档引用摘要，驱动界面来源版本徽章 */
            sourceRef?: components["schemas"]["AgentWorkRefSummary"] | null;
            /**
             * Format: uuid
             * @description 用户明确要求质量返工时的原任务标识
             */
            reworkOfTaskId?: string | null;
            /**
             * Format: uuid
             * @description 若已被用户修改重跑替代，指向替代新任务标识，否则为 null
             */
            supersededByTaskId?: string | null;
        };
        AgentSnapshot: {
            conversation: components["schemas"]["AgentConversation"];
            messages: components["schemas"]["AgentConversationMessage"][];
            tasks: components["schemas"]["AgentTask"][];
            references: components["schemas"]["AgentWorkRefSummary"][];
            /** Format: int64 */
            sequence: number;
            /** @description 服务端权威计算的会话上下文窗口占用与可压缩状态 */
            contextUsage?: components["schemas"]["AgentConversationContextUsage"] | null;
            /** @description 本会话历史产生的个人长期记忆变更回执列表（含实时撤销状态回填） */
            memoryUpdates?: components["schemas"]["AgentMemoryUpdateEvent"][];
        };
        AgentMemoryUpdateItem: {
            id: string;
            topic: string;
            content: string;
            /** Format: int64 */
            revision: number;
            /** @enum {string} */
            action: "saved" | "updated" | "forgotten";
            /** @description 当前记忆是否已被撤销（快照回填按最新表状态填充） */
            revoked?: boolean | null;
        };
        AgentMemoryUpdateEvent: {
            taskId?: string | null;
            /** @enum {string} */
            source: "tool" | "background";
            items: components["schemas"]["AgentMemoryUpdateItem"][];
            /** Format: date-time */
            occurredAt?: string | null;
        };
        AgentExecutionItem: {
            id: string;
            taskId: string;
            callId: string;
            /** @enum {string} */
            kind: "tool" | "message" | "compaction";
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
            /** @description 服务端权威工具中文展示名称，非工具项可省略 */
            displayLabel?: string;
            /**
             * @description 服务端权威工具语义分类编码，非工具项可省略
             * @enum {string}
             */
            category?: "read" | "write" | "search" | "terminal" | "delegation" | "memory" | "schedule" | "compaction" | "mcp" | "other";
            /** @description 是否可与相邻只读调用连续折叠展示，非工具项可省略 */
            batchable?: boolean;
            /** @description 沙箱工作区文件类工具关联的规范化相对路径，非文件类工具可省略 */
            workspacePath?: string;
            /** @description 终端命令类工具（execute）的真实退出码，未知或非终端工具可省略 */
            exitCode?: number;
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
            /** @description message_closed 携带 true 时，撤回该 messageId 的未通过引用核验的候选答复，不进入消息历史。 */
            discarded?: boolean;
            /** @description message_delta 的回答增量或 thinking_delta 的思考增量；思考按任务累计最多65536个UTF-8字节，超出后停止记录，任务继续执行。 */
            text?: string;
            code?: string;
            sandbox?: components["schemas"]["AgentSandboxEvent"];
            message?: components["schemas"]["AgentConversationMessage"];
            deliveries?: components["schemas"]["AgentDeliveryItem"][];
            reference?: components["schemas"]["AgentWorkRefSummary"];
            /**
             * @description approval_mode_changed 事件携带的最新审批模式
             * @enum {string}
             */
            approvalMode?: "default" | "bypass";
            /**
             * @description reasoning_effort_changed 事件携带的最新思考强度覆盖；缺失或 null 表示已重置为跟随模型默认
             * @enum {string|null}
             */
            reasoningEffort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | null;
            /** @description 轻量 activity 事件携带的当前展示阶段（空串表示清空当前活动阶段），避免重复推送完整任务快照 */
            currentAction?: string;
            /** @description 会话压缩消息等事件附带的最新上下文窗口占用状态 */
            contextUsage?: components["schemas"]["AgentConversationContextUsage"];
            /** @description title_changed 事件携带的最新会话标题 */
            title?: string;
            /** @description memory_updated 事件携带的个人长期记忆变更回执 */
            memoryUpdate?: components["schemas"]["AgentMemoryUpdateEvent"];
        };
        AgentEvent: {
            /** @constant */
            schemaVersion: 2;
            eventId: string;
            conversationId: string;
            /** @description 关联任务标识；独立会话消息和计划变更事件允许为空 */
            taskId?: string | null;
            /** Format: int64 */
            sequence: number;
            /** Format: date-time */
            occurredAt: string;
            /** @enum {string} */
            kind: "message" | "delivery" | "task" | "message_delta" | "message_closed" | "schedule_changed" | "approval_mode_changed" | "reasoning_effort_changed" | "result" | "error" | "activity" | "approval" | "thinking_delta" | "sandbox_state" | "workspace_checkpointed" | "workspace_output" | "sandbox_command" | "memory_updated" | "title_changed";
            payload: components["schemas"]["AgentEventPayload"];
        };
        AgentCreateConversation: {
            /** Format: uuid */
            operationId: string;
            /** @description 可选用户确认的初始选择，与会话创建及操作回执原子提交 */
            initialModelSelection?: components["schemas"]["AgentModelSelection"];
            /**
             * @description 可选新建对话显式指定的初始审批模式，缺省继承账号默认设置
             * @enum {string}
             */
            initialApprovalMode?: "default" | "bypass";
            /**
             * @description 可选新建对话首条消息原子提交的初始会话思考强度覆盖，缺省或 null 表示跟随生效模型默认
             * @enum {string|null}
             */
            initialReasoningEffort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | null;
        };
        AgentRenameConversation: {
            /** @description 去除首尾空白后须为 1 到 80 个 Unicode 字符，手动标题优先于自动标题 */
            title: string;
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
        /** @description 请求提交文章草稿供用户审批。插入时须选择目标文章及其已保存修订。 */
        AgentDocumentDraftRequest: {
            /** @constant */
            kind: "create";
        } | {
            /** @constant */
            kind: "insert";
            /** Format: uuid */
            documentId: string;
            /** Format: int64 */
            baseRevision: number;
        };
        AgentPostMessageRequest: {
            /** Format: uuid */
            operationId: string;
            /** @description 用户消息正文；仅 action=resume 或 action=status_query 时可省略 */
            content?: string;
            /**
             * @default auto
             * @enum {string}
             */
            action: "auto" | "new_task" | "steer" | "resume" | "status_query";
            /**
             * Format: uuid
             * @description 显式 steer 或 resume 必填；status_query 可选
             */
            targetTaskId?: string;
            /**
             * Format: int64
             * @description 显式 steer 或 resume 必填，防并发修订冲突
             */
            expectedGoalRevision?: number;
            /** @description 对已完成产物或文档发起关联修改时指定的精确来源版本引用 */
            targetRef?: components["schemas"]["AgentWorkRef"];
            /**
             * @description 是否属于用户明确要求的质量返工（区分正常追加需求）
             * @default false
             */
            rework: boolean;
            /** @description 本轮显式选择的工作对象。产物按版本作为任务输入，文档和收集卡片按修订冻结。 */
            contextRefs?: components["schemas"]["AgentWorkRef"][];
            executionInputs?: components["schemas"]["AgentExecutionInputs"];
            /** @description 显式指定本次任务优先使用的技能 ID（builtin:<name> 或本人自定义技能 UUID），最多 5 项 */
            skillIds?: string[];
            /** @description 可选提交时确认的会话选择修订；过期时拒绝且不改变草稿 */
            expectedSelectionRevision?: number;
            /**
             * @description 可选前端发消息时看到的审批模式期望，与会话当前模式不一致时拒绝返回 409 OPERATION_CONFLICT
             * @enum {string}
             */
            expectedApprovalMode?: "default" | "bypass";
            documentDraft?: components["schemas"]["AgentDocumentDraftRequest"];
            workflow?: components["schemas"]["AgentDocumentWorkflowInput"];
            /**
             * Format: uuid
             * @description 可选待原地替换的最近一轮任务 UUID；须与 replaceTaskRevision 成对传入，仅允许 action 为 auto 或 new_task
             */
            replaceTaskId?: string | null;
            /**
             * Format: int64
             * @description 可选待替换旧任务的预期目标修订号（>= 1）；须与 replaceTaskId 成对传入
             */
            replaceTaskRevision?: number | null;
        };
        AgentMessageAccepted: {
            /** @enum {string} */
            resolution: "replied" | "task_created" | "task_steered" | "task_resumed" | "task_replaced";
            userMessage: components["schemas"]["AgentConversationMessage"];
            assistantMessage?: components["schemas"]["AgentConversationMessage"] | null;
            task?: components["schemas"]["AgentTask"] | null;
            /**
             * Format: uuid
             * @description 替换路径中被软标记替代的旧任务标识，普通消息路径为 null
             */
            supersededTaskId?: string | null;
            /** Format: int64 */
            sequence: number;
        };
        AgentMessageAcceptedResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentMessageAccepted"];
        };
        AgentWorkRefSummaryListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentWorkRefSummary"][];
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
            /** @description 外部网页、搜索结果或链接收集卡片的原始公开 URL，无外部链接时为 null。 */
            sourceUrl?: string | null;
            card?: components["schemas"]["AgentMaterialCard"] | null;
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
        AgentQueueAction: {
            /** Format: uuid */
            operationId: string;
            /** Format: int64 */
            goalRevision: number;
            /** @constant */
            action: "withdraw";
        } | {
            /** Format: uuid */
            operationId: string;
            /** Format: int64 */
            goalRevision: number;
            /** @constant */
            action: "apply";
            /** Format: uuid */
            targetTaskId: string;
            /** Format: int64 */
            targetGoalRevision: number;
        };
        AgentEditQueuedTask: {
            /** Format: uuid */
            operationId: string;
            /** Format: int64 */
            baseRevision: number;
            instruction: string;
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
            action: "document_edit" | "document_create" | "capture_note" | "mcp_action" | "mcp_access" | "user_input" | "system_action";
            targetId: string;
            operationId: string;
            /** Format: int64 */
            revision: number;
            resultHash: string;
            externalResult?: {
                text?: string[];
                resources?: {
                    uri?: string;
                    name?: string | null;
                    title?: string | null;
                }[];
                structuredContent?: unknown;
            } | null;
            segment?: {
                ordinal: number;
                label: string;
                next?: string | null;
            } | null;
            changedBlockIds: string[];
        };
        AgentProposal: {
            id: string;
            taskId: string;
            /** @enum {string} */
            kind: "document_edit" | "document_create" | "capture_note" | "mcp_action" | "mcp_access" | "user_input" | "system_action";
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
            /**
             * Format: uuid
             * @description 可选绑定的逐项交付标识，用于回执归属核实
             */
            deliveryId?: string | null;
            /** @description 是否在 Bypass 模式下由服务端自动批准执行 */
            autoApproved?: boolean;
            /**
             * Format: date-time
             * @description 提案最近状态更新时间
             */
            updatedAt?: string | null;
        };
        AgentMcpActionDetail: {
            connectionName: string;
            tool: string;
            risk: string;
            arguments: {
                [key: string]: unknown;
            };
        };
        AgentSystemActionChange: {
            label: string;
            before?: string | null;
            after?: string | null;
        };
        AgentSystemActionDetail: {
            /** @enum {string} */
            domain: "capture" | "document" | "blog" | "workspace";
            action: string;
            title: string;
            summary: string;
            /** @enum {string} */
            riskLevel: "low" | "medium" | "high";
            requiresExplicitApproval: boolean;
            targetRef?: components["schemas"]["AgentWorkRef"] | null;
            targetLabel?: string | null;
            changes: components["schemas"]["AgentSystemActionChange"][];
        };
        AgentProposalDetail: {
            mcpAccess?: components["schemas"]["AgentMcpAccess"] | null;
            mcpAction?: components["schemas"]["AgentMcpActionDetail"] | null;
            systemAction?: components["schemas"]["AgentSystemActionDetail"] | null;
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
            userInput: components["schemas"]["AgentUserInputDetail"] | null;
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
        AgentUserInputOption: {
            id: string;
            label: string;
            description: string | null;
            recommended: boolean;
        };
        AgentUserInputQuestion: {
            id: string;
            prompt: string;
            /** @enum {string} */
            selectionMode: "single" | "multiple";
            required: boolean;
            allowCustomInput: boolean;
            customInputPlaceholder: string | null;
            options: components["schemas"]["AgentUserInputOption"][];
        };
        AgentUserInputAnswer: {
            questionId: string;
            selectedOptionIds: string[];
            customText?: string | null;
        };
        AgentUserInputResponse: {
            skipped: boolean;
            answers: components["schemas"]["AgentUserInputAnswer"][];
            /** Format: date-time */
            respondedAt: string;
        };
        AgentUserInputDetail: {
            title: string;
            context: string | null;
            questions: components["schemas"]["AgentUserInputQuestion"][];
            response: components["schemas"]["AgentUserInputResponse"] | null;
        };
        AgentProposalRespondRequest: {
            /** Format: uuid */
            operationId: string;
            digest: string;
            skipped: boolean;
            answers: components["schemas"]["AgentUserInputAnswer"][];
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
            /** Format: uuid */
            sourceTaskId: string | null;
            scope: string | null;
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
        AgentEmbeddingIndexStatus: {
            /**
             * @description 当前语义检索后台向量索引状态
             * @enum {string}
             */
            state: "disabled" | "indexing" | "ready" | "provider_unavailable" | "error";
            /** @description 已按当前指纹向量化的个人记忆数 */
            indexedMemories: number;
            /** @description 当前有效个人记忆总数 */
            totalMemories: number;
            /** @description 已按当前指纹向量化的历史任务数 */
            indexedEpisodes: number;
            /** @description 纳入检索范围的历史任务总数 */
            totalEpisodes: number;
            /** @description 当前索引实际向量维度；尚未产出向量或未启用时为空 */
            activeDimensions?: number | null;
            /** @description 最近一次后台向量化失败的安全分类错误码（不含密钥或敏感上游回显）；无错误时为空 */
            lastErrorCode?: string | null;
        };
        AgentEmbeddingSettingsView: {
            /** @description 是否启用语义检索与后台向量化 */
            enabled: boolean;
            /**
             * Format: uuid
             * @description 引用的模型服务商标识；未绑定时为空
             */
            providerId?: string | null;
            /** @description 服务商展示名称；服务商不存在或已归档时为空 */
            providerName?: string | null;
            /**
             * @description 服务商协议风格；服务商不存在或已归档时为空
             * @enum {string|null}
             */
            providerApiStyle?: "responses" | "gemini" | null;
            /** @description 所引用服务商是否仍然存在、未归档且具备凭据 */
            providerAvailable: boolean;
            /** @description 向量模型 ID；未配置时为空 */
            modelName?: string | null;
            /** @description 可选请求输出维度（64..4000）；留空表示使用模型原生维度 */
            dimensions?: number | null;
            /**
             * Format: int64
             * @description 乐观锁修订号
             */
            revision: number;
            status: components["schemas"]["AgentEmbeddingIndexStatus"];
        };
        AgentEmbeddingSettingsMutation: {
            /** Format: uuid */
            operationId: string;
            /** Format: int64 */
            baseRevision: number;
            enabled: boolean;
            /**
             * Format: uuid
             * @description 引用的模型服务商标识；启用语义检索时必填
             */
            providerId?: string | null;
            /** @description 向量模型名称；启用语义检索时必填 */
            modelName?: string | null;
            /** @description 可选输出维度（64..4000，留空表示模型原生维度） */
            dimensions?: number | null;
        };
        AgentEmbeddingTestRequest: {
            /**
             * Format: uuid
             * @description 引用的模型服务商标识
             */
            providerId: string;
            /** @description 待测试的向量模型名称 */
            modelName: string;
            /** @description 可选输出维度（64..4000，留空表示模型原生维度） */
            dimensions?: number | null;
        };
        AgentEmbeddingTestResponse: {
            /** @description 是否连通并返回合法向量 */
            ok: boolean;
            /** @description 上游返回的实际向量维度；失败时为空 */
            dimensions?: number | null;
            /**
             * Format: int64
             * @description 请求耗时（毫秒）
             */
            latencyMs: number;
            /** @description 失败时的安全分类错误码（不含密钥或敏感上游回显）；成功时为空 */
            errorCode?: string | null;
        };
        AgentEmbeddingSettingsResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentEmbeddingSettingsView"];
        };
        AgentEmbeddingTestApiResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentEmbeddingTestResponse"];
        };
        AgentMcpAccessDecision: {
            /** Format: uuid */
            operationId: string;
            digest: string;
            /** Format: uuid */
            connectionId: string;
            resource: string;
        };
        AgentMcpAccess: {
            service: string;
            reason: string;
            suggestedResource?: string | null;
        };
        AgentMcpOption: {
            profile: string;
            endpoint?: string | null;
            oauthAvailable: boolean;
            oauthUnavailableReason?: string | null;
        };
        AgentMcpOAuth: {
            /** Format: uri */
            authorizationUrl: string;
            /** Format: date-time */
            expiresAt: string;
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
            /** @enum {string} */
            authMode: "none" | "bearer" | "oauth";
            /** @enum {string} */
            authorizationStatus: "not_required" | "pending" | "authorized" | "expired" | "required";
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
            resource: string;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            revokedAt?: string | null;
        };
        AgentMcpCreate: {
            /** Format: uuid */
            operationId: string;
            name: string;
            profile: string;
            /** Format: uri */
            endpoint?: string;
            /** @enum {string} */
            authMode: "none" | "bearer" | "oauth";
            credential?: string;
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
        AgentMcpOAuthResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentMcpOAuth"];
        };
        AgentMcpGrantListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentMcpGrant"][];
        };
        AgentMcpOptionsResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentMcpOption"][];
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
            files: components["schemas"]["AgentSkillFileSummary"][];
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
            enabled?: boolean;
            fileUpserts?: components["schemas"]["AgentSkillFileInput"][];
            fileDeletes?: string[];
        };
        ToggleAgentSkillRequest: {
            enabled: boolean;
        };
        InspectAgentSkillUrlRequest: {
            url: string;
        };
        ImportAgentSkillUrlRequest: {
            url: string;
            skillPath?: string;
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
        AgentSkillFileResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentSkillFile"];
        };
        AgentSkillListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["AgentSkillSummary"][];
        };
        /**
         * @description 分享有效期更新策略：keep 保持原有过期时刻、never 设为永久有效、until 设为指定未来时刻
         * @enum {string}
         */
        ShareExpirationPolicy: "keep" | "never" | "until";
        UpsertDocumentShareRequest: {
            enabled: boolean;
            expirationPolicy?: components["schemas"]["ShareExpirationPolicy"];
            /** Format: date-time */
            expiresAt?: string;
            /** Format: int64 */
            baseRevision?: number;
        };
        RotateDocumentShareRequest: {
            /** Format: int64 */
            baseRevision: number;
        };
        DocumentShareView: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            documentId: string;
            token: string;
            url: string;
            enabled: boolean;
            expired: boolean;
            /** Format: date-time */
            expiresAt: string | null;
            /** Format: int64 */
            revision: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        DocumentShareItem: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            documentId: string;
            documentTitle: string;
            documentActive: boolean;
            token: string;
            url: string;
            enabled: boolean;
            expired: boolean;
            /** Format: date-time */
            expiresAt: string | null;
            /** Format: int64 */
            revision: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        DocumentShareViewResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["DocumentShareView"];
        };
        NullableDocumentShareViewResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["DocumentShareView"] | null;
        };
        DocumentShareItemListResponse: {
            /** @constant */
            code: "success";
            /** @constant */
            desc: "成功";
            data: components["schemas"]["DocumentShareItem"][];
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
    parameters: {
        /** @description 用于划分自然日的 IANA 时区，例如 Asia/Shanghai 或 UTC */
        ActivityTimeZone: string;
    };
    requestBodies: never;
    headers: {
        /** @description 敏感业务响应禁止缓存 */
        NoStore: "no-store";
        /** @description 已认证请求触发 30 天滑动续期时返回的新过期时间（ISO-8601 UTC） */
        SessionExpiresAt: string;
    };
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getWorkspaceActivity: {
        parameters: {
            query: {
                range: "7d" | "30d" | "all";
                /** @description 用于划分自然日的 IANA 时区，例如 Asia/Shanghai 或 UTC */
                timeZone: components["parameters"]["ActivityTimeZone"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 区间汇总与按日期升序排列的活动日 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkspaceActivitySummaryResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            default: components["responses"]["Failure"];
        };
    };
    getWorkspaceActivityDay: {
        parameters: {
            query: {
                date: string;
                /** @description 用于划分自然日的 IANA 时区，例如 Asia/Shanghai 或 UTC */
                timeZone: components["parameters"]["ActivityTimeZone"];
                page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 按最近活动排序，每个对象只出现一次，每页 50 项 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkspaceActivityDayResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            default: components["responses"]["Failure"];
        };
    };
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
                    "X-Session-Expires-At": components["headers"]["SessionExpiresAt"];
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
                view?: "all" | "recent" | "pinned" | "archived" | "trashed" | "random";
                kind?: "note" | "link" | "quote" | "image";
                tag?: string;
                q?: string;
                cursor?: string;
                limit?: number;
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
                    "application/json": components["schemas"]["CaptureListResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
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
            /** @description 创建成功或幂等重放，返回卡片摘要与详情 */
            201: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    /** @description 本次创建卡片地址；幂等重放保持相同地址 */
                    Location?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureCreateResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description operation_conflict；同 clientOperationId 重放不同请求内容 */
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
    getCaptureStats: {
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
                    "application/json": components["schemas"]["CaptureStatsResponse"];
                };
            };
            401: components["responses"]["Unauthenticated"];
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
                    "application/json": components["schemas"]["CaptureDetailResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    deleteCapturePermanently: {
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
            /** @description 删除成功，data显式为null */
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
    patchCapture: {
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
                "application/json": components["schemas"]["CapturePatchRequest"];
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
                    "application/json": components["schemas"]["CaptureDetailResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description revision_conflict；提供 baseRevision 且与服务端不一致时返回冲突 */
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
    addCaptureTag: {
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
                "application/json": components["schemas"]["CaptureTagAddRequest"];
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
                    "application/json": components["schemas"]["CaptureDetailResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    removeCaptureTag: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                name: string;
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
                    "application/json": components["schemas"]["CaptureDetailResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    addCaptureEntry: {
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
                "application/json": components["schemas"]["CaptureEntryRequest"];
            };
        };
        responses: {
            /** @description 创建追记成功，统一响应 */
            201: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureDetailResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    deleteCaptureEntry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                entryId: string;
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
                    "application/json": components["schemas"]["CaptureDetailResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            default: components["responses"]["Failure"];
        };
    };
    updateCaptureEntry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                entryId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CaptureEntryRequest"];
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
                    "application/json": components["schemas"]["CaptureDetailResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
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
        requestBody?: never;
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureDetailResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description revision_conflict */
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
        requestBody?: never;
        responses: {
            /** @description 成功，统一响应 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureDetailResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description revision_conflict */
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
    refreshCaptureSnapshot: {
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
            /** @description 已切换为 pending 并唤醒后台工作线程，返回最新详情 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureDetailResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description operation_conflict；已有未过期抓取租约 */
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
    reEnrichCapture: {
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
            /** @description 已切换为 pending 并唤醒后台 AI 理解线程，返回最新详情 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CaptureDetailResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description operation_conflict；已有未过期 AI 理解租约 */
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
    promoteCaptureToDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["CapturePromoteRequest"];
            };
        };
        responses: {
            /** @description 已创建正式知识库页面 */
            201: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    /** @description 新建知识库页面接口路径 */
                    Location?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CapturePromoteResponse"];
                };
            };
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description operation_conflict 或 revision_conflict */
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
            /** @description 含 HTML 作品的正文投影超过 8 MiB */
            413: {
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
    publishingSuggestMetadata: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishingMetadataSuggestionInput"];
            };
        };
        responses: {
            /** @description 待用户检查的发布资料 */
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
                        data: components["schemas"]["PublishingMetadataSuggestion"];
                    };
                };
            };
            /** @description 标题或正文格式非法、正文为空白或超过长度限制 */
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
            /** @description 模型请求队列已满 */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 模型请求失败、超时或输出不符合发布资料格式 */
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishingError"];
                };
            };
            /** @description 账号默认模型未配置或配置不可用 */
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
            /** @description 含 HTML 作品的正文投影超过 8 MiB */
            413: {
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
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["RevisionConflict"];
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
            400: components["responses"]["InvalidInput"];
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
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["RevisionConflict"];
            413: components["responses"]["PayloadTooLarge"];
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
            400: components["responses"]["InvalidInput"];
            401: components["responses"]["Unauthenticated"];
            404: components["responses"]["NotFound"];
            /** @description revision_conflict、operation_conflict 或 preview_mismatch */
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
    getAgentApprovalSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 当前默认审批模式设置 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentApprovalSettingsResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    updateAgentApprovalSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentApprovalSettingsMutation"];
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
                    "application/json": components["schemas"]["AgentApprovalSettingsResponse"];
                };
            };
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
                provider: "tavily" | "e2b" | "outbound_proxy";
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
                provider: "tavily" | "e2b" | "outbound_proxy";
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
    listAgentModelProviders: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 可管理的模型服务商 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentModelProviderCatalogResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    createAgentModelProvider: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentModelProviderMutation"];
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
                    "application/json": components["schemas"]["AgentModelProviderResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    updateAgentModelProvider: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                providerId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentModelProviderMutation"];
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
                    "application/json": components["schemas"]["AgentModelProviderResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    archiveAgentModelProvider: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                providerId: string;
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
                    "application/json": components["schemas"]["AgentModelProviderResponse"];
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
    renameAgentConversation: {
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
                "application/json": components["schemas"]["AgentRenameConversation"];
            };
        };
        responses: {
            /** @description 更新后的会话 */
            200: {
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
    updateAgentConversationApprovalMode: {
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
                "application/json": components["schemas"]["AgentUpdateApprovalModeRequest"];
            };
        };
        responses: {
            /** @description 更新后的会话 */
            200: {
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
    updateAgentConversationReasoningEffort: {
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
                "application/json": components["schemas"]["AgentUpdateReasoningEffortRequest"];
            };
        };
        responses: {
            /** @description 更新后的会话 */
            200: {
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
    compactAgentConversation: {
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
                "application/json": components["schemas"]["AgentConversationCompactionRequest"];
            };
        };
        responses: {
            /** @description 本次压缩生成的交接摘要与对应系统边界消息。同一 operationId 重复提交返回同一结果。 */
            201: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentConversationCompactionResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    forkAgentConversation: {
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
                "application/json": components["schemas"]["AgentConversationForkRequest"];
            };
        };
        responses: {
            /** @description 新建的独立对话。同一操作重复提交返回同一对话。 */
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
    listAccountAgentSchedules: {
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
            /** @description 分页查看本人全部会话中的定时任务 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentAccountSchedulePageResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    listAgentScheduleRuns: {
        parameters: {
            query?: {
                page?: number;
                pageSize?: number;
                scheduleId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 分页查看定时任务实际投递的运行及结果 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentScheduleRunPageResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    listAgentSchedules: {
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
            /** @description 列出本人会话的定时任务及下次触发时间 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentScheduleListResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    changeAgentSchedule: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                scheduleId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentScheduleChange"];
            };
        };
        responses: {
            /** @description 修改本人会话中的定时任务 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentScheduleResponse"];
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
    postAgentConversationMessage: {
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
                "application/json": components["schemas"]["AgentPostMessageRequest"];
            };
        };
        responses: {
            /** @description 受理成功（返回分派结果、用户消息、可选即时状态答复及关联任务快照） */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentMessageAcceptedResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    listAgentConversationReferences: {
        parameters: {
            query?: {
                /** @description 可选标题或对象键模糊关键词 */
                q?: string;
                /** @description 可选引用对象类型过滤 */
                type?: "material" | "document" | "capture" | "output" | "proposal" | "task";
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
            /** @description 匹配的工作对象引用摘要列表（按最近触达倒序） */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentWorkRefSummaryListResponse"];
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
    getAgentDelegatedTaskDetail: {
        parameters: {
            query?: {
                /** @description 仅返回 stepNo 大于该值的增量轨迹步骤，默认 0 返回全部步骤 */
                afterStep?: number;
            };
            header?: never;
            path: {
                id: string;
                childId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 本人子任务的按需详情与轨迹 */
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
                        data: components["schemas"]["AgentDelegatedTaskDetail"];
                    };
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    cancelAgentDelegatedTask: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                childId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 幂等返回停止后或已处于终态的子任务摘要 */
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
                        data: components["schemas"]["AgentDelegatedTask"];
                    };
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    actOnQueuedAgentTask: {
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
                "application/json": components["schemas"]["AgentQueueAction"];
            };
        };
        responses: {
            /** @description 已处理的源任务 */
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
                "application/json": components["schemas"]["AgentEditQueuedTask"];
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
    authorizeAgentMcpAccess: {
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
                "application/json": components["schemas"]["AgentMcpAccessDecision"];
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
    agentRespondProposal: {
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
                "application/json": components["schemas"]["AgentProposalRespondRequest"];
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
    getAgentEmbeddingSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 当前语义检索配置与索引状态（不返回任何密钥） */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentEmbeddingSettingsResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    updateAgentEmbeddingSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentEmbeddingSettingsMutation"];
            };
        };
        responses: {
            /** @description 已保存的新版本配置或同操作标识精确重放回执 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentEmbeddingSettingsResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    testAgentEmbeddingSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AgentEmbeddingTestRequest"];
            };
        };
        responses: {
            /** @description 连通性测试结果与安全错误分类码 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentEmbeddingTestApiResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    completeAgentMcpOAuth: {
        parameters: {
            query: {
                state: string;
                code?: string;
                iss?: string;
                error?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已完成授权，可返回原任务 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/html": string;
                };
            };
            /** @description 授权未完成 */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/html": string;
                };
            };
        };
    };
    listAgentMcpOptions: {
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
                    "application/json": components["schemas"]["AgentMcpOptionsResponse"];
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
    startAgentMcpOAuth: {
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
                    "application/json": components["schemas"]["AgentMcpOAuthResponse"];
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
    getAgentSkillFile: {
        parameters: {
            query: {
                path: string;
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
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AgentSkillFileResponse"];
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
    listDocumentShares: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 查询成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentShareItemListResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    getDocumentShare: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                documentId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 查询成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NullableDocumentShareViewResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    upsertDocumentShare: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                documentId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpsertDocumentShareRequest"];
            };
        };
        responses: {
            /** @description 保存成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentShareViewResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    deleteDocumentShare: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                documentId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 删除成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EmptyResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
    rotateDocumentShare: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                documentId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RotateDocumentShareRequest"];
            };
        };
        responses: {
            /** @description 轮换成功 */
            200: {
                headers: {
                    "Cache-Control": components["headers"]["NoStore"];
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentShareViewResponse"];
                };
            };
            default: components["responses"]["Failure"];
        };
    };
}
