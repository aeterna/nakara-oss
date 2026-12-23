Config = Config or {}

-- Send a batch at least this often while events are waiting (15-600).
Config.flushSeconds = 60

-- Events per batch (the Tickets bridge's limit, ADR 0006 decision 7).
Config.batchMax = 200

-- A batch is cut before its JSON passes this size (the bridge limit is 64 KB).
Config.batchBytes = 60000

-- Events kept in memory while Tickets is unreachable; the oldest leave first, with one warn per flush.
Config.queueMax = 2000

-- A leave after a shorter session is still sent; Tickets ignores sessions under this for the median.
Config.minSessionSeconds = 30

-- Forward first-hour steps and finishes from aeterna_firsthour (optional, local events only).
Config.firsthour = true

-- Forward Gate approvals from aeterna_gate (optional, local events only).
Config.gate = true

-- Forward Guard violation counts per check from aeterna_guard (optional, local events only).
Config.guardCounts = true

return Config
