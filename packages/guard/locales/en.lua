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
Locales.en['guard.exempt.usage'] = 'Usage: aeterna_guard_exempt <id> [<check> <minutes> <reason> | <check> off]'
Locales.en['guard.exempt.granted'] = 'Exempted {src} from {check} for {seconds}s.'
Locales.en['guard.exempt.removed'] = 'Removed {check} exemption for {src}.'
Locales.en['guard.exempt.none'] = 'No active {check} exemption for {src}.'
Locales.en['guard.exempt.empty'] = 'No active exemptions for {src}.'
Locales.en['guard.exempt.line'] = '{check}: {seconds}s left by {by} ({reason})'
Locales.en['guard.exempt.invalid'] = 'Exemption failed: {err}'

return Locales.en
