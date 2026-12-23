-- ============================================================================
-- VIỆT PHÁP · MODULE "BẢNG GIAO VIỆC" (/giao-viec)
-- Chạy trong Supabase SQL Editor (project vietphap-khaosat2) TRƯỚC khi mở
-- trang. Chạy lại lần nữa cũng an toàn: không mất việc, không đổi mã đã cấp.
--
-- QUAN TRỌNG: kết quả hiện ra sau khi bấm Run là DANH SÁCH MÃ ĐĂNG NHẬP của
-- từng người. Mã chỉ hiện ĐÚNG 1 LẦN (CSDL chỉ giữ dạng băm) — chép lại ngay.
--
-- Bảo mật: cả 5 bảng bật RLS và KHÔNG có policy nào, đồng thời thu hồi quyền
-- của anon/authenticated => trình duyệt không đọc/ghi thẳng được dòng nào.
-- Mọi truy cập đi qua api/giao-viec.js, nơi kiểm tra owner theo phiên đăng
-- nhập. Lý do không dùng policy theo auth.uid(): xem api/_lib/supabaseAdmin.js
-- (Data API của dự án từ chối vai trò anon/authenticated).
-- ============================================================================

create extension if not exists pgcrypto;

-- Người dùng của module này. TÁCH BIỆT với staff_accounts (tài khoản email).
create table if not exists staff (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  dept        text not null default '',
  role        text not null default 'staff' check (role in ('manager', 'staff')),
  code_name   text,                          -- phần chữ của mã, VD 'HOA' (HOA88)
  code_hash   text,                          -- bcrypt; null = chưa được cấp mã
  active      boolean not null default true, -- false = nghỉ việc, không đăng nhập được
  sort        integer not null default 100,
  created_at  timestamptz not null default now()
);

create table if not exists tasks (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (length(title) between 1 and 500),
  owner         uuid not null references staff(id),
  deadline      date,
  priority      text not null default 'normal' check (priority in ('normal', 'high')),
  status        text not null default 'todo' check (status in ('todo', 'doing', 'wait', 'done')),
  progress      smallint not null default 0 check (progress between 0 and 100),
  note          text not null default '' check (length(note) <= 2000),
  help          boolean not null default false,
  self_assigned boolean not null default false, -- nhân viên tự lập cho mình
  started       timestamptz,                    -- trigger tự ghi, xem bên dưới
  completed     timestamptz,                    -- trigger tự ghi
  created       timestamptz not null default now(),
  updated       timestamptz not null default now(),
  updated_by    uuid not null references staff(id), -- người thao tác gần nhất
  deleted       boolean not null default false,     -- xóa mềm
  deleted_at    timestamptz
);
create index if not exists tasks_owner_idx on tasks (owner) where not deleted;

-- Nhật ký: mỗi trường bị đổi là 1 dòng.
create table if not exists task_events (
  id         bigint generated always as identity primary key,
  task_id    uuid not null references tasks(id),
  actor      uuid not null references staff(id),
  field      text not null,   -- 'created' hoặc tên cột bị đổi
  old_value  text,
  new_value  text,
  at         timestamptz not null default now()
);
create index if not exists task_events_task_idx on task_events (task_id);
create index if not exists task_events_at_idx on task_events (at);

-- Phiên đăng nhập: chỉ lưu SHA-256 của token, token thật nằm trong cookie HttpOnly.
create table if not exists staff_sessions (
  token_hash  text primary key,
  staff_id    uuid not null references staff(id) on delete cascade,
  expires_at  timestamptz not null
);

-- Các lần nhập sai mã, để chặn dò mã.
create table if not exists staff_login_failures (
  id       bigint generated always as identity primary key,
  ip_hash  text not null,
  prefix   text not null default '',   -- phần chữ của mã đã nhập
  at       timestamptz not null default now()
);

-- Nâng cấp từ bản đầu (mã 8 ký tự ngẫu nhiên): thêm cột còn thiếu và bỏ mã
-- kiểu cũ, để cuối file cấp lại mã kiểu mới cho mọi người.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'staff' and column_name = 'code_name') then
    alter table staff add column code_name text;
    alter table staff_login_failures add column if not exists prefix text not null default '';
    update staff set code_hash = null;
    delete from staff_sessions;
  end if;
