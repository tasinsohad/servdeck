-- Part 8: new plans. In a file of their own: a new enum value cannot be used in the transaction that adds it.
alter type public.restaurant_plan add value if not exists 'trial';
alter type public.restaurant_plan add value if not exists 'starter';
alter type public.restaurant_plan add value if not exists 'standard';
