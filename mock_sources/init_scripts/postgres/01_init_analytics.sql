DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'platform_user') THEN CREATE ROLE platform_user LOGIN PASSWORD 'platform'; END IF;
END $$;
GRANT ALL PRIVILEGES ON DATABASE dwh TO platform_user;
GRANT ALL ON SCHEMA public TO platform_user;
DROP TABLE IF EXISTS public.product_reviews;
DROP TABLE IF EXISTS public.products;
DROP TABLE IF EXISTS public.categories;
CREATE TABLE public.categories (category_id varchar(24) primary key, category_name varchar(80) not null, department varchar(80) not null, updated_at timestamptz not null);
CREATE TABLE public.products (product_id varchar(24) primary key, sku varchar(40) not null unique, product_name varchar(160) not null, category_id varchar(24) not null references public.categories, cost_price numeric(14,2) not null, retail_price numeric(14,2) not null, is_active boolean not null, updated_at timestamptz not null);
CREATE TABLE public.product_reviews (review_id varchar(24) primary key, product_id varchar(24) not null references public.products, customer_id varchar(24) not null, rating integer not null check(rating between 1 and 5), review_title varchar(160) not null, review_text text not null, reviewed_at timestamptz not null, updated_at timestamptz not null);
CREATE INDEX ix_products_updated_at ON public.products(updated_at);
CREATE INDEX ix_reviews_updated_at ON public.product_reviews(updated_at);
INSERT INTO public.categories VALUES
('CAT-01','Laptop','Computing','2026-08-30'),('CAT-02','Monitor','Computing','2026-08-30'),('CAT-03','Accessories','Computing','2026-08-30'),('CAT-04','Network','Infrastructure','2026-08-30'),('CAT-05','Furniture','Workspace','2026-08-30'),('CAT-06','Storage','Infrastructure','2026-08-30');
INSERT INTO public.products
SELECT format('PRD-%s',lpad(i::text,3,'0')), format('SKU-%s',lpad(i::text,3,'0')), 'Sản phẩm retail ' || i,
 format('CAT-%s',lpad((1 + (i-1)%6)::text,2,'0')), 100000 + i*55000, 150000 + i*425000, true, '2026-08-30'::timestamptz FROM generate_series(1,24) i;
INSERT INTO public.product_reviews
SELECT format('REV-%s',lpad(i::text,4,'0')), format('PRD-%s',lpad((1+(i%24))::text,3,'0')), format('CUS-%s',lpad((1+(i%200))::text,4,'0')),
 CASE WHEN i%11=0 THEN 2 WHEN i%5=0 THEN 3 ELSE 4+(i%2) END, 'Đánh giá đơn hàng '||i,
 CASE WHEN i%11=0 THEN 'Sản phẩm cần cải thiện thời gian giao hàng và đóng gói.' ELSE 'Sản phẩm chất lượng tốt, đúng mô tả và hỗ trợ nhanh chóng.' END,
 '2026-06-01'::timestamptz + (i*570 || ' minutes')::interval, '2026-09-08 12:00:00'::timestamptz FROM generate_series(1,250) i;
GRANT ALL ON ALL TABLES IN SCHEMA public TO platform_user;
