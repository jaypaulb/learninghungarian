-- Run once against hal's shared postgresql, after putting the real password in
-- (docs/runbooks/hal-deploy.md, section 2). Never commit it with the password.
-- The app creates its own tables when it starts.
CREATE ROLE nyolc LOGIN PASSWORD '<NYOLC_PG_PASSWORD>';
CREATE DATABASE nyolc OWNER nyolc;
