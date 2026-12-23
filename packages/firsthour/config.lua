Config = Config or {}

-- false: nothing starts; existing progress is kept.
Config.enabled = true

-- 'new': characters first seen after the install time start on their first load.
-- 'none': nobody starts on their own; an admin runs aeterna_firsthour_start.
Config.startFor = 'new'

-- Hours after the install time during which an unrecorded character counts as existing (0-336).
Config.existingGraceHours = 72

-- Days after the start when an unfinished path closes with no reward (1-30).
Config.expireDays = 7

-- The player may skip the whole path from the checklist (no reward).
Config.allowSkip = true

-- 'corner': show the small current-step tracker; 'off': only the checklist panel.
Config.tracker = 'corner'

-- Ordered path, 1-12 steps (docs/specs/aeterna_firsthour.md § Steps).
-- The five sample steps use only kinds that work on every server; a server owner replaces them.
Config.steps = {
    {
        id = 'arrive',
        title = 'firsthour.sample.arrive.title',
        hint = 'firsthour.sample.arrive.hint',
        kind = 'time',
        args = { seconds = 120 },
    },
    {
        id = 'phone',
        title = 'firsthour.sample.phone.title',
        hint = 'firsthour.sample.phone.hint',
        kind = 'near',
        args = { x = 228.0, y = -805.0, z = 30.6, radius = 20 },
    },
    {
        id = 'checklist',
        title = 'firsthour.sample.checklist.title',
        hint = 'firsthour.sample.checklist.hint',
        kind = 'command',
        args = { command = 'aeterna_firsthour_open' },
    },
    {
        id = 'job_centre',
        title = 'firsthour.sample.job_centre.title',
        hint = 'firsthour.sample.job_centre.hint',
        kind = 'near',
        args = { x = -268.0, y = -957.0, z = 31.2, radius = 20 },
    },
    {
        id = 'first_hour',
        title = 'firsthour.sample.first_hour.title',
        hint = 'firsthour.sample.first_hour.hint',
        kind = 'time',
        args = { seconds = 300 },
    },
}

-- Given once when the last step is done. 'cash' or 'bank' and at most four items.
Config.reward = {
    money = { account = 'cash', amount = 500 },
    items = {},
}

-- A reward money amount above this is refused at start and the path does not start.
Config.maxRewardMoney = 5000

-- How often the server re-checks near, item, job and time steps for players on the path (2-30).
Config.checkSeconds = 5

return Config
