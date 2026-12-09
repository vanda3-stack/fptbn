#!/usr/bin/env bash
# Run on the VPS. Read-only; no install, firewall changes, restart, or DB access.
# Never prints environment variables, TURN accounts, raw logs, or student data.
set -u
export LC_ALL=C
heading() { printf '\n=== %s ===\n' "$1"; }
heading 'UTC time and system load'
date -u '+%Y-%m-%dT%H:%M:%SZ'
uptime
getconf _NPROCESSORS_ONLN
heading 'Memory and storage'
free -m
df -h / /home
heading 'CPU, run queue, IO wait: two one-second samples'
vmstat 1 3
heading 'Node, TURN, and proxy processes: no command arguments'
ps -C node,turnserver,nginx,mysqld,mariadbd -o comm=,pid=,%cpu=,%mem=,rss=,etimes=
heading 'Node and known TURN service units'
for unit in vpanel-node@1-2.service coturn.service turnserver.service; do
  systemctl show "$unit" --no-pager -p Id -p LoadState -p ActiveState -p SubState -p NRestarts -p MemoryCurrent -p CPUUsageNSec -p ActiveEnterTimestamp 2>/dev/null || true
done
heading 'Listener summary: configured TURN 3478 and common HTTPS/TLS ports'
ss -H -lntu | awk '$5 ~ /:(3478|5349|443|3000)$/ {print $1,$2,$3,$4,$5}'
heading 'Network counters: drops and errors; interface names only'
awk 'NR<=2 {print;next} {name=$1;gsub(":","",name);print name,"rx_bytes=" $2,"rx_errors=" $4,"rx_drop=" $5,"tx_bytes=" $10,"tx_errors=" $12,"tx_drop=" $13}' /proc/net/dev
heading 'Node socket totals'
ss -s
heading 'TURN configuration: approved routing/port fields only'
for cfg in /etc/turnserver.conf /etc/coturn/turnserver.conf; do
  if [ -r "$cfg" ]; then
    awk -F= '/^[[:space:]]*(listening-port|tls-listening-port|listening-ip|relay-ip|external-ip|min-port|max-port|no-udp|no-tcp|no-tls|no-dtls)[[:space:]]*(=|$)/ {print}' "$cfg"
  fi
done
heading 'Local production revision (no fetch, pull, or changes)'
app_path=/home/u_fptbnmonitoronline_fa061ae2/fptbnmonitor.online
if [ -d "$app_path/.git" ]; then
  git -C "$app_path" rev-parse HEAD 2>/dev/null || true
  git -C "$app_path" branch --show-current 2>/dev/null || true
fi
heading 'Recent service log summary: counts only, no raw messages'
for unit in coturn.service turnserver.service vpanel-node@1-2.service; do
  printf '%s\n' "$unit"
  journalctl -u "$unit" --since '-30 min' -n 1000 --no-pager -o cat 2>/dev/null | awk '
    /-- No entries --/ {next}
    {lines++; s=tolower($0); if(s ~ /error|failed|failure|timeout/) errors++; if(s ~ /address already in use|eaddrinuse/) bind++; if(s ~ /cannot allocate|enomem|out of memory/) memory++; if(s ~ /no space left|enospc/) disk++;}
    END {print "readable_lines=" lines+0,"error_keyword_lines=" errors+0,"bind_conflicts=" bind+0,"memory_errors=" memory+0,"disk_errors=" disk+0; print "Zero lines may mean no entries or insufficient log permission."}'
done
heading 'Application HTTPS response'
curl -fsS --max-time 10 -o /dev/null -w 'HTTP %{http_code} TTFB %{time_starttransfer}s TOTAL %{time_total}s\n' https://fptbnmonitor.online/api/status
heading 'END: read-only diagnostics complete'
