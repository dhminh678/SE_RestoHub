# RH-11 – Initial Acceptance Test Report

## 1. Test Environment

| Item | Value |
|---|---|
| Operating System | macOS |
| Architecture | Apple Silicon (arm64) |
| Node.js | v26.3.0 |
| npm | 11.16.0 |
| Test framework | Node.js test runner with tsx |
| Database mode | PGlite (default test mode) |

## 2. Automated Test Results

| Command | Result | Details |
|---|---|---|
| `npm run check` | PASS | TypeScript checks completed successfully |
| `npm run build` | PASS | API and web builds completed successfully |
| `npm test` | PASS | 18 tests passed, 0 failed |

## 3. Acceptance Status

| Requirement | Status | Notes |
|---|---|---|
| Inventory operations | PASS – automated tests | Inventory integration tests passed |
| Stock-out rollback | PASS – automated tests | Rollback behavior tested when stock is insufficient |
| Authentication | PASS – automated tests | Login, session and logout scenarios passed |
| Brute-force protection | PASS – automated tests | Rate-limit scenario tested |
| Employee management and permissions | PASS – automated tests | Automated role and account-management tests passed |
| HTTPS/WSS | NOT MEASURED | Deployment configuration not verified |
| API response time (NFR-01) | NOT MEASURED | Requires deployed-environment measurement |
| Socket.IO latency (NFR-02) | NOT MEASURED | Requires deployed-environment measurement |
| Availability (NFR-06) | NOT MEASURED | Requires demo-window monitoring |
| Render cold start | NOT MEASURED | Requires deployment observation |

## 4. Limitations

- The project requires Node.js 24.x, while the current test environment uses Node.js 26.3.0. Results should be revalidated with the required version.
- Automated test success does not replace manual acceptance testing on the deployed demo environment.
- Performance, availability, HTTPS/WSS and cold-start measurements remain outstanding.

## 5. Conclusion

The current automated validation completed successfully: TypeScript checks, production builds and all 18 automated tests passed.

This report records initial automated results only. Requirements marked NOT MEASURED must be verified before final acceptance.
