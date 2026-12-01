create table command_debriefs (
  organization_id text not null,
  session_id text not null,
  debrief jsonb not null,
  journal_seq integer not null,
  built_at timestamptz not null,
  opened_at timestamptz,
  opened_by text,
  primary key (organization_id, session_id)
);