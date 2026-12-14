-- This must fail with SQLSTATE 40001 after the first transaction commits.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000099"}',true);
SELECT public.save_warehouse_rack(9,NULL,'M','Rack M',2,2,1900,150,180,270,0,true);
COMMIT;