end $$;

-- Yêu cầu chi tiết + nhắc gấp (chạy lại file này để nâng cấp, không mất dữ liệu).
alter table tasks add column if not exists detail text not null default '' check (length(detail) <= 4000);
alter table tasks add column if not exists urged_at timestamptz;     -- quản lý bấm "Nhắc gấp"
alter table tasks add column if not exists urge_ack_at timestamptz;  -- nhân viên bấm "Đã nhận"
-- Phần việc của nhân viên gắn vào 1 việc chính của quản lý (null = việc độc lập).
alter table tasks add column if not exists parent_id uuid references tasks(id);
create index if not exists tasks_parent_idx on tasks (parent_id) where parent_id is not null and not deleted;

alter table staff                enable row level security;
alter table tasks                enable row level security;
alter table task_events          enable row level security;
alter table staff_sessions       enable row level security;
alter table staff_login_failures enable row level security;
revoke all on staff, tasks, task_events, staff_sessions, staff_login_failures from anon, authenticated;
grant select, insert, update, delete on staff, tasks, staff_sessions, staff_login_failures to service_role;
grant select, insert on task_events to service_role;

-- ---------------------------------------------------------------------------
-- Tự ghi started / completed / progress / updated
-- ---------------------------------------------------------------------------
create or replace function tasks_before_write() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated := now();
  if new.status = 'done' then
    new.progress := 100;
    new.completed := coalesce(new.completed, now());
    new.urged_at := null;  -- xong thì hết gấp (lịch sử vẫn ở task_events)
    new.urge_ack_at := null;
  else
    new.completed := null;  -- mở lại việc đã xong
  end if;
  if new.started is null and (new.status <> 'todo' or new.progress > 0) then
    new.started := now();
  end if;
  if new.deleted and new.deleted_at is null then new.deleted_at := now(); end if;
  return new;
end $$;

create or replace function tasks_log_events() returns trigger
language plpgsql set search_path = public as $$
declare
  f text;
  o jsonb;
  n jsonb := to_jsonb(new);
begin
  if tg_op = 'INSERT' then
    insert into task_events (task_id, actor, field, new_value) values (new.id, new.updated_by, 'created', new.title);
    return null;
  end if;
  o := to_jsonb(old);
  foreach f in array array['title','owner','deadline','priority','status','progress','note','help','deleted','detail','urged_at','urge_ack_at'] loop
    if (o -> f) is distinct from (n -> f) then
      insert into task_events (task_id, actor, field, old_value, new_value)
      values (new.id, new.updated_by, f, o ->> f, n ->> f);
    end if;
  end loop;
  return null;
end $$;

drop trigger if exists tasks_before_write on tasks;
create trigger tasks_before_write before insert or update on tasks
  for each row execute function tasks_before_write();
drop trigger if exists tasks_log_events on tasks;
create trigger tasks_log_events after insert or update on tasks
  for each row execute function tasks_log_events();

-- ---------------------------------------------------------------------------
-- Cấp mã mới cho 1 người, dạng TÊN + 2 số đẹp (VD HOA88): trả về mã, đăng xuất
-- mọi máy cũ và mở khóa nếu tên đó đang bị khóa vì nhập sai.
-- Phần tên lấy ở cột code_name; để trống thì tự lấy từ name, bỏ dấu.
-- ---------------------------------------------------------------------------
create or replace function staff_issue_code(p_staff uuid) returns text
language plpgsql set search_path = public, extensions as $$
declare
  so_dep constant text[] := array[
    '11','22','33','55','66','77','88','99','16','61','18','81','19','91','26','62','28','82',
    '36','63','38','83','39','56','65','58','85','59','95','68','86','69','96','79','89','98'];
  v_prefix text;
  v_code text;
