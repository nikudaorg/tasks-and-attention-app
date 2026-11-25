import { systemTimeZone } from '../domain/index.ts';

/** The viewer's time zone. The server is told it with every request, so both agree on when a day starts. */
export const localZone = systemTimeZone();
