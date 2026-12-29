// Only Date stops. Requests and timers in this test's server run normally.
import { mock } from 'node:test';
mock.timers.enable({ apis: ['Date'], now: Number(process.env.TEST_NOW) });
