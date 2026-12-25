-- Sentences the user marked during the meeting.
ALTER TABLE messages ADD COLUMN important BOOLEAN NOT NULL DEFAULT FALSE;
