-- Run concurrently with warehouse-layout-race-second.sql after the assertions.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000099"}',true);
SELECT public.save_warehouse_rack(9,NULL,'L','Rack L',2,2,1600,150,180,270,0,true);
SELECT pg_sleep(10);
COMMIT;
