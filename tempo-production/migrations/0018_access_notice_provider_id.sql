-- Correlate an accepted notice with the provider; do not infer delivery.
ALTER TABLE access_requests ADD COLUMN notice_provider_id TEXT;
ALTER TABLE access_request_revocations ADD COLUMN notice_provider_id TEXT;
