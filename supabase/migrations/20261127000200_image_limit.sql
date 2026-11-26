-- Vercel rejects request bodies over 4.5 MB, so uploads are capped at 4 MB.
update storage.buckets set file_size_limit = 4194304 where id = 'menu-images';
