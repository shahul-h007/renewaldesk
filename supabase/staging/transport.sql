-- Install in the isolated staging project only. Managed grants on net can remain
-- even after a revoke. Treat this queue as readable by other database roles.
create extension if not exists pg_net with schema extensions;
revoke all privileges on schema net from public, anon, authenticated;
revoke all privileges on all tables in schema net from public, anon, authenticated;
revoke all privileges on all sequences in schema net from public, anon, authenticated;
revoke execute on all functions in schema net from public, anon, authenticated;
