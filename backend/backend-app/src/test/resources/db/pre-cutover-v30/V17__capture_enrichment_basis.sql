ALTER TABLE public.capture_enrichments
    ADD COLUMN basis varchar(24) CHECK (basis IN ('page_text', 'page_description', 'user_content', 'image', 'web_lookup'));

COMMENT ON COLUMN public.capture_enrichments.basis IS '本次成功生成摘要所依据的材料，未知时为空';
