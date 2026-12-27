-- Run once against hal's shared postgresql, after putting the real password in.
-- Umami creates its own tables when it first starts.
CREATE ROLE umami LOGIN PASSWORD '<UMAMI_PG_PASSWORD>';
CREATE DATABASE umami OWNER umami;
