-- dc-aile-destek-merkezi projesine uygulandı (migration: instagram_dm_triage_columns).
-- Mevcut tablolar kullanılır: contacts, conversations, messages. RLS: current_staff_role() admin/staff.
alter table public.messages
  add column if not exists priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  add column if not exists notified boolean not null default false;
alter table public.conversations add column if not exists internal_note text;
create index if not exists messages_received_at_idx on public.messages (received_at desc);
create index if not exists messages_conversation_idx on public.messages (conversation_id);
alter publication supabase_realtime add table public.messages;
