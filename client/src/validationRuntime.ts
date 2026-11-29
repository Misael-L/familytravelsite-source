import { config } from 'zod/v4/core';

// Load before application/schema imports. Zod's optional code-generation probe
// triggers a CSP violation even when it catches the rejection. The interpreter
// keeps the same contracts without attempting dynamic code generation.
config({ jitless: true });
