-- Requires pg_trgm for the GIN trigram indexes.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "project_role" AS ENUM ('owner', 'requirements_engineer', 'qa_engineer', 'reviewer');

-- CreateEnum
CREATE TYPE "project_status" AS ENUM ('active', 'archived');

-- CreateEnum
CREATE TYPE "requirement_status" AS ENUM ('draft', 'active', 'archived');

-- CreateEnum
CREATE TYPE "test_case_lifecycle" AS ENUM ('active', 'archived');

-- CreateEnum
CREATE TYPE "test_case_version_status" AS ENUM ('draft', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "test_case_source" AS ENUM ('manual', 'ai');

-- CreateEnum
CREATE TYPE "review_decision" AS ENUM ('approved', 'rejected');

-- CreateEnum
CREATE TYPE "impact_flag_status" AS ENUM ('open', 'resolved');

-- CreateEnum
CREATE TYPE "impact_flag_decision" AS ENUM ('still_valid', 'needs_update', 'obsolete');

-- CreateEnum
CREATE TYPE "ai_job_type" AS ENUM ('analysis', 'generation');

-- CreateEnum
CREATE TYPE "ai_job_status" AS ENUM ('queued', 'processing', 'completed', 'failed');

-- CreateEnum
CREATE TYPE "audit_entity_type" AS ENUM ('project', 'membership', 'requirement', 'requirement_version', 'test_case', 'test_case_version', 'test_link', 'review', 'impact_flag', 'ai_job');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "project_status" NOT NULL DEFAULT 'active',
    "created_by_id" UUID NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership" (
    "project_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "roles" "project_role"[],
    "added_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "membership_pkey" PRIMARY KEY ("project_id","user_id")
);

-- CreateTable
CREATE TABLE "requirement" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "title_key" TEXT NOT NULL,
    "status" "requirement_status" NOT NULL DEFAULT 'draft',
    "status_before_archive" "requirement_status",
    "current_version_number" INTEGER NOT NULL DEFAULT 1,
    "next_criterion_number" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "requirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "requirement_version" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "requirement_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "statement" TEXT NOT NULL,
    "change_note" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requirement_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acceptance_criterion" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "requirement_version_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "acceptance_criterion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "test_case" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "lifecycle" "test_case_lifecycle" NOT NULL DEFAULT 'active',
    "current_version_number" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "current_status" "test_case_version_status" NOT NULL DEFAULT 'draft',
    "created_by_id" UUID NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "test_case_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "test_case_version" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "test_case_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "preconditions" TEXT,
    "steps" JSONB NOT NULL,
    "expected_result" TEXT NOT NULL,
    "status" "test_case_version_status" NOT NULL DEFAULT 'draft',
    "source" "test_case_source" NOT NULL DEFAULT 'manual',
    "created_by_id" UUID NOT NULL,
    "ai_job_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "test_case_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "test_link" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "test_case_version_id" UUID NOT NULL,
    "requirement_id" UUID NOT NULL,
    "criterion_code" TEXT,
    "linked_at_requirement_version" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "test_link_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "test_case_version_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "decision" "review_decision" NOT NULL,
    "feedback" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "impact_flag" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "test_case_id" UUID NOT NULL,
    "test_case_version_id" UUID NOT NULL,
    "requirement_id" UUID NOT NULL,
    "from_requirement_version" INTEGER NOT NULL,
    "to_requirement_version" INTEGER NOT NULL,
    "changed_criteria" JSONB NOT NULL DEFAULT '[]',
    "status" "impact_flag_status" NOT NULL DEFAULT 'open',
    "open_marker" BOOLEAN DEFAULT true,
    "decision" "impact_flag_decision",
    "note" TEXT,
    "resolved_by_id" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "impact_flag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_job" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "requirement_id" UUID NOT NULL,
    "target_requirement_version_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "type" "ai_job_type" NOT NULL,
    "status" "ai_job_status" NOT NULL DEFAULT 'queued',
    "requested_count" SMALLINT,
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "max_attempts" SMALLINT NOT NULL DEFAULT 3,
    "error_code" TEXT,
    "error_message" TEXT,
    "result" JSONB,
    "provider" TEXT,
    "model" TEXT,
    "active_marker" BOOLEAN DEFAULT true,
    "queued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ai_job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_event" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "actor_id" UUID,
    "entity_type" "audit_entity_type" NOT NULL,
    "entity_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "membership_user_id_idx" ON "membership"("user_id");

