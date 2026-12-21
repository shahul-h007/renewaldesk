-- pg_net is a shared database queue. Reject any attempt to enqueue a service key.
alter table rd_ops.staging_monitor add constraint staging_public_gateway_only
check (case when gateway is null then not enabled
            when gateway !~ '^eyJ[A-Za-z0-9_-]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+$' then false
            else coalesce(convert_from(decode(rpad(
                translate(split_part(gateway,'.',2),'-_', '+/'),
                (length(split_part(gateway,'.',2))+3)/4*4,'='),'base64'),'utf8')::jsonb
              @> '{"role":"anon","ref":"stagefixture00000000"}'::jsonb,false)
       end);
