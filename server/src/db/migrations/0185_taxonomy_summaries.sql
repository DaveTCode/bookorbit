CREATE TABLE "taxonomy_genre_summaries" (
	"library_id" integer NOT NULL,
	"entity_id" integer NOT NULL,
	"sort_name" text NOT NULL,
	"book_count" integer NOT NULL,
	"last_added_at" timestamp with time zone,
	CONSTRAINT "taxonomy_genre_summaries_library_id_entity_id_pk" PRIMARY KEY("library_id","entity_id")
);
--> statement-breakpoint
CREATE TABLE "taxonomy_library_totals" (
	"library_id" integer NOT NULL,
	"kind" text NOT NULL,
	"bucket" smallint NOT NULL,
	"name_count" integer NOT NULL,
	CONSTRAINT "taxonomy_library_totals_library_id_kind_bucket_pk" PRIMARY KEY("library_id","kind","bucket")
);
--> statement-breakpoint
CREATE TABLE "taxonomy_summary_state" (
	"version" smallint PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "taxonomy_tag_summaries" (
	"library_id" integer NOT NULL,
	"entity_id" integer NOT NULL,
	"sort_name" text NOT NULL,
	"book_count" integer NOT NULL,
	"last_added_at" timestamp with time zone,
	CONSTRAINT "taxonomy_tag_summaries_library_id_entity_id_pk" PRIMARY KEY("library_id","entity_id")
);
--> statement-breakpoint
ALTER TABLE "taxonomy_genre_summaries" ADD CONSTRAINT "taxonomy_genre_summaries_library_id_libraries_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."libraries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taxonomy_genre_summaries" ADD CONSTRAINT "taxonomy_genre_summaries_entity_id_genres_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."genres"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taxonomy_library_totals" ADD CONSTRAINT "taxonomy_library_totals_library_id_libraries_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."libraries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taxonomy_tag_summaries" ADD CONSTRAINT "taxonomy_tag_summaries_library_id_libraries_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."libraries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taxonomy_tag_summaries" ADD CONSTRAINT "taxonomy_tag_summaries_entity_id_tags_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "taxonomy_genre_summaries_entity_idx" ON "taxonomy_genre_summaries" USING btree ("entity_id");--> statement-breakpoint
CREATE INDEX "taxonomy_genre_summaries_popular_idx" ON "taxonomy_genre_summaries" USING btree ("library_id","book_count" DESC NULLS LAST,"sort_name","entity_id");--> statement-breakpoint
CREATE INDEX "taxonomy_genre_summaries_name_idx" ON "taxonomy_genre_summaries" USING btree ("library_id","sort_name","entity_id");--> statement-breakpoint
CREATE INDEX "taxonomy_genre_summaries_newest_idx" ON "taxonomy_genre_summaries" USING btree ("library_id","last_added_at" DESC NULLS LAST,"sort_name","entity_id");--> statement-breakpoint
CREATE INDEX "taxonomy_tag_summaries_entity_idx" ON "taxonomy_tag_summaries" USING btree ("entity_id");--> statement-breakpoint
CREATE INDEX "taxonomy_tag_summaries_popular_idx" ON "taxonomy_tag_summaries" USING btree ("library_id","book_count" DESC NULLS LAST,"sort_name","entity_id");--> statement-breakpoint
CREATE INDEX "taxonomy_tag_summaries_name_idx" ON "taxonomy_tag_summaries" USING btree ("library_id","sort_name","entity_id");--> statement-breakpoint
CREATE INDEX "taxonomy_tag_summaries_newest_idx" ON "taxonomy_tag_summaries" USING btree ("library_id","last_added_at" DESC NULLS LAST,"sort_name","entity_id");