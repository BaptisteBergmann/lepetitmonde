-- Sent to a member when an admin approves photos or videos they sent for review (one push per
-- approve action, none on reject).
ALTER TYPE "public"."notification_type" ADD VALUE 'photo_submission_approved';
