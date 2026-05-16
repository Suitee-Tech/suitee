// Lead intake load test — Onda 7 do hardening enterprise.
//
// Simulates customers hitting the lead-creation endpoint under sustained
// load. Targets the gateway so the result reflects end-to-end latency
// (gateway routing + auth middleware + toca-crm handler + DB insert +
// outbox enqueue).
//
// Run with:
//   k6 run scripts/load/lead-intake.js \
//     --env BASE_URL=https://staging.suitee.com.br \
//     --env TOKEN=<staging JWT>
//
// Pass/fail thresholds embedded below — adjust when SLOs in
// docs/operations/slos.md change.

import http from 'k6/http';
import { sleep, check } from 'k6';

export const options = {
  stages: [
    { duration: '1m', target: 50 },   // ramp to ~1000 req/min
    { duration: '5m', target: 50 },   // hold
    { duration: '1m', target: 150 },  // burst to ~3000 req/min
    { duration: '1m', target: 0 },    // cool-down
  ],
  thresholds: {
    // SLO p99 < 500ms — fail the test if violated
    'http_req_duration{name:LeadCreate}': ['p(99) < 500'],
    // SLO error rate < 0.1%
    'http_req_failed{name:LeadCreate}': ['rate < 0.001'],
  },
};

const baseURL = __ENV.BASE_URL || 'http://localhost:8080';
const token = __ENV.TOKEN || '';

export default function () {
  const payload = JSON.stringify({
    name: `Load Test Lead ${__VU}-${__ITER}`,
    email: `load-${__VU}-${__ITER}@example.com`,
    phone: `+5511999${(__VU * 1000 + __ITER) % 10000}`,
    source: 'load-test',
    role: 'tenant',
  });

  const params = {
    headers: {
      'Content-Type': 'application/json',
      Authorization: token ? `Bearer ${token}` : undefined,
    },
    tags: { name: 'LeadCreate' },
  };

  const res = http.post(`${baseURL}/api/v1/leads`, payload, params);

  check(res, {
    'status is 2xx': (r) => r.status >= 200 && r.status < 300,
    'has body': (r) => r.body && r.body.length > 0,
  });

  // Pace the requests within the iteration so a single VU produces ~20
  // req/min — combine with the staged VU count above to hit the
  // intended global throughput.
  sleep(3);
}
