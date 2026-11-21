-- 增量迁移 V13：Agent 工具服务配置新增出站代理（outbound_proxy）提供方与 endpoint_url 字段。
-- 绝不修改 V1__initial_schema.sql 及已应用迁移 V2–V12。

ALTER TABLE public.agent_tool_service_settings
    DROP CONSTRAINT agent_tool_service_settings_provider_check,
    ADD CONSTRAINT agent_tool_service_settings_provider_check
        CHECK (((provider)::text = ANY ((ARRAY['tavily'::character varying, 'e2b'::character varying, 'outbound_proxy'::character varying])::text[])));

ALTER TABLE public.agent_tool_service_versions
    ADD COLUMN endpoint_url text,
    DROP CONSTRAINT agent_tool_service_versions_provider_check,
    ADD CONSTRAINT agent_tool_service_versions_provider_check
        CHECK (((provider)::text = ANY ((ARRAY['tavily'::character varying, 'e2b'::character varying, 'outbound_proxy'::character varying])::text[]))),
    ADD CONSTRAINT agent_tool_service_versions_endpoint_url_provider_check
        CHECK (((endpoint_url IS NULL) OR ((provider)::text = 'outbound_proxy'::text))),
    ADD CONSTRAINT agent_tool_service_versions_outbound_proxy_endpoint_check
        CHECK ((((provider)::text <> 'outbound_proxy'::text) OR (NOT enabled) OR (endpoint_url IS NOT NULL))),
    ADD CONSTRAINT agent_tool_service_versions_outbound_proxy_fields_check
        CHECK ((((provider)::text <> 'outbound_proxy'::text) OR ((template_id IS NULL) AND (NOT allow_internet))));