begin
  select coalesce(code_name, regexp_replace(
           upper(translate(normalize(name, NFD), 'đĐ', 'dD')), '[^A-Z]', '', 'g'))
    into v_prefix from staff where id = p_staff;
  if v_prefix is null or v_prefix = '' then raise exception 'Không tìm thấy nhân viên'; end if;
  -- Bốc lại nếu trùng mã cũ của chính người này hoặc mã của người khác trùng tên.
  for i in 1..200 loop
    v_code := v_prefix || so_dep[(get_byte(gen_random_bytes(1), 0) % array_length(so_dep, 1)) + 1];
    exit when not exists (select 1 from staff where code_hash is not null and code_hash = crypt(v_code, code_hash));
    v_code := null;
  end loop;
  if v_code is null then raise exception 'Hết số cho tên %, đặt code_name khác', v_prefix; end if;
  update staff set code_hash = crypt(v_code, gen_salt('bf', 8)) where id = p_staff;
  delete from staff_sessions where staff_id = p_staff;
  delete from staff_login_failures where prefix = v_prefix;
  return v_code;
end $$;

-- Đăng nhập: 'ok' (đã tạo phiên) | 'wrong' | 'locked'. Mã chỉ có 2 số nên dễ
-- dò, vì vậy khóa theo 2 lớp:
--   - cùng 1 TÊN bị nhập sai 10 lần trong 24 giờ (dù từ máy/mạng nào);
--   - cùng 1 mạng nhập sai 20 lần trong 15 phút (để rộng vì cả phòng khám
--     thường dùng chung 1 địa chỉ IP).
create or replace function staff_login(p_code text, p_ip_hash text, p_token_hash text, p_days integer) returns text
language plpgsql set search_path = public, extensions as $$
declare
  v_id uuid;
  v_prefix text := regexp_replace(p_code, '[0-9]', '', 'g');
begin
  delete from staff_login_failures where at < now() - interval '1 day';
  delete from staff_sessions where expires_at < now();
  if (select count(*) from staff_login_failures where prefix = v_prefix) >= 10
     or (select count(*) from staff_login_failures
         where ip_hash = p_ip_hash and at > now() - interval '15 minutes') >= 20 then
    return 'locked';
  end if;
  select id into v_id from staff
    where active and code_hash is not null and code_hash = crypt(p_code, code_hash) limit 1;
  if v_id is null then
    insert into staff_login_failures (ip_hash, prefix) values (p_ip_hash, v_prefix);
    return 'wrong';
  end if;
  insert into staff_sessions (token_hash, staff_id, expires_at)
    values (p_token_hash, v_id, now() + make_interval(days => p_days));
  return 'ok';
end $$;

revoke all on function staff_issue_code(uuid) from public, anon, authenticated;
revoke all on function staff_login(text, text, text, integer) from public, anon, authenticated;
grant execute on function staff_issue_code(uuid) to service_role;
grant execute on function staff_login(text, text, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Danh sách ban đầu: chỉ nạp khi bảng còn trống, để chạy lại file không thêm
-- trùng những người đã được đổi tên trên trang.
-- ---------------------------------------------------------------------------
insert into staff (name, dept, role, sort)
select * from (values
  ('Chị Rose',       '',                      'manager', 0),
  ('Đồng',           'Kế toán',               'staff',   1),
  ('Hoàng',          'Kế toán',               'staff',   2),
  ('Hùng',           'Dược',                  'staff',   3),
  ('Giang',          'Huyết áp, tiểu đường',  'staff',   4),
  ('Nội - Mỹ Lệ',    'Chưa xác nhận',         'staff',   5),
  ('Nhi - Giáp Lệ',  'Chưa xác nhận',         'staff',   6),
  ('Thúy',           'YHCT',                  'staff',   7)
) as v(name, dept, role, sort)
where not exists (select 1 from staff);

-- Tên ngắn trong mã, cho những tên hiển thị dài. Người khác tự lấy từ name.
update staff set code_name = v.code_name
from (values ('Chị Rose', 'ROSE'), ('Nội - Mỹ Lệ', 'MYLE'), ('Nhi - Giáp Lệ', 'GIAPLE')) as v(name, code_name)
where staff.name = v.name and staff.code_name is null;

notify pgrst, 'reload schema';

-- Cấp mã cho ai CHƯA có mã. CHÉP LẠI bảng kết quả này — không xem lại được.
with chua_co_ma as materialized (
  select id, name, dept, sort from staff where active and code_hash is null
)
select name as "Tên", dept as "Bộ phận", staff_issue_code(id) as "Mã đăng nhập (chép lại ngay)"
from chua_co_ma order by sort;
