alter table exercise_sessions add column command_mode text null
  check (command_mode is null or command_mode in ('TEAM_VS_COMPUTER', 'TEAM_VS_TEAM'));