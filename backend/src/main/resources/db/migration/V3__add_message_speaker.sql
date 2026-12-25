-- 'me' or 'others'; NULL when only the microphone was recorded, so the speaker is unknown.
ALTER TABLE messages ADD COLUMN speaker VARCHAR(8);
