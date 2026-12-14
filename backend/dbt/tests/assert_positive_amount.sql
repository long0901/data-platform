-- Không đơn hàng nào được có amount âm.
select * from {{ ref('stg_orders') }} where amount < 0
