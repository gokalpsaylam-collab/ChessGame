-- The civilization change is also sold in Google Play and, on the web, through Paddle (server/shop.ts).
-- transaction_id: Apple's transaction id, Google's purchase token, Paddle's transaction id (txn_…).

ALTER TABLE purchases DROP CONSTRAINT IF EXISTS purchases_store_check;
ALTER TABLE purchases ADD CONSTRAINT purchases_store_check CHECK (store IN ('apple', 'google', 'paddle'));
