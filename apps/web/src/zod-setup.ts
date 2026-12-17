import { config } from "zod";

// Zod would probe eval support with Function(""), which the strict CSP blocks and reports. Use the eval-free path.
config({ jitless: true });