-- CreateIndex
CREATE INDEX "requirement_project_id_status_updated_at_id_idx" ON "requirement"("project_id", "status", "updated_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "requirement_project_id_updated_at_id_idx" ON "requirement"("project_id", "updated_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "requirement_title_key_idx" ON "requirement" USING GIN ("title_key" gin_trgm_ops);

-- CreateIndex
CREATE UNIQUE INDEX "requirement_project_id_id_key" ON "requirement"("project_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "requirement_project_id_title_key_key" ON "requirement"("project_id", "title_key");

-- CreateIndex
CREATE UNIQUE INDEX "requirement_version_requirement_id_version_number_key" ON "requirement_version"("requirement_id", "version_number");

-- CreateIndex
CREATE UNIQUE INDEX "requirement_version_requirement_id_id_key" ON "requirement_version"("requirement_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "acceptance_criterion_requirement_version_id_code_key" ON "acceptance_criterion"("requirement_version_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "acceptance_criterion_requirement_version_id_number_key" ON "acceptance_criterion"("requirement_version_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "acceptance_criterion_requirement_version_id_position_key" ON "acceptance_criterion"("requirement_version_id", "position");

-- CreateIndex
CREATE INDEX "test_case_project_id_lifecycle_current_status_updated_at_id_idx" ON "test_case"("project_id", "lifecycle", "current_status", "updated_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "test_case_title_idx" ON "test_case" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE UNIQUE INDEX "test_case_project_id_id_key" ON "test_case"("project_id", "id");

-- CreateIndex
CREATE INDEX "test_case_version_project_id_status_idx" ON "test_case_version"("project_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "test_case_version_test_case_id_version_number_key" ON "test_case_version"("test_case_id", "version_number");

-- CreateIndex
CREATE UNIQUE INDEX "test_case_version_project_id_id_key" ON "test_case_version"("project_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "test_case_version_test_case_id_id_key" ON "test_case_version"("test_case_id", "id");

-- CreateIndex
CREATE INDEX "test_link_requirement_id_criterion_code_idx" ON "test_link"("requirement_id", "criterion_code");

-- CreateIndex
CREATE INDEX "test_link_test_case_version_id_idx" ON "test_link"("test_case_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "review_test_case_version_id_key" ON "review"("test_case_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "review_project_id_test_case_version_id_key" ON "review"("project_id", "test_case_version_id");

-- CreateIndex
CREATE INDEX "impact_flag_project_id_status_created_at_id_idx" ON "impact_flag"("project_id", "status", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "impact_flag_requirement_id_status_idx" ON "impact_flag"("requirement_id", "status");

-- CreateIndex
CREATE INDEX "impact_flag_test_case_id_status_idx" ON "impact_flag"("test_case_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "impact_flag_test_case_version_id_requirement_id_open_marker_key" ON "impact_flag"("test_case_version_id", "requirement_id", "open_marker");

-- CreateIndex
CREATE INDEX "ai_job_project_id_status_type_queued_at_id_idx" ON "ai_job"("project_id", "status", "type", "queued_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "ai_job_status_queued_at_idx" ON "ai_job"("status", "queued_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_job_project_id_id_key" ON "ai_job"("project_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ai_job_target_requirement_version_id_type_active_marker_key" ON "ai_job"("target_requirement_version_id", "type", "active_marker");

-- CreateIndex
CREATE INDEX "audit_event_project_id_created_at_id_idx" ON "audit_event"("project_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "audit_event_project_id_entity_type_entity_id_created_at_idx" ON "audit_event"("project_id", "entity_type", "entity_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "project" ADD CONSTRAINT "project_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_added_by_id_fkey" FOREIGN KEY ("added_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "requirement" ADD CONSTRAINT "requirement_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "requirement" ADD CONSTRAINT "requirement_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "requirement_version" ADD CONSTRAINT "requirement_version_project_id_requirement_id_fkey" FOREIGN KEY ("project_id", "requirement_id") REFERENCES "requirement"("project_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "requirement_version" ADD CONSTRAINT "requirement_version_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "acceptance_criterion" ADD CONSTRAINT "acceptance_criterion_requirement_version_id_fkey" FOREIGN KEY ("requirement_version_id") REFERENCES "requirement_version"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_case" ADD CONSTRAINT "test_case_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_case" ADD CONSTRAINT "test_case_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_case_version" ADD CONSTRAINT "test_case_version_project_id_test_case_id_fkey" FOREIGN KEY ("project_id", "test_case_id") REFERENCES "test_case"("project_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_case_version" ADD CONSTRAINT "test_case_version_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_case_version" ADD CONSTRAINT "test_case_version_project_id_ai_job_id_fkey" FOREIGN KEY ("project_id", "ai_job_id") REFERENCES "ai_job"("project_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_link" ADD CONSTRAINT "test_link_project_id_test_case_version_id_fkey" FOREIGN KEY ("project_id", "test_case_version_id") REFERENCES "test_case_version"("project_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_link" ADD CONSTRAINT "test_link_project_id_requirement_id_fkey" FOREIGN KEY ("project_id", "requirement_id") REFERENCES "requirement"("project_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "test_link" ADD CONSTRAINT "test_link_requirement_id_linked_at_requirement_version_fkey" FOREIGN KEY ("requirement_id", "linked_at_requirement_version") REFERENCES "requirement_version"("requirement_id", "version_number") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "review" ADD CONSTRAINT "review_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "review" ADD CONSTRAINT "review_project_id_test_case_version_id_fkey" FOREIGN KEY ("project_id", "test_case_version_id") REFERENCES "test_case_version"("project_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "review" ADD CONSTRAINT "review_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "impact_flag" ADD CONSTRAINT "impact_flag_test_case_id_fkey" FOREIGN KEY ("test_case_id") REFERENCES "test_case"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "impact_flag" ADD CONSTRAINT "impact_flag_project_id_test_case_version_id_fkey" FOREIGN KEY ("project_id", "test_case_version_id") REFERENCES "test_case_version"("project_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "impact_flag" ADD CONSTRAINT "impact_flag_test_case_id_test_case_version_id_fkey" FOREIGN KEY ("test_case_id", "test_case_version_id") REFERENCES "test_case_version"("test_case_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "impact_flag" ADD CONSTRAINT "impact_flag_project_id_requirement_id_fkey" FOREIGN KEY ("project_id", "requirement_id") REFERENCES "requirement"("project_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "impact_flag" ADD CONSTRAINT "impact_flag_requirement_id_from_requirement_version_fkey" FOREIGN KEY ("requirement_id", "from_requirement_version") REFERENCES "requirement_version"("requirement_id", "version_number") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "impact_flag" ADD CONSTRAINT "impact_flag_requirement_id_to_requirement_version_fkey" FOREIGN KEY ("requirement_id", "to_requirement_version") REFERENCES "requirement_version"("requirement_id", "version_number") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "impact_flag" ADD CONSTRAINT "impact_flag_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_job" ADD CONSTRAINT "ai_job_project_id_requirement_id_fkey" FOREIGN KEY ("project_id", "requirement_id") REFERENCES "requirement"("project_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_job" ADD CONSTRAINT "ai_job_requirement_id_target_requirement_version_id_fkey" FOREIGN KEY ("requirement_id", "target_requirement_version_id") REFERENCES "requirement_version"("requirement_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ai_job" ADD CONSTRAINT "ai_job_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

