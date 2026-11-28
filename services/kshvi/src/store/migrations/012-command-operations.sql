create table command_operations (
  organization_id text not null,
  session_id uuid not null,
  state jsonb not null,
  updated_at timestamptz not null,
  primary key (organization_id, session_id)
);
create table command_facts (
  organization_id text not null,
  session_id uuid not null,
  seq integer not null check (seq > 0),
  fact jsonb not null,
  primary key (organization_id, session_id, seq),
  foreign key (organization_id, session_id) references command_operations(organization_id, session_id) on delete cascade
);