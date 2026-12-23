---
'@fuzdev/fuz_util': minor
---

feat: `RecordingLogger` in `recording_logger.ts` is a `Logger` that keeps what is logged for a test to read, its children's included, and replaces `create_mock_logger` and `MockLogger`

- `log.error_calls` held each call's first argument: `log.texts('error')` has every argument joined as text, and `log.records` has them as they were
- its methods aren't `vi.fn()` mocks
