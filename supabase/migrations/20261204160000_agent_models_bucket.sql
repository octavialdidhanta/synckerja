-- Person-matte models (SAM 2 + RVM) for "teks di belakang orang", downloaded by every Synckerja Agent.
-- Private: only agent-api (service role) reads and writes; laptops get signed URLs.
-- Files are stored as parts of at most 16 MB (agent-api MODEL_PART_BYTES), so 50 MB per object is enough.
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('agent-models', 'agent-models', false, 52428800)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit;
