-- Servdeck Plan 6: a restaurant can be closed for good (data kept for records) as well as suspended.
-- Alone in its migration: a new enum value cannot be used in the transaction that adds it.
alter type public.restaurant_status add value if not exists 'closed';
