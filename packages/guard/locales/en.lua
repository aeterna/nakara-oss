Locales = Locales or {}
Locales.en = Locales.en or {}

Locales.en['guard.drop.prefix'] = 'Guard: '
Locales.en['guard.command.denied'] = 'You do not have permission to use this command.'
Locales.en['guard.command.slow'] = 'That command was used too often. Wait a moment and try again.'
Locales.en['guard.status.line'] = '{check}: {mode}, {records} in the last hour, last at {last}'
Locales.en['guard.audit.line'] = '{id} {at} {check} {action} {src} {subject} {detail}'
Locales.en['guard.audit.empty'] = 'No audit records.'
Locales.en['guard.reload.done'] = 'Guard reloaded.'
Locales.en['guard.cfg.matches'] = 'server.cfg matches the recommended Guard block.'
Locales.en['guard.cfg.differs'] = 'server.cfg differs from the recommended Guard block: {convars}'

return Locales.en
