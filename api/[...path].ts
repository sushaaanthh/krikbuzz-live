import { createApp } from '../apps/api/src/app';

// Vercel invokes this Express app per request. Long-running jobs and socket
// state must live in managed services (Supabase), not in this function.
const app = createApp();

export default app;
