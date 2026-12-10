import type { Job } from '../worker.js';
import { retentionJob } from './retention.js';
import { autoCloseJob } from './auto-close.js';
import { guardAlertsJob } from './guard-alerts.js';
import { rongroiNoticesJob } from './rongroi-notices.js';

export const jobs: Job[] = [retentionJob, autoCloseJob, guardAlertsJob, rongroiNoticesJob];

export { retentionJob, autoCloseJob, guardAlertsJob, rongroiNoticesJob };
