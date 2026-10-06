CREATE TABLE "user_preferences" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"theme" text DEFAULT 'system' NOT NULL,
	"reading_font" text DEFAULT 'sans' NOT NULL,
	"reading_width" text DEFAULT 'standard' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_preferences_theme_check" CHECK ("user_preferences"."theme" IN ('system', 'light', 'dark')),
	CONSTRAINT "user_preferences_font_check" CHECK ("user_preferences"."reading_font" IN ('sans', 'serif')),
	CONSTRAINT "user_preferences_width_check" CHECK ("user_preferences"."reading_width" IN ('standard', 'wide'))
);
--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;