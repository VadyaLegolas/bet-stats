# Empty OpenRouter review responses

1. Reserve sufficient output tokens and handle empty or truncated responses with a bounded retry.
2. Keep the selected model and free routing restrictions. Record safe completion metadata.
3. Verify success, retry, and failure paths with tests.
